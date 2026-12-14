import React, { useState } from 'react'
import type { CompanionApproval, Entity, Item, Quest } from '../../shared/types'
import { ARCHETYPES, getXpProgress, canEntityLevelUp } from '../../shared/rules'
import { DEFAULT_PARTY_GROUP } from '../../shared/state'
import { CharacterFacePortrait } from './CharacterFacePortrait'
import { soundFX } from '../audio/SoundFX'

interface PartyRosterProps {
  party: Entity[]
  campCount?: number
  inspiration?: number
  activeId?: string
  inventory: Item[]
  gold?: number
  quests: Quest[]
  inCombat?: boolean
  partyGroups?: Record<string, string>
  companionApproval?: Record<string, CompanionApproval>
  onSelectMember: (id: string) => void
  onSetMemberGroup?: (memberId: string, group: string) => void
  onToggleGroupAll?: () => void
  onOpenLevelUp?: (entity: Entity) => void
  onOpenSheet?: (entity: Entity) => void
  onOpenCampRoster?: () => void
  onOpenQuests?: () => void
  isAtCamp?: boolean
  onShortRest?: () => void
  onLongRest?: () => void
  onUseItem?: (itemName: string, targetId?: string, initiatorId?: string) => void
  onHelpAlly?: (rescuer: Entity, downedTarget: Entity) => void
}

