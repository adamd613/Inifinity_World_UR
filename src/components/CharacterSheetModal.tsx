import React, { useState } from 'react'
import type { Entity, Attribute, Item, EquipmentSlot, EquippedGear, ItemBonus, GameState } from '../../shared/types'
import { ATTRIBUTES } from '../../shared/types'
import { ARCHETYPES, ABILITIES, FEATS, SUBCLASSES, TRAITS, getXpProgress, canEntityLevelUp, getAbilitySummary } from '../../shared/rules'
import {
  EQUIPMENT_SLOTS,
  inferItemSlot,
  isItemEquipable,
  getItemBonuses,
  getGearTotalBonuses,
  equipItemToEntity,
  unequipItemFromEntity,
  getStarterLootPack,
} from '../../shared/equipment'
import { attrMod, signed } from '../../shared/dice'
import { soundFX } from '../audio/SoundFX'
import { saveCharacter } from '../utils/saveManager'
import { CharacterFacePortrait } from './CharacterFacePortrait'
import { formatCr, xpToCr } from '../../shared/combatRating'

interface CharacterSheetModalProps {
  entity: Entity
  gameState?: GameState
  inventory?: Item[]
  onUpdateEntity?: (updatedEntity: Entity, updatedInventory?: Item[]) => void
  onUseItem?: (item: Item) => void
  onOpenLevelUp?: (entity: Entity) => void
  onSaveHeroToVault?: (entity: Entity) => void
  onRollCheck?: (entity: Entity, attr: Attribute) => void
  onKickCompanion?: (memberId: string) => void
  onClose: () => void
  zIndex?: number
}

const ATTRIBUTE_LABELS: Record<Attribute, { name: string; icon: string }> = {
  might: { name: 'Might', icon: '💪' },
  agility: { name: 'Agility', icon: '🏃' },
  resilience: { name: 'Resilience', icon: '🛡️' },
  intellect: { name: 'Intellect', icon: '🧠' },
  awareness: { name: 'Awareness', icon: '👁️' },
  presence: { name: 'Presence', icon: '👑' },
}