export const PartyRoster: React.FC<PartyRosterProps> = ({
  party,
  campCount = 0,
  inspiration = 1,
  activeId,
  inventory,
  gold = 0,
  quests,
  inCombat,
  partyGroups,
  companionApproval,
  onSelectMember,
  onSetMemberGroup,
  onToggleGroupAll,
  onOpenLevelUp,
  onOpenSheet,
  onOpenCampRoster,
  onOpenQuests,
  isAtCamp = false,
  onShortRest,
  onLongRest,
  onUseItem,
  onHelpAlly,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [showInventory, setShowInventory] = useState(false)
  const [showQuests, setShowQuests] = useState(false)

  const getGroup = (id: string) => partyGroups?.[id] || DEFAULT_PARTY_GROUP
  const isAnyGrouped = party.some((m) => getGroup(m.id) !== 'solo')

  if (isCollapsed) {
    return (
      <>
        <div
          className="fantasy-panel"
          style={{
            position: 'absolute',
            top: '104px',
            left: '16px',
            zIndex: 40,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            padding: '8px 6px',
            gap: '8px',
            background: 'rgba(15, 18, 28, 0.95)',
            border: '1.5px solid var(--border-gold)',
            borderRadius: '6px',
            boxShadow: '0 4px 15px rgba(0,0,0,0.6)',
          }}
        >
          {/* Expand Button */}
          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              setIsCollapsed(false)
            }}
            className="fantasy-button"
            style={{
              padding: '3px 6px',
              fontSize: '11px',
              color: '#fbbf24',
              borderColor: 'rgba(212, 175, 55, 0.4)',
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title="Expand Party Roster"
          >
            ▶
          </button>

          {/* Mini Character Avatars */}
          {party.map((m) => {
            const isSelected = m.id === activeId
            const isReady = canEntityLevelUp(m)
            const hpPercent = Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100))
            const mGroup = getGroup(m.id)
            return (
              <div
                key={m.id}
                onClick={() => onSelectMember(m.id)}
                style={{
                  position: 'relative',
                  cursor: 'pointer',
                  borderRadius: '50%',
                  padding: '2px',
                  background: isSelected ? 'rgba(212, 175, 55, 0.3)' : 'transparent',
                  border: isSelected ? '2px solid #fbbf24' : '1.5px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: isSelected ? '0 0 10px rgba(251, 191, 36, 0.6)' : 'none',
                  transition: 'all 0.15s ease',
                }}
                title={`${m.name} (Lvl ${m.level})\nHP: ${m.hp}/${m.maxHp}\nMovement: ${mGroup === 'solo' ? 'Solo (Independent)' : mGroup === 'group2' ? 'Group 2' : 'Group 1 (Follows Leader)'}${isReady ? '\n⭐ LEVEL UP READY!' : ''}`}
              >
                <CharacterFacePortrait entity={m} size={36} />
                {/* Mini Status Dot / Level Up Star / Downed Indicator */}
                {m.hp <= 0 ? (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '-2px',
                      right: '-2px',
                      fontSize: '10px',
                      background: '#ef4444',
                      borderRadius: '50%',
                      padding: '1px',
                    }}
                  >
                    💀
                  </span>
                ) : isReady ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: '-3px',
                      right: '-3px',
                      fontSize: '10px',
                      background: '#d97706',
                      borderRadius: '50%',
                      padding: '1px',
                      animation: 'pulse 1.2s infinite',
                    }}
                  >
                    ⭐
                  </span>
                ) : (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '-1px',
                      right: '-1px',
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      background: hpPercent < 30 ? '#ef4444' : hpPercent < 60 ? '#f59e0b' : '#10b981',
                      border: '1.5px solid #1a202c',
                    }}
                  />
                )}
              </div>
            )
          })}

          {/* Quick Drawer Shortcuts */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '6px', width: '100%' }}>
            <button
              type="button"
              onClick={() => setShowInventory(true)}
              className="fantasy-button"
              style={{ padding: '4px 2px', fontSize: '11px', width: '100%', textAlign: 'center' }}
              title={`Open Inventory (${inventory.length} items, ${gold} Gold)`}
            >
              🎒
            </button>
            <button
              type="button"
              onClick={() => {
                soundFX.playClick()
                if (onOpenQuests) {
                  onOpenQuests()
                } else {
                  setShowQuests(true)
                }
              }}
              className="fantasy-button"
              style={{ padding: '4px 2px', fontSize: '11px', width: '100%', textAlign: 'center' }}
              title={`Open Quest Journal (${quests.length} quests)`}
            >
              📜
            </button>
            {onOpenCampRoster && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  onOpenCampRoster()
                }}
                className="fantasy-button"
                style={{ padding: '4px 2px', fontSize: '11px', width: '100%', textAlign: 'center', borderColor: 'rgba(212, 175, 55, 0.4)', color: '#fbbf24' }}
                title={`Party & Companion Menu (${party.length} active${campCount > 0 ? `, ${campCount} at camp` : ''})`}
              >
                👥
              </button>
            )}
          </div>
        </div>

        {/* Inventory Modal when collapsed */}
        {showInventory && (
          <div className="fantasy-panel" style={{
            position: 'absolute',
            top: '104px',
            left: '70px',
            width: '300px',
            maxHeight: '380px',
            overflowY: 'auto',
            padding: '14px',
            zIndex: 60,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h4 className="gold-title" style={{ fontSize: '14px' }}>Party Inventory</h4>
              <button onClick={() => setShowInventory(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
            </div>

            {/* Treasury Banner */}
            <div
              style={{
                background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.2) 0%, rgba(20, 24, 38, 0.75) 100%)',
                border: '1px solid rgba(212, 175, 55, 0.45)',
                borderRadius: '6px',
                padding: '6px 10px',
                marginBottom: '10px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                boxShadow: '0 0 10px rgba(212, 175, 55, 0.15)',
              }}
            >
              <span style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                Party Treasury
              </span>
              <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '4px' }}>
                🪙 {gold} Gold
              </span>
            </div>

            {(inventory || []).map((item, idx) => {
              const isGold = item.name.toLowerCase() === 'gold coins' || item.name.toLowerCase() === 'gold'
              const isUsable = item.kind === 'potion' || item.name.toLowerCase().includes('draught') || item.name.toLowerCase().includes('potion') || item.name.toLowerCase().includes('ration')
              const activeHero = party.find((p) => p.id === activeId)
              const isTargetDowned = activeHero && activeHero.hp <= 0
              const consciousInitiator = activeHero && activeHero.hp > 0 ? activeHero : party.find((p) => p.hp > 0)
              const actionLabel = item.name.toLowerCase().includes('ration')
                ? (isTargetDowned ? '🍞 Feed' : '🍞 Eat')
                : item.kind === 'potion' || item.name.toLowerCase().includes('draught') || item.name.toLowerCase().includes('potion')
                ? (isTargetDowned ? '🧪 Administer' : '🧪 Drink')
                : '⚡ Use'

              return (
                <div key={idx} style={{ padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 'bold', color: isGold ? '#fbbf24' : item.quantity > 0 ? '#fff' : '#ef4444' }}>
                      {isGold ? '🪙 ' : ''}{item.quantity}× {item.name}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{item.description}</div>
                  </div>
                  {isUsable && onUseItem && (
                    <button
                      onClick={() => onUseItem(item.name, activeId, consciousInitiator?.id)}
                      disabled={item.quantity <= 0 || !consciousInitiator}
                      className="fantasy-button"
                      style={{
                        padding: '4px 8px',
                        fontSize: '11px',
                        whiteSpace: 'nowrap',
                        opacity: item.quantity > 0 && consciousInitiator ? 1 : 0.4,
                        cursor: item.quantity > 0 && consciousInitiator ? 'pointer' : 'not-allowed',
                        borderColor: item.kind === 'potion' || item.name.toLowerCase().includes('draught') ? '#10b981' : '#f59e0b',
                        color: item.kind === 'potion' || item.name.toLowerCase().includes('draught') ? '#34d399' : '#fbbf24',
                      }}
                      title={item.quantity <= 0 ? 'Depleted' : !consciousInitiator ? 'No conscious allies to administer items!' : isTargetDowned ? `Have ${consciousInitiator.name} administer to ${activeHero?.name}` : `Use on ${activeHero?.name || 'character'}`}
                    >
                      {actionLabel}
                    </button>
                  )}
                </div>
              )
            })}
            {(!inventory || inventory.length === 0) && (
              <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
                Party pack is empty.
              </div>
            )}
          </div>
        )}

        {/* Quests Modal when collapsed */}
        {showQuests && (
          <div className="fantasy-panel" style={{
            position: 'absolute',
            top: '104px',
            left: '70px',
            width: '280px',
            maxHeight: '340px',
            overflowY: 'auto',
            padding: '14px',
            zIndex: 60,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h4 className="gold-title" style={{ fontSize: '14px' }}>Campaign Quests</h4>
              <button onClick={() => setShowQuests(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
            </div>
            {(quests || []).map((q, idx) => (
              <div key={idx} style={{ padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: '12px' }}>
                <div style={{ fontWeight: 'bold', color: 'var(--text-gold)' }}>[{q.status.toUpperCase()}] {q.title}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{q.note}</div>
              </div>
            ))}
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <div style={{
        position: 'absolute',
        top: '104px',
        left: '16px',
        width: '300px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        zIndex: 40,
      }}>
        {/* Roster Header: 2 Clean Rows (Guaranteed Zero Cutoff) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', padding: '0 2px' }}>
          {/* Row 1: Party Count Title on Left, Minimize Button on Far Right */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '22px' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 'bold',
                color: 'var(--text-gold)',
                letterSpacing: '0.4px',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                whiteSpace: 'nowrap',
              }}
              title={`Active Traveling Party (${party.length}/4)${campCount > 0 ? ` • ${campCount} resting at camp` : ''}`}
            >
              <span>⚔️</span>
              <span>PARTY ({party.length}/4)</span>
              {campCount > 0 && (
                <span style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 'normal' }}>
                  • 🏕️ {campCount}
                </span>
              )}
            </span>

            <button
              type="button"
              onClick={() => {
                soundFX.playClick()
                setIsCollapsed(true)
              }}
              className="fantasy-button"
              style={{
                height: '22px',
                padding: '0 6px',
                fontSize: '9.5px',
                color: '#94a3b8',
                borderColor: 'rgba(255, 255, 255, 0.2)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxSizing: 'border-box',
              }}
              title="Minimize Party Roster to mini icon dock"
            >
              ◀
            </button>
          </div>

          {/* Row 2: Inspiration on Left, Group & Party Action Buttons on Right */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '24px', gap: '6px' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: '600',
                color: '#fde047',
                letterSpacing: '0.2px',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
              }}
              title="Heroic Inspiration (Max 4): Spend to reroll d20 checks"
            >
              <span>✨</span>
              <span>{inspiration}/4 Inspiration</span>
            </span>

            {/* Right: Equal-sized Group & Party Action Buttons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              {onToggleGroupAll && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playClick()
                    onToggleGroupAll()
                  }}
                  className="fantasy-button"
                  style={{
                    height: '23px',
                    padding: '0 7px',
                    fontSize: '10px',
                    fontWeight: '600',
                    color: isAnyGrouped ? '#38bdf8' : '#94a3b8',
                    borderColor: isAnyGrouped ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 255, 255, 0.2)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '3px',
                    whiteSpace: 'nowrap',
                    boxSizing: 'border-box',
                  }}
                  title={isAnyGrouped ? 'Grouped (All follow). Click or press [G] to Ungroup All.' : 'Ungrouped (Solo movers). Click or press [G] to Group All.'}
                >
                  <span>{isAnyGrouped ? '🔗' : '⛓️‍💥'}</span>
                  <span>{isAnyGrouped ? 'Group' : 'Solo'}</span>
                  <span style={{ opacity: 0.65, fontSize: '8.5px', fontWeight: 'normal' }}>[G]</span>
                </button>
              )}

              {onOpenCampRoster && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playClick()
                    onOpenCampRoster()
                  }}
                  className="fantasy-button"
                  style={{
                    height: '23px',
                    padding: '0 7px',
                    fontSize: '10px',
                    fontWeight: '600',
                    color: '#fbbf24',
                    borderColor: 'rgba(212, 175, 55, 0.45)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '3px',
                    whiteSpace: 'nowrap',
                    boxSizing: 'border-box',
                  }}
                  title="Party & Companion Menu (View on adventure, swap at camp)"
                >
                  <span>👥</span>
                  <span>Party</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Party Cards */}
        {party.map((m) => {
          const isSelected = m.id === activeId
          const hpPercent = Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100))
          const arch = m.archetype ? ARCHETYPES[m.archetype] : null

          return (
            <div
              key={m.id}
              onClick={() => onSelectMember(m.id)}
              className="fantasy-panel"
              style={{
                padding: '10px 12px',
                cursor: 'pointer',
                borderColor: isSelected ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                background: isSelected ? 'rgba(35, 45, 68, 0.95)' : 'var(--bg-panel)',
                transform: isSelected ? 'translateX(4px)' : 'none',
                transition: 'all 0.2s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <CharacterFacePortrait
                  entity={m}
                  size={42}
                  style={{
                    border: isSelected ? '2px solid #fbbf24' : '1.5px solid rgba(212, 175, 55, 0.4)',
                    boxShadow: isSelected ? '0 0 10px rgba(251, 191, 36, 0.5)' : 'none',
                    flexShrink: 0,
                  }}
                />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  {/* Row 1: Character Name + Sheet Button */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <div
                      style={{
                        fontWeight: 'bold',
                        fontSize: '13.5px',
                        color: arch?.color || '#fff',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={m.name}
                    >
                      {m.name}
                    </div>
                    <button
                      type="button"
                      title="Open Character Sheet"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenSheet?.(m)
                      }}
                      style={{
                        background: 'rgba(212, 175, 55, 0.15)',
                        border: '1px solid rgba(212, 175, 55, 0.4)',
                        borderRadius: '4px',
                        color: '#fbbf24',
                        padding: '2px 6px',
                        fontSize: '10px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '3px',
                        flexShrink: 0,
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(212, 175, 55, 0.3)')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(212, 175, 55, 0.15)')}
                    >
                      <span>📜</span>
                      <span style={{ fontSize: '9px', fontWeight: 'bold' }}>SHEET</span>
                    </button>
                  </div>

                  {/* Row 2: Level, Race & Subclass / Class */}
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--text-muted)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      lineHeight: 1.2,
                    }}
                  >
                    Lvl {m.level} {m.raceName ? `${m.raceName} ` : ''}{m.subclassName ? m.subclassName : (arch?.name || 'Adventurer')}
                  </div>
                </div>
              </div>

              {/* Health Bar */}
              <div style={{ marginTop: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', marginBottom: '2px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>HP</span>
                  <span style={{ fontWeight: 'bold', color: m.hp <= 0 ? '#ef4444' : m.hp <= 5 ? '#e74c3c' : '#2ecc71' }}>
                    {m.hp <= 0 ? '0 (DOWNED)' : `${m.hp} / ${m.maxHp}`}
                  </span>
                </div>
                <div style={{ width: '100%', height: '6px', background: '#2d3748', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${hpPercent}%`,
                    height: '100%',
                    background: hpPercent === 0 ? '#ef4444' : hpPercent < 30 ? '#e74c3c' : hpPercent < 60 ? '#f39c12' : '#2ecc71',
                    transition: 'width 0.3s ease',
                  }} />
                </div>
              </div>

              {/* Companion Approval Meter (BG3-style relationship standing for non-player companions) */}
              {!m.isPlayer && companionApproval?.[m.id] && (() => {
                const app = companionApproval[m.id]
                const appPct = Math.max(0, Math.min(100, ((app.score + 100) / 200) * 100))
                const appColor =
                  app.tier === 'Devoted'
                    ? '#f472b6'
                    : app.tier === 'Trusted'
                    ? '#34d399'
                    : app.tier === 'Warm'
                    ? '#fbbf24'
                    : app.tier === 'Cold'
                    ? '#38bdf8'
                    : app.tier === 'Rival'
                    ? '#ef4444'
                    : '#94a3b8'
                return (
                  <div
                    style={{ marginTop: '5px' }}
                    title={`Approval: ${app.tier} (${app.score})${app.recentReason ? `\n${app.recentReason}` : ''}`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', marginBottom: '2px' }}>
                      <span style={{ color: '#94a3b8' }}>Bond</span>
                      <span style={{ fontWeight: 700, color: appColor }}>
                        {app.tier} ({app.score >= 0 ? `+${app.score}` : app.score})
                      </span>
                    </div>
                    <div style={{ width: '100%', height: '3px', background: 'rgba(255,255,255,0.08)', borderRadius: '2px', overflow: 'hidden' }}>
                      <div style={{ width: `${appPct}%`, height: '100%', background: appColor, transition: 'width 0.35s ease' }} />
                    </div>
                  </div>
                )
              })()}

              {/* Downed / Death Saves Indicator & Quick Revive */}
              {m.hp <= 0 && (
                <div
                  style={{
                    marginTop: '6px',
                    padding: '6px 8px',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.4)',
                    borderRadius: '4px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '6px' }}>
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 'bold',
                        color: m.deathSaves?.dead ? '#ef4444' : m.deathSaves?.stabilized ? '#38bdf8' : '#f87171',
                      }}
                    >
                      {m.deathSaves?.dead
                        ? '💀 PERISHED'
                        : m.deathSaves?.stabilized
                        ? '💤 STABILIZED'
                        : '💀 DOWNED (0 HP)'}
                    </span>

                    {/* BG3 Rule: Revival must be initiated by a friendly conscious ally */}
                    {!m.deathSaves?.dead && (() => {
                      const activeHero = party.find((p) => p.id === activeId)
                      const consciousRescuer = activeHero && activeHero.hp > 0 && activeHero.id !== m.id
                        ? activeHero
                        : party.find((p) => p.hp > 0 && p.id !== m.id)

                      if (!consciousRescuer) {
                        return (
                          <span style={{ fontSize: '9px', color: '#fca5a5', fontStyle: 'italic' }}>
                            No conscious allies!
                          </span>
                        )
                      }

                      const hasPotion = inventory.some((it) => it.name.toLowerCase().includes('healing draught') && it.quantity > 0)

                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onHelpAlly?.(consciousRescuer, m)
                            }}
                            className="fantasy-button"
                            style={{
                              padding: '2px 7px',
                              fontSize: '10px',
                              background: 'rgba(56, 189, 248, 0.25)',
                              borderColor: '#38bdf8',
                              color: '#bae6fd',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                            title={`Have conscious ally ${consciousRescuer.name} use the Help action to revive ${m.name} to 1 HP!`}
                          >
                            <span>🤝</span>
                            <span>Help</span>
                          </button>

                          {hasPotion && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                onUseItem?.('Healing Draught', m.id, consciousRescuer.id)
                              }}
                              className="fantasy-button"
                              style={{
                                padding: '2px 6px',
                                fontSize: '10px',
                                background: 'rgba(16, 185, 129, 0.25)',
                                borderColor: '#10b981',
                                color: '#6ee7b7',
                                cursor: 'pointer',
                              }}
                              title={`Have conscious ally ${consciousRescuer.name} administer a Healing Draught to revive ${m.name}!`}
                            >
                              🧪 Potion
                            </button>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                  {!m.deathSaves?.dead && !m.deathSaves?.stabilized && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', color: '#cbd5e1' }}>
                      <span style={{ color: '#86efac' }}>
                        Success: {Array.from({ length: 3 }).map((_, i) => (i < (m.deathSaves?.successes || 0) ? '🟢' : '⚪')).join(' ')}
                      </span>
                      <span style={{ color: '#fca5a5' }}>
                        Failure: {Array.from({ length: 3 }).map((_, i) => (i < (m.deathSaves?.failures || 0) ? '🔴' : '⚪')).join(' ')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* XP Progress Bar */}
              {(() => {
                const xpInfo = getXpProgress(m.xp, m.level)
                const isReady = canEntityLevelUp(m)
                return (
                  <div style={{ marginTop: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', marginBottom: '2px' }}>
                      <span style={{ color: '#fbbf24', fontWeight: 'bold' }}>XP</span>
                      <span style={{ color: '#cbd5e1' }}>
                        {xpInfo.isMaxLevel ? 'MAX TIER' : `${xpInfo.currentTierXp} / ${xpInfo.tierTargetXp} (${xpInfo.percent}%)`}
                      </span>
                    </div>
                    <div style={{ width: '100%', height: '4px', background: '#1e293b', borderRadius: '2px', overflow: 'hidden' }}>
                      <div style={{
                        width: `${xpInfo.percent}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #d97706 0%, #fbbf24 100%)',
                        boxShadow: '0 0 6px rgba(251, 191, 36, 0.6)',
                        transition: 'width 0.4s ease',
                      }} />
                    </div>

                    {isReady && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenLevelUp?.(m)
                        }}
                        className="fantasy-button gold-glow"
                        style={{
                          marginTop: '8px',
                          width: '100%',
                          padding: '5px 8px',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          color: '#fff',
                          background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.45) 0%, rgba(245, 158, 11, 0.65) 100%)',
                          borderColor: '#fbbf24',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        <span>⭐</span>
                        <span>LEVEL UP READY!</span>
                      </button>
                    )}
                  </div>
                )
              })()}

              {/* Stats & Conditions */}
              <div style={{ display: 'flex', gap: '12px', marginTop: '6px', fontSize: '11px', color: '#cbd5e1' }}>
                <span>🛡️ DEF {m.defense}</span>
                <span>👟 SPD {m.speed * 5}ft</span>
                {m.feats && m.feats.length > 0 && (
                  <span style={{ color: '#fbbf24' }}>🏅 {m.feats.length} {m.feats.length === 1 ? 'Feat' : 'Feats'}</span>
                )}
                {m.traits && m.traits.length > 0 && (
                  <span style={{ color: '#6ee7b7' }}>✨ {m.traits.length} {m.traits.length === 1 ? 'Trait' : 'Traits'}</span>
                )}
              </div>

              {(m.conditions || []).length > 0 && (
                <div style={{ display: 'flex', gap: '4px', marginTop: '6px' }}>
                  {(m.conditions || []).map((c) => (
                    <span
                      key={c.id}
                      style={{
                        fontSize: '9px',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        background: '#e74c3c',
                        color: '#fff',
                        fontWeight: 'bold',
                        textTransform: 'uppercase',
                      }}
                    >
                      {c.name} ({c.turns}t)
                    </span>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {/* Drawer Buttons */}
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            onClick={() => setShowInventory(!showInventory)}
            className="fantasy-button"
            style={{ flex: 1.25, padding: '6px 4px', fontSize: '11px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
            title={`Party Bag & Treasury (${(inventory || []).length} items, ${gold} Gold)`}
          >
            <span>🎒 Bag ({(inventory || []).length})</span>
            <span style={{ color: '#fbbf24', fontWeight: 'bold', fontSize: '10.5px' }}>🪙 {gold}g</span>
          </button>
          <button
            onClick={() => {
              soundFX.playClick()
              if (onOpenQuests) {
                onOpenQuests()
              } else {
                setShowQuests(!showQuests)
              }
            }}
            className="fantasy-button"
            style={{ flex: 1, padding: '6px 4px', fontSize: '11px' }}
            title="Open Quest Journal & Chronicles"
          >
            📜 Quests ({(quests || []).length})
          </button>
          {onOpenCampRoster && (
            <button
              onClick={() => {
                soundFX.playClick()
                onOpenCampRoster()
              }}
              className="fantasy-button"
              style={{
                flex: 1,
                padding: '6px 4px',
                fontSize: '11px',
                borderColor: 'rgba(212, 175, 55, 0.4)',
                color: '#fbbf24',
              }}
              title="Party & Companion Menu (View on adventure, swap at camp)"
            >
              👥 Party ({party.length}{campCount > 0 ? `+${campCount}` : ''})
            </button>
          )}
        </div>

        {/* 5e Resting Controls */}
        {(onShortRest || onLongRest) && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
            {onShortRest && (
              <button
                onClick={onShortRest}
                disabled={inCombat}
                className="fantasy-button"
                style={{
                  flex: 1,
                  padding: '6px 4px',
                  fontSize: '10.5px',
                  opacity: inCombat ? 0.45 : 1,
                  cursor: inCombat ? 'not-allowed' : 'pointer',
                  border: '1px solid #38bdf8',
                  color: '#38bdf8',
                  background: 'rgba(56, 189, 248, 0.12)',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
                  transition: 'all 0.15s ease',
                }}
                title={
                  inCombat
                    ? 'Cannot rest while in active combat!'
                    : 'Take a 1-Hour Short Rest: spend Hit Dice (1d8 + CON mod) to heal, and recharge short-rest powers (Second Wind, Fey Step, Pact Magic, Ki)'
                }
              >
                🏕️ Short Rest (1h)
              </button>
            )}
            {onLongRest && (
              <button
                type="button"
                onClick={isAtCamp ? onLongRest : undefined}
                disabled={inCombat || !isAtCamp}
                className="fantasy-button"
                style={{
                  flex: 1,
                  padding: '6px 4px',
                  fontSize: '10.5px',
                  opacity: inCombat || !isAtCamp ? 0.4 : 1,
                  cursor: inCombat || !isAtCamp ? 'not-allowed' : 'pointer',
                  border: isAtCamp ? '1px solid #c084fc' : '1px dashed rgba(255, 255, 255, 0.2)',
                  color: isAtCamp ? '#e9d5ff' : '#94a3b8',
                  background: isAtCamp ? 'rgba(192, 132, 252, 0.12)' : 'rgba(0, 0, 0, 0.25)',
                  boxShadow: isAtCamp ? '0 2px 6px rgba(0,0,0,0.3)' : 'none',
                  transition: 'all 0.15s ease',
                }}
                title={
                  inCombat
                    ? 'Cannot rest while in active combat!'
                    : !isAtCamp
                    ? 'A Long Rest (8 Hours) requires returning to Camp Sanctuary! Click the ⛺ Camp button above.'
                    : 'Take an 8-Hour Long Rest: fully restore 100% HP, cure temporary conditions, and recharge all abilities & spell slots'
                }
              >
                {isAtCamp ? '🛌 Long Rest (8h)' : '🛌 Long Rest (Camp Only)'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inventory Modal */}
      {showInventory && (
        <div className="fantasy-panel" style={{
          position: 'absolute',
          top: '280px',
          left: '16px',
          width: '300px',
          maxHeight: '340px',
          overflowY: 'auto',
          padding: '14px',
          zIndex: 60,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <h4 className="gold-title" style={{ fontSize: '14px' }}>Party Inventory</h4>
            <button onClick={() => setShowInventory(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
          </div>

          {/* Treasury Banner */}
          <div
            style={{
              background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.2) 0%, rgba(20, 24, 38, 0.75) 100%)',
              border: '1px solid rgba(212, 175, 55, 0.45)',
              borderRadius: '6px',
              padding: '6px 10px',
              marginBottom: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: '0 0 10px rgba(212, 175, 55, 0.15)',
            }}
          >
            <span style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              Party Treasury
            </span>
            <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '4px' }}>
              🪙 {gold} Gold
            </span>
          </div>

          {(inventory || []).map((item, idx) => {
            const isGold = item.name.toLowerCase() === 'gold coins' || item.name.toLowerCase() === 'gold'
            const isUsable = item.kind === 'potion' || item.name.toLowerCase().includes('draught') || item.name.toLowerCase().includes('potion') || item.name.toLowerCase().includes('ration')
            const activeHero = party.find((p) => p.id === activeId)
            const isTargetDowned = activeHero && activeHero.hp <= 0
            const consciousInitiator = activeHero && activeHero.hp > 0 ? activeHero : party.find((p) => p.hp > 0)
            const actionLabel = item.name.toLowerCase().includes('ration')
              ? (isTargetDowned ? '🍞 Feed' : '🍞 Eat')
              : item.kind === 'potion' || item.name.toLowerCase().includes('draught') || item.name.toLowerCase().includes('potion')
              ? (isTargetDowned ? '🧪 Administer' : '🧪 Drink')
              : '⚡ Use'

            return (
              <div key={idx} style={{ padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 'bold', color: isGold ? '#fbbf24' : item.quantity > 0 ? '#fff' : '#ef4444' }}>
                    {isGold ? '🪙 ' : ''}{item.quantity}× {item.name}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{item.description}</div>
                </div>
                {isUsable && onUseItem && (
                  <button
                    onClick={() => onUseItem(item.name, activeId, consciousInitiator?.id)}
                    disabled={item.quantity <= 0 || !consciousInitiator}
                    className="fantasy-button"
                    style={{
                      padding: '4px 8px',
                      fontSize: '11px',
                      whiteSpace: 'nowrap',
                      opacity: item.quantity > 0 && consciousInitiator ? 1 : 0.4,
                      cursor: item.quantity > 0 && consciousInitiator ? 'pointer' : 'not-allowed',
                      borderColor: item.kind === 'potion' || item.name.toLowerCase().includes('draught') ? '#10b981' : '#f59e0b',
                      color: item.kind === 'potion' || item.name.toLowerCase().includes('draught') ? '#34d399' : '#fbbf24',
                    }}
                    title={item.quantity <= 0 ? 'Depleted' : !consciousInitiator ? 'No conscious allies to administer items!' : isTargetDowned ? `Have ${consciousInitiator.name} administer to ${activeHero?.name}` : `Use on ${activeHero?.name || 'character'}`}
                  >
                    {actionLabel}
                  </button>
                )}
              </div>
            )
          })}
          {(!inventory || inventory.length === 0) && (
            <div style={{ padding: '16px 0', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
              Party pack is empty.
            </div>
          )}
        </div>
      )}

      {/* Quests Modal */}
      {showQuests && (
        <div className="fantasy-panel" style={{
          position: 'absolute',
          top: '260px',
          left: '16px',
          width: '280px',
          maxHeight: '320px',
          overflowY: 'auto',
          padding: '14px',
          zIndex: 60,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <h4 className="gold-title" style={{ fontSize: '14px' }}>Campaign Quests</h4>
            <button onClick={() => setShowQuests(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
          </div>
          {(quests || []).map((q, idx) => (
            <div key={idx} style={{ padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: '12px' }}>
              <div style={{ fontWeight: 'bold', color: 'var(--text-gold)' }}>[{q.status.toUpperCase()}] {q.title}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{q.note}</div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