export const CharacterSheetModal: React.FC<CharacterSheetModalProps> = ({
  entity,
  gameState,
  inventory,
  onUpdateEntity,
  onUseItem,
  onOpenLevelUp,
  onSaveHeroToVault,
  onRollCheck,
  onKickCompanion,
  onClose,
  zIndex = 300,
}) => {
  const [tab, setTab] = useState<'stats' | 'abilities' | 'equipment' | 'bio'>('stats')
  const [equipmentFilter, setEquipmentFilter] = useState<'all' | 'weapons' | 'armor' | 'accessories' | 'consumables'>('all')
  const [gearSearch, setGearSearch] = useState('')
  const [gearToast, setGearToast] = useState<string | null>(null)
  const [savedToVaultMsg, setSavedToVaultMsg] = useState<string | null>(null)
  const [confirmKick, setConfirmKick] = useState(false)
  const arch = entity.archetype ? ARCHETYPES[entity.archetype] : null
  const subclass = entity.subclass ? SUBCLASSES[entity.subclass] : null
  const xpInfo = getXpProgress(entity.xp, entity.level)
  const isLevelUpReady = canEntityLevelUp(entity)

  const equippedCount = Object.values(entity.equipment || {}).filter(Boolean).length
  const totalGearBonuses = getGearTotalBonuses(entity.equipment)

  const packItems = inventory || gameState?.inventory || []
  const filteredInventory = packItems.filter((item) => {
    if (gearSearch.trim()) {
      const q = gearSearch.toLowerCase().trim()
      const matchesName = item.name.toLowerCase().includes(q)
      const matchesDesc = (item.description || '').toLowerCase().includes(q)
      if (!matchesName && !matchesDesc) return false
    }
    if (equipmentFilter === 'all') return true
    const slot = inferItemSlot(item)
    if (equipmentFilter === 'weapons') return slot === 'mainHand' || item.kind === 'weapon'
    if (equipmentFilter === 'armor') return slot === 'armor' || slot === 'offHand' || slot === 'head' || item.kind === 'armor'
    if (equipmentFilter === 'accessories') return slot === 'accessory'
    if (equipmentFilter === 'consumables') return item.kind === 'potion' || !isItemEquipable(item)
    return true
  })

  const handleEquipItem = (item: Item, targetSlot?: EquipmentSlot) => {
    soundFX.playClick()
    const currentInv = inventory || gameState?.inventory || []
    const slot = targetSlot || inferItemSlot(item)
    const { updatedEntity, updatedInventory } = equipItemToEntity(entity, item, slot, currentInv)
    onUpdateEntity?.(updatedEntity, updatedInventory)
    const bonuses = getItemBonuses(item)
    const bonusText = Object.entries(bonuses)
      .filter(([_, v]) => !!v)
      .map(([k, v]) => `+${v} ${k.toUpperCase()}`)
      .join(', ')
    setGearToast(`⚔️ Equipped "${item.name}"${bonusText ? ` (${bonusText})` : ''} on ${entity.name}!`)
    setTimeout(() => setGearToast(null), 3200)
  }

  const handleUnequipSlot = (slot: EquipmentSlot) => {
    soundFX.playClick()
    const currentInv = inventory || gameState?.inventory || []
    const prevItem = entity.equipment?.[slot]
    if (!prevItem) return
    const { updatedEntity, updatedInventory } = unequipItemFromEntity(entity, slot, currentInv)
    onUpdateEntity?.(updatedEntity, updatedInventory)
    setGearToast(`🛡️ Unequipped "${prevItem.name}" to inventory pack.`)
    setTimeout(() => setGearToast(null), 3200)
  }

  const handleAddStarterStash = () => {
    soundFX.playClick()
    const currentInv = [...(inventory || gameState?.inventory || [])]
    const starterPack = getStarterLootPack()
    for (const item of starterPack) {
      const existing = currentInv.find((i) => i.name.toLowerCase() === item.name.toLowerCase())
      if (existing) {
        existing.quantity += item.quantity
      } else {
        currentInv.push({ ...item })
      }
    }
    onUpdateEntity?.(entity, currentInv)
    setGearToast('🎁 Added Adventurer’s Gear Pack to party stash!')
    setTimeout(() => setGearToast(null), 3200)
  }

  const handleSaveToVault = () => {
    soundFX.playClick()
    saveCharacter({
      id: entity.id.startsWith('vault_') ? entity.id : `vault_${entity.name.toLowerCase().replace(/\s+/g, '_')}_${entity.id.slice(-4)}`,
      name: entity.name,
      pronouns: entity.pronouns,
      archetype: entity.archetype,
      race: entity.race,
      raceName: entity.raceName,
      origin: entity.origin,
      traits: entity.traits,
      attributes: entity.attributes,
      appearance: entity.appearance,
      bio: entity.bio,
      color: entity.color,
      level: entity.level || 1,
      xp: entity.xp || 0,
      maxHp: entity.maxHp,
      hp: entity.maxHp,
      defense: entity.defense,
      speed: entity.speed,
      subclass: entity.subclass,
      subclassName: entity.subclassName,
      feats: entity.feats,
      abilities: entity.abilities,
      passives: entity.passives,
    })
    onSaveHeroToVault?.(entity)
    setSavedToVaultMsg(`✅ "${entity.name}" (Lvl ${entity.level}) saved to Hero Vault!`)
    setTimeout(() => setSavedToVaultMsg(null), 3500)
  }

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(0, 0, 0, 0.8)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex,
        padding: '16px',
      }}
    >
      <div
        className="fantasy-panel filigree"
        style={{
          width: 'min(820px, 96vw)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          border: '1.5px solid var(--border-gold-bright)',
          boxShadow: '0 0 35px rgba(0,0,0,0.9), 0 0 20px rgba(212, 175, 55, 0.25)',
          background: 'linear-gradient(180deg, rgba(24, 28, 44, 0.98) 0%, rgba(14, 16, 26, 0.98) 100%)',
          borderRadius: '8px',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px 14px',
            borderBottom: '1px solid var(--border-gold)',
            background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.1) 0%, transparent 100%)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <CharacterFacePortrait
              entity={entity}
              size={52}
              style={{
                border: '2px solid var(--border-gold)',
                boxShadow: '0 0 12px rgba(212, 175, 55, 0.4)',
              }}
            />

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 className="gold-title" style={{ fontSize: '22px', margin: 0 }}>
                  {entity.name}
                </h2>
                {subclass && (
                  <span
                    style={{
                      fontSize: '10px',
                      background: 'rgba(212, 175, 55, 0.2)',
                      border: '1px solid rgba(212, 175, 55, 0.4)',
                      color: '#fbbf24',
                      padding: '2px 7px',
                      borderRadius: '10px',
                      fontWeight: 'bold',
                      letterSpacing: '0.5px',
                    }}
                  >
                    {subclass.name}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span>Level {entity.level} {entity.raceName ? `${entity.raceName} ` : ''}{arch?.name || (entity.faction === 'enemy' ? 'Hostile Foe' : 'Hero')} {entity.origin ? `• ${entity.origin}` : ''}</span>
                {entity.faction === 'enemy' && (
                  <span
                    style={{
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'rgba(239, 68, 68, 0.2)',
                      border: '1px solid rgba(239, 68, 68, 0.5)',
                      color: '#fca5a5',
                      fontWeight: 'bold',
                      letterSpacing: '0.4px',
                    }}
                    title={`Challenge Rating: ${formatCr(entity.cr ?? xpToCr(entity.xpValue || 50))} (Grants +${entity.xpValue || 50} XP on defeat)`}
                  >
                    🎯 {formatCr(entity.cr ?? xpToCr(entity.xpValue || 50))} (+{entity.xpValue || 50} XP)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {isLevelUpReady && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  onClose()
                  onOpenLevelUp?.(entity)
                }}
                className="fantasy-button gold-glow"
                style={{
                  padding: '6px 14px',
                  fontSize: '11px',
                  fontWeight: 'bold',
                  background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.5) 0%, rgba(245, 158, 11, 0.75) 100%)',
                  borderColor: '#fbbf24',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
                title={`Level Up ${entity.name} to Level ${entity.level + 1} now!`}
              >
                <span>⭐</span>
                <span>Level Up to Level {entity.level + 1}!</span>
              </button>
            )}

            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                color: '#fff',
                fontSize: '22px',
                cursor: 'pointer',
                padding: '4px',
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'rgba(0, 0, 0, 0.3)',
            padding: '0 20px',
            gap: '8px',
            overflowX: 'auto',
          }}
        >
          <button
            onClick={() => {
              setTab('stats')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '10px 14px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              color: tab === 'stats' ? '#fbbf24' : '#94a3b8',
              borderBottom: tab === 'stats' ? '2px solid #fbbf24' : '2px solid transparent',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            📊 Statistics & Attributes
          </button>

          <button
            onClick={() => {
              setTab('abilities')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '10px 14px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              color: tab === 'abilities' ? '#fbbf24' : '#94a3b8',
              borderBottom: tab === 'abilities' ? '2px solid #fbbf24' : '2px solid transparent',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            ⚡ Abilities & Spells ({entity.abilities.length})
          </button>

          <button
            onClick={() => {
              setTab('equipment')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '10px 14px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              color: tab === 'equipment' ? '#fbbf24' : '#94a3b8',
              borderBottom: tab === 'equipment' ? '2px solid #fbbf24' : '2px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            <span>🛡️ Equipment & Gear</span>
            <span
              style={{
                fontSize: '10px',
                background: equippedCount > 0 ? 'rgba(212, 175, 55, 0.25)' : 'rgba(255, 255, 255, 0.1)',
                color: equippedCount > 0 ? '#fbbf24' : '#94a3b8',
                padding: '1px 6px',
                borderRadius: '8px',
                fontWeight: 'bold',
              }}
            >
              {equippedCount}/5
            </span>
          </button>

          <button
            onClick={() => {
              setTab('bio')
              soundFX.playClick()
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '10px 14px',
              fontSize: '11.5px',
              fontWeight: 'bold',
              color: tab === 'bio' ? '#fbbf24' : '#94a3b8',
              borderBottom: tab === 'bio' ? '2px solid #fbbf24' : '2px solid transparent',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            📜 Lore & Backstory
          </button>
        </div>

        {/* Body Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
          {tab === 'stats' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Vital Bars */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                {/* Health Card */}
                <div
                  style={{
                    background: 'rgba(231, 76, 60, 0.08)',
                    border: '1px solid rgba(231, 76, 60, 0.25)',
                    borderRadius: '6px',
                    padding: '10px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#fca5a5' }}>
                    <span>HIT POINTS</span>
                    <span style={{ fontWeight: 'bold' }}>{entity.hp} / {entity.maxHp} HP</span>
                  </div>
                  <div style={{ width: '100%', height: '6px', background: '#334155', borderRadius: '3px', marginTop: '6px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.max(0, Math.min(100, (entity.hp / entity.maxHp) * 100))}%`,
                        height: '100%',
                        background: '#ef4444',
                      }}
                    />
                  </div>
                </div>

                {/* XP Progress Card */}
                <div
                  style={{
                    background: 'rgba(212, 175, 55, 0.08)',
                    border: '1px solid rgba(212, 175, 55, 0.25)',
                    borderRadius: '6px',
                    padding: '10px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#fbbf24' }}>
                    <span>EXPERIENCE</span>
                    <span style={{ fontWeight: 'bold' }}>
                      {xpInfo.isMaxLevel ? 'MAX TIER' : `${xpInfo.currentTierXp} / ${xpInfo.tierTargetXp} XP (${xpInfo.percent}%)`}
                    </span>
                  </div>
                  <div style={{ width: '100%', height: '6px', background: '#334155', borderRadius: '3px', marginTop: '6px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${xpInfo.percent}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #d97706, #fbbf24)',
                      }}
                    />
                  </div>
                  {isLevelUpReady && (
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playClick()
                        onClose()
                        onOpenLevelUp?.(entity)
                      }}
                      className="fantasy-button gold-glow"
                      style={{
                        marginTop: '10px',
                        width: '100%',
                        padding: '8px 12px',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        color: '#fff',
                        background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.6) 0%, rgba(245, 158, 11, 0.85) 100%)',
                        borderColor: '#fbbf24',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      <span>⭐</span>
                      <span>LEVEL UP TO LEVEL {entity.level + 1} NOW!</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Core Combat Stats Bar */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '8px',
                  background: 'rgba(0,0,0,0.3)',
                  padding: '10px',
                  borderRadius: '6px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  textAlign: 'center',
                }}
              >
                <div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Defense</div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#fff' }}>🛡️ {entity.defense}</div>
                </div>
                <div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Speed</div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#fff' }}>👟 {entity.speed * 5}ft</div>
                </div>
                <div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Proficiency</div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#60a5fa' }}>+{2 + Math.floor((entity.level - 1) / 4)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Total XP</div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#fbbf24' }}>{entity.xp}</div>
                </div>
              </div>

              {/* Attributes Grid */}
              <div>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 'bold', display: 'block', marginBottom: '8px' }}>
                  Core Attributes & Modifiers
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {ATTRIBUTES.map((attr) => {
                    const info = ATTRIBUTE_LABELS[attr]
                    const val = entity.attributes[attr]
                    const mod = attrMod(val)
                    return (
                      <div
                        key={attr}
                        style={{
                          background: 'rgba(0,0,0,0.25)',
                          border: '1px solid rgba(255,255,255,0.08)',
                          borderRadius: '6px',
                          padding: '8px 10px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>{info.icon}</span>
                          <div>
                            <div style={{ fontSize: '11.5px', fontWeight: 'bold', color: '#fff' }}>{info.name}</div>
                            <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                              <strong style={{ color: '#fff' }}>{val}</strong> ({signed(mod)})
                            </div>
                          </div>
                        </div>
                        {onRollCheck && (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playDiceRoll()
                              onRollCheck(entity, attr)
                            }}
                            className="fantasy-button"
                            style={{
                              padding: '4px 8px',
                              fontSize: '10.5px',
                              fontWeight: 'bold',
                              color: '#fbbf24',
                              borderColor: 'rgba(212, 175, 55, 0.4)',
                              background: 'rgba(212, 175, 55, 0.1)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px',
                              cursor: 'pointer',
                            }}
                            title={`Roll d20 + ${signed(mod)} for ${info.name} Check`}
                          >
                            <span>🎲</span>
                            <span>Roll</span>
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Subclass & Passives / Feats */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                {/* Passives */}
                <div style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', padding: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Active Passives & Traits
                  </div>
                  {entity.passives?.length ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {entity.passives.map((p, idx) => (
                        <div key={idx} style={{ fontSize: '11px', color: '#cbd5e1' }}>
                          • <strong style={{ color: '#fff' }}>{p}</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No active subclass passives yet. Unlocks at Level 2!
                    </div>
                  )}
                </div>

                {/* Feats */}
                <div style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', padding: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Chosen Feats
                  </div>
                  {entity.feats?.length ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {entity.feats.map((fId) => {
                        const feat = FEATS[fId]
                        return (
                          <div key={fId} style={{ fontSize: '11px', color: '#cbd5e1' }}>
                            {feat?.icon || '⭐'} <strong style={{ color: '#fff' }}>{feat?.name || fId}</strong> ({feat?.effectSummary})
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No feats chosen yet. Can be selected at milestone levels!
                    </div>
                  )}
                </div>

                {/* Class & Racial Traits */}
                {entity.traits && entity.traits.length > 0 && (
                  <div style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', padding: '12px' }}>
                    <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '6px' }}>
                      Class & Racial Traits
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {entity.traits.map((tId) => {
                        const tr = TRAITS[tId]
                        return (
                          <div key={tId} style={{ fontSize: '11px', color: '#cbd5e1' }}>
                            {tr?.icon || '✨'} <strong style={{ color: '#fff' }}>{tr?.name || tId}</strong>: {tr?.effectSummary || tr?.description}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'abilities' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>
                All tactical actions and spells currently known by {entity.name}.
              </div>

              {entity.abilities.map((abId) => {
                const ab = ABILITIES[abId]
                if (!ab) return null
                const usesLeft = entity.abilityUses?.[abId]
                const summary = getAbilitySummary(ab, entity)
                const costBg =
                  ab.cost === 'action'
                    ? 'rgba(16, 185, 129, 0.2)'
                    : ab.cost === 'reaction'
                    ? 'rgba(192, 132, 252, 0.22)'
                    : 'rgba(245, 158, 11, 0.22)'
                const costFg =
                  ab.cost === 'action'
                    ? '#6ee7b7'
                    : ab.cost === 'reaction'
                    ? '#d8b4fe'
                    : '#fde047'

                return (
                  <div
                    key={abId}
                    style={{
                      background: 'rgba(0,0,0,0.3)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      borderRadius: '6px',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '22px',
                        width: '38px',
                        height: '38px',
                        borderRadius: '6px',
                        background: 'rgba(212, 175, 55, 0.12)',
                        border: '1px solid rgba(212, 175, 55, 0.3)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {ab.icon}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <div style={{ fontWeight: 'bold', fontSize: '13.5px', color: '#fff' }}>
                          {ab.name}
                        </div>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                          <span
                            style={{
                              fontSize: '9px',
                              background: costBg,
                              color: costFg,
                              padding: '2px 6px',
                              borderRadius: '3px',
                              fontWeight: 'bold',
                              textTransform: 'uppercase',
                            }}
                          >
                            {ab.cost}
                          </span>
                          {usesLeft !== undefined && (
                            <span style={{ fontSize: '10px', color: '#60a5fa', fontWeight: 'bold' }}>
                              {usesLeft}/{ab.uses} {ab.recharge === 'short_rest' ? 'SR' : ab.recharge === 'long_rest' ? 'LR' : 'Uses'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '3px', lineHeight: '1.38' }}>
                        {ab.description}
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px', fontSize: '10px' }}>
                        <span style={{ padding: '1px 6px', borderRadius: '3px', background: 'rgba(148,163,184,0.14)', color: '#cbd5e1' }}>
                          {summary.rangeLabel}{summary.aoeLabel ? ` • ${summary.aoeLabel}` : ''}
                        </span>
                        <span style={{ padding: '1px 6px', borderRadius: '3px', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc' }}>
                          {summary.resolutionLabel}
                        </span>
                        {summary.damageOrHealLabel && (
                          <span style={{ padding: '1px 6px', borderRadius: '3px', background: 'rgba(248,113,113,0.14)', color: '#fca5a5', fontWeight: 600 }}>
                            {summary.damageOrHealLabel}
                          </span>
                        )}
                        {summary.effectLabel && (
                          <span style={{ padding: '1px 6px', borderRadius: '3px', background: 'rgba(192,132,252,0.14)', color: '#e9d5ff' }}>
                            {summary.effectLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {tab === 'equipment' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {gearToast && (
                <div
                  style={{
                    background: 'rgba(212, 175, 55, 0.18)',
                    border: '1px solid #fbbf24',
                    borderRadius: '6px',
                    padding: '8px 14px',
                    color: '#fbbf24',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <span>✨</span>
                  <span>{gearToast}</span>
                </div>
              )}

              {/* Two-column layout: Left = Equipped Slots (Paper Doll), Right = Party Equipment Stash */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                {/* LEFT COLUMN: HERO LOADOUT */}
                <div
                  style={{
                    background: 'rgba(0,0,0,0.3)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '8px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '8px' }}>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fbbf24', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                        Equipped Loadout
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                        {entity.name} • {equippedCount}/5 Slots Equipped
                      </div>
                    </div>
                    <div style={{ fontSize: '11px', color: '#60a5fa', fontWeight: 'bold' }}>
                      🛡️ {entity.defense} DEF {totalGearBonuses.defense ? `(+${totalGearBonuses.defense} Gear)` : ''}
                    </div>
                  </div>

                  {/* 5 Slots */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {EQUIPMENT_SLOTS.map((slotDef) => {
                      const equippedItem = entity.equipment?.[slotDef.id]
                      const bonuses = equippedItem ? getItemBonuses(equippedItem) : null
                      const bonusEntries = bonuses ? Object.entries(bonuses).filter(([_, v]) => !!v) : []

                      return (
                        <div
                          key={slotDef.id}
                          style={{
                            background: equippedItem ? 'rgba(212, 175, 55, 0.07)' : 'rgba(0,0,0,0.2)',
                            border: equippedItem ? '1px solid rgba(212, 175, 55, 0.35)' : '1px dashed rgba(255,255,255,0.12)',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                width: '36px',
                                height: '36px',
                                borderRadius: '6px',
                                background: equippedItem ? 'rgba(212, 175, 55, 0.15)' : 'rgba(255,255,255,0.04)',
                                border: '1px solid ' + (equippedItem ? '#fbbf24' : 'rgba(255,255,255,0.1)'),
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '18px',
                                flexShrink: 0,
                              }}
                            >
                              {slotDef.icon}
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                  {slotDef.label}
                                </span>
                                {equippedItem?.rarity && (
                                  <span
                                    style={{
                                      fontSize: '9px',
                                      textTransform: 'uppercase',
                                      fontWeight: 'bold',
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      background: equippedItem.rarity === 'rare' ? 'rgba(59, 130, 246, 0.2)' : 'rgba(212, 175, 55, 0.2)',
                                      color: equippedItem.rarity === 'rare' ? '#60a5fa' : '#fbbf24',
                                    }}
                                  >
                                    {equippedItem.rarity}
                                  </span>
                                )}
                              </div>

                              {equippedItem ? (
                                <>
                                  <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {equippedItem.name}
                                  </div>
                                  {bonusEntries.length > 0 && (
                                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '2px' }}>
                                      {bonusEntries.map(([k, v]) => (
                                        <span
                                          key={k}
                                          style={{
                                            fontSize: '9.5px',
                                            background: 'rgba(34, 197, 94, 0.15)',
                                            border: '1px solid rgba(34, 197, 94, 0.3)',
                                            color: '#4ade80',
                                            padding: '1px 5px',
                                            borderRadius: '3px',
                                            fontWeight: 'bold',
                                          }}
                                        >
                                          +{v} {k.toUpperCase()}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.3)', fontStyle: 'italic' }}>
                                  Empty Slot
                                </div>
                              )}
                            </div>
                          </div>

                          {equippedItem && (
                            <button
                              type="button"
                              onClick={() => handleUnequipSlot(slotDef.id)}
                              className="fantasy-button"
                              style={{
                                padding: '4px 8px',
                                fontSize: '10px',
                                color: '#f87171',
                                borderColor: 'rgba(239, 68, 68, 0.4)',
                                background: 'rgba(239, 68, 68, 0.1)',
                                flexShrink: 0,
                                cursor: 'pointer',
                              }}
                              title={`Unequip ${equippedItem.name} to inventory pack`}
                            >
                              Unequip
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Combined Gear Modifiers Box */}
                  <div
                    style={{
                      background: 'rgba(0,0,0,0.25)',
                      border: '1px solid rgba(255,255,255,0.06)',
                      borderRadius: '6px',
                      padding: '10px 12px',
                      marginTop: '4px',
                    }}
                  >
                    <div style={{ fontSize: '10px', color: 'var(--text-gold)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 'bold', marginBottom: '6px' }}>
                      Combined Gear Modifiers
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {Object.entries(totalGearBonuses).filter(([_, v]) => (v || 0) !== 0).length > 0 ? (
                        Object.entries(totalGearBonuses)
                          .filter(([_, v]) => (v || 0) !== 0)
                          .map(([k, v]) => (
                            <span
                              key={k}
                              style={{
                                fontSize: '10px',
                                background: 'rgba(212, 175, 55, 0.15)',
                                border: '1px solid rgba(212, 175, 55, 0.3)',
                                color: '#fbbf24',
                                padding: '2px 7px',
                                borderRadius: '4px',
                                fontWeight: 'bold',
                              }}
                            >
                              +{v} {k.toUpperCase()}
                            </span>
                          ))
                      ) : (
                        <span style={{ fontSize: '10.5px', color: '#64748b', fontStyle: 'italic' }}>
                          No active gear modifiers. Equip items from the party stash.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN: PARTY INVENTORY / STASH */}
                <div
                  style={{
                    background: 'rgba(0,0,0,0.3)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '8px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fbbf24', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                        Party Inventory & Stash
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#94a3b8', display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span>{(inventory || gameState?.inventory || []).length} Items in Pack</span>
                        <span style={{ color: '#fbbf24', fontWeight: 'bold' }}>🪙 {gameState?.gold ?? 0} Gold</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddStarterStash}
                      className="fantasy-button"
                      style={{
                        padding: '3px 8px',
                        fontSize: '10px',
                        color: '#fbbf24',
                        borderColor: 'rgba(212, 175, 55, 0.4)',
                        background: 'rgba(212, 175, 55, 0.1)',
                        cursor: 'pointer',
                      }}
                      title="Add starter weapons, armor, shields, and rings to stash"
                    >
                      🎁 Starter Pack
                    </button>
                  </div>

                  {/* Search and Filters */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <input
                      type="text"
                      placeholder="Search items by name or effect..."
                      value={gearSearch}
                      onChange={(e) => setGearSearch(e.target.value)}
                      style={{
                        background: 'rgba(0, 0, 0, 0.4)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        borderRadius: '4px',
                        padding: '6px 10px',
                        color: '#fff',
                        fontSize: '11px',
                        outline: 'none',
                      }}
                    />

                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'weapons', label: '⚔️ Weapons' },
                        { id: 'armor', label: '🛡️ Armor' },
                        { id: 'accessories', label: '💍 Accessories' },
                        { id: 'consumables', label: '🧪 Potions' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            setEquipmentFilter(f.id as any)
                            soundFX.playClick()
                          }}
                          style={{
                            background: equipmentFilter === f.id ? 'rgba(212, 175, 55, 0.25)' : 'rgba(0,0,0,0.2)',
                            border: '1px solid ' + (equipmentFilter === f.id ? '#fbbf24' : 'rgba(255,255,255,0.08)'),
                            color: equipmentFilter === f.id ? '#fbbf24' : '#94a3b8',
                            padding: '3px 7px',
                            borderRadius: '4px',
                            fontSize: '10px',
                            fontWeight: 'bold',
                            cursor: 'pointer',
                          }}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Item List */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '310px', overflowY: 'auto', paddingRight: '4px' }}>
                    {filteredInventory.length === 0 ? (
                      <div style={{ padding: '24px 12px', textAlign: 'center', color: '#64748b', fontSize: '11.5px' }}>
                        <div>No items match the current filter.</div>
                        <button
                          type="button"
                          onClick={handleAddStarterStash}
                          className="fantasy-button gold-glow"
                          style={{ marginTop: '10px', padding: '6px 14px', fontSize: '11px', color: '#fff' }}
                        >
                          🎁 Claim Adventurer Gear Pack
                        </button>
                      </div>
                    ) : (
                      filteredInventory.map((item, idx) => {
                        const equipable = isItemEquipable(item)
                        const slot = inferItemSlot(item)
                        const bonuses = getItemBonuses(item)
                        const bonusEntries = Object.entries(bonuses).filter(([_, v]) => !!v)
                        const isEquippedOnActor = entity.equipment?.[slot]?.name.toLowerCase() === item.name.toLowerCase()

                        return (
                          <div
                            key={`${item.name}_${idx}`}
                            style={{
                              background: 'rgba(0,0,0,0.25)',
                              border: '1px solid rgba(255,255,255,0.08)',
                              borderRadius: '6px',
                              padding: '8px 10px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                            }}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#fff' }}>
                                  {item.name}
                                </span>
                                {item.quantity > 1 && (
                                  <span style={{ fontSize: '9.5px', background: 'rgba(255,255,255,0.1)', color: '#94a3b8', padding: '1px 5px', borderRadius: '4px' }}>
                                    x{item.quantity}
                                  </span>
                                )}
                                {equipable && (
                                  <span style={{ fontSize: '9px', background: 'rgba(212, 175, 55, 0.15)', color: '#fbbf24', padding: '1px 5px', borderRadius: '4px' }}>
                                    [{slot.toUpperCase()}]
                                  </span>
                                )}
                              </div>

                              {item.description && (
                                <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px', lineHeight: '1.3' }}>
                                  {item.description}
                                </div>
                              )}

                              {bonusEntries.length > 0 && (
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
                                  {bonusEntries.map(([k, v]) => (
                                    <span
                                      key={k}
                                      style={{
                                        fontSize: '9px',
                                        background: 'rgba(34, 197, 94, 0.12)',
                                        border: '1px solid rgba(34, 197, 94, 0.25)',
                                        color: '#4ade80',
                                        padding: '1px 4px',
                                        borderRadius: '3px',
                                        fontWeight: 'bold',
                                      }}
                                    >
                                      +{v} {k.toUpperCase()}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                              {equipable ? (
                                <button
                                  type="button"
                                  onClick={() => handleEquipItem(item, slot)}
                                  className="fantasy-button"
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: '10.5px',
                                    fontWeight: 'bold',
                                    color: '#fbbf24',
                                    borderColor: 'rgba(212, 175, 55, 0.5)',
                                    background: 'rgba(212, 175, 55, 0.15)',
                                    cursor: 'pointer',
                                  }}
                                  title={`Equip ${item.name} to ${slot} slot`}
                                >
                                  {isEquippedOnActor ? 'Equipped' : entity.equipment?.[slot] ? 'Swap' : 'Equip'}
                                </button>
                              ) : onUseItem ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundFX.playClick()
                                    onUseItem(item)
                                  }}
                                  className="fantasy-button"
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: '10.5px',
                                    fontWeight: 'bold',
                                    color: '#34d399',
                                    borderColor: 'rgba(52, 211, 153, 0.4)',
                                    background: 'rgba(52, 211, 153, 0.1)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  Use
                                </button>
                              ) : null}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'bio' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', padding: '14px' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Character Origin & Background
                </div>
                <div style={{ fontSize: '12px', color: '#e2e8f0', lineHeight: '1.5' }}>
                  {entity.bio || arch?.tagline || 'An oathbound champion of the Infinite World, stepping forward into perilous depths.'}
                </div>
              </div>

              {subclass && (
                <div style={{ background: 'rgba(212, 175, 55, 0.08)', border: '1px solid rgba(212, 175, 55, 0.25)', borderRadius: '6px', padding: '14px' }}>
                  <div style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Specialization Lore: {subclass.name}
                  </div>
                  <div style={{ fontSize: '12px', color: '#cbd5e1', fontStyle: 'italic', lineHeight: '1.45' }}>
                    "{subclass.tagline}"
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 24px',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'rgba(10, 12, 18, 0.95)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={handleSaveToVault}
              className="fantasy-button gold-glow"
              style={{
                padding: '6px 14px',
                fontSize: '11.5px',
                fontWeight: 'bold',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                borderColor: '#d4af37',
              }}
              title="Archive this hero with their current level, feats, and stats into your Hero Vault to embark on other adventures!"
            >
              <span>⭐</span>
              <span>Save Hero to Vault</span>
            </button>
            {savedToVaultMsg && (
              <span style={{ fontSize: '11px', color: '#34d399', fontWeight: 'bold' }}>
                {savedToVaultMsg}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            {!entity.isPlayer && entity.id !== gameState?.leaderId && onKickCompanion && (
              confirmKick ? (
                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playClick()
                      onKickCompanion(entity.id)
                      onClose()
                    }}
                    className="fantasy-button"
                    style={{
                      padding: '6px 12px',
                      fontSize: '11.5px',
                      background: '#ef4444',
                      borderColor: '#ef4444',
                      color: '#fff',
                      fontWeight: 'bold',
                    }}
                  >
                    Confirm Kick
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmKick(false)}
                    className="fantasy-button"
                    style={{ padding: '6px 10px', fontSize: '11.5px', color: '#94a3b8' }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmKick(true)}
                  className="fantasy-button"
                  style={{
                    padding: '6px 12px',
                    fontSize: '11.5px',
                    color: '#f87171',
                    borderColor: 'rgba(239, 68, 68, 0.4)',
                  }}
                  title="Kick companion from party and company"
                >
                  🚫 Kick Companion
                </button>
              )
            )}

            {isLevelUpReady && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playClick()
                  onClose()
                  onOpenLevelUp?.(entity)
                }}
                className="fantasy-button gold-glow"
                style={{
                  padding: '6px 14px',
                  fontSize: '11.5px',
                  fontWeight: 'bold',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.4) 0%, rgba(245, 158, 11, 0.6) 100%)',
                  borderColor: '#fbbf24',
                  color: '#fff',
                }}
              >
                <span>⭐</span>
                <span>Level Up to Level {entity.level + 1}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="fantasy-button"
              style={{ padding: '6px 16px', fontSize: '11.5px' }}
            >
              Close Sheet
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

