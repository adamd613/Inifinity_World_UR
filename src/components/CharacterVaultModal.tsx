import React, { useState, useEffect } from 'react'
import {
  getSavedCharacters,
  deleteCharacter,
  subscribeSaves,
  getAdventuresForCharacter,
  saveCharacter,
  type SavedCharacter,
  type CharacterAdventureSummary,
} from '../utils/saveManager'
import { soundFX } from '../audio/SoundFX'
import { ARCHETYPES, RACES, TRAITS, canEntityLevelUp } from '../../shared/rules'
import type { Entity, GameState } from '../../shared/types'
import { applyLevelUp, createStarterGameState } from '../../shared/state'
import { CharacterFacePortrait } from './CharacterFacePortrait'
import { CharacterSheetModal } from './CharacterSheetModal'
import { LevelUpModal } from './LevelUpModal'

interface CharacterVaultModalProps {
  onClose: () => void
  onSelectCharacter?: (char: SavedCharacter) => void
  onLoadSavedGame?: (gameState: GameState) => void
  mode?: 'vault' | 'creator'
}

function savedCharacterToEntity(char: SavedCharacter): Entity {
  const arch = ARCHETYPES[char.archetype]
  return {
    id: char.id,
    name: char.name,
    pronouns: char.pronouns || 'they/them',
    faction: 'party',
    isPlayer: true,
    archetype: char.archetype,
    race: char.race,
    raceName: char.raceName || (RACES[char.race]?.name ?? 'Human'),
    origin: char.origin,
    level: char.level || 1,
    xp: char.xp || 0,
    hp: char.hp || char.maxHp || arch?.baseHp || 10,
    maxHp: char.maxHp || arch?.baseHp || 10,
    defense: char.defense || arch?.defense || 14,
    speed: char.speed || arch?.speed || 6,
    attributes: char.attributes,
    appearance: char.appearance,
    bio: char.bio || '',
    color: char.color || '#fbbf24',
    subclass: char.subclass,
    subclassName: char.subclassName,
    feats: char.feats || [],
    traits: char.traits || [],
    abilities: char.abilities || arch?.abilities || [],
    passives: char.passives || [],
    conditions: [],
    x: 0,
    z: 0,
  }
}

export const CharacterVaultModal: React.FC<CharacterVaultModalProps> = ({
  onClose,
  onSelectCharacter,
  onLoadSavedGame,
  mode = 'vault',
}) => {
  const [characters, setCharacters] = useState<SavedCharacter[]>(getSavedCharacters)
  const [inspectingStatsChar, setInspectingStatsChar] = useState<SavedCharacter | null>(null)
  const [adventuresModalChar, setAdventuresModalChar] = useState<SavedCharacter | null>(null)
  const [levelingUpEntity, setLevelingUpEntity] = useState<Entity | null>(null)
  const [vaultToast, setVaultToast] = useState<string | null>(null)

  useEffect(() => {
    const unsub = subscribeSaves(() => {
      setCharacters(getSavedCharacters())
    })
    return () => unsub()
  }, [])

  const handleDelete = (id: string, name: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (window.confirm(`Are you sure you want to remove "${name}" from your Character Vault?`)) {
      soundFX.playClick()
      deleteCharacter(id)
      if (adventuresModalChar?.id === id) setAdventuresModalChar(null)
      if (inspectingStatsChar?.id === id) setInspectingStatsChar(null)
    }
  }

  const activeCharAdventures: CharacterAdventureSummary[] = adventuresModalChar
    ? getAdventuresForCharacter(adventuresModalChar)
    : []

  return (
    <>
      <div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          background: 'rgba(0, 0, 0, 0.82)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 160,
          padding: '20px',
        }}
      >
        <div
          className="fantasy-panel filigree"
          style={{
            width: 'min(820px, 95vw)',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            padding: '24px',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderBottom: '1px solid var(--border-gold)',
              paddingBottom: '12px',
            }}
          >
            <div>
              <h2 className="gold-title" style={{ fontSize: '22px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>👥</span>
                <span>Hero Vault ({characters.length} Saved Hero{characters.length === 1 ? '' : 'es'})</span>
              </h2>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Inspect your roster of persistent heroes, review their attribute stats, and see which campaigns they are included in or have completed.
              </div>
            </div>
            <button
              onClick={onClose}
              style={{ background: 'none', border: 'none', color: '#fff', fontSize: '20px', cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>

          {/* Characters Grid */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              marginTop: '16px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))',
              gap: '14px',
              paddingRight: '4px',
            }}
          >
            {characters.length === 0 ? (
              <div
                style={{
                  gridColumn: '1 / -1',
                  textAlign: 'center',
                  padding: '50px 20px',
                  color: 'var(--text-muted)',
                  background: 'rgba(0, 0, 0, 0.2)',
                  borderRadius: '6px',
                  border: '1px dashed rgba(255, 255, 255, 0.1)',
                }}
              >
                <div style={{ fontSize: '36px', marginBottom: '8px' }}>⚔️</div>
                <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#fff' }}>No Saved Heroes in Vault</div>
                <div style={{ fontSize: '12px', marginTop: '4px', maxWidth: '420px', marginInline: 'auto' }}>
                  Create heroes in the Character Creator or save your active heroes to the Vault during adventures to reuse them across multiple campaigns!
                </div>
              </div>
            ) : (
              characters.map((char) => {
                const cls = ARCHETYPES[char.archetype]
                const r = RACES[char.race]
                const charAdvs = getAdventuresForCharacter(char)
                const completedCount = charAdvs.filter((a) => a.isCleared).length

                return (
                  <div
                    key={char.id}
                    className="fantasy-panel"
                    style={{
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      background: 'rgba(20, 24, 38, 0.92)',
                      border: '1px solid var(--border-gold)',
                      borderRadius: '6px',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      {/* Character Face Portrait */}
                      <CharacterFacePortrait
                        entity={{
                          id: char.id,
                          name: char.name,
                          archetype: char.archetype,
                          race: char.race,
                          appearance: char.appearance,
                          color: char.color,
                          faction: 'party',
                        }}
                        size={50}
                        style={{
                          border: '2px solid var(--border-gold)',
                          boxShadow: '0 0 10px rgba(212, 175, 55, 0.35)',
                        }}
                      />

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <h4 style={{ margin: 0, fontSize: '14.5px', color: '#fff', fontWeight: 'bold', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {char.name}
                          </h4>
                          <span
                            style={{
                              fontSize: '10.5px',
                              color: '#fbbf24',
                              background: 'rgba(212, 175, 55, 0.15)',
                              padding: '1px 7px',
                              borderRadius: '4px',
                              fontWeight: 'bold',
                            }}
                          >
                            Level {char.level || 1}
                          </span>
                        </div>

                        <div style={{ fontSize: '11px', color: '#fbbf24', marginTop: '2px', fontWeight: 'bold' }}>
                          {r?.name || char.race} • {cls?.name || char.archetype}
                          {char.subclassName && (
                            <span style={{ color: '#38bdf8', marginLeft: '5px' }}>
                              ({char.subclassName})
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: '8px', fontSize: '10px', color: 'var(--text-muted)', marginTop: '3px' }}>
                          <span>Origin: {char.origin.replace(/_/g, ' ')}</span>
                          {char.maxHp && <span>• ❤️ {char.maxHp} HP</span>}
                          {char.defense && <span>• 🛡️ {char.defense} DEF</span>}
                          {char.speed && <span>• 👟 {char.speed * 5}ft</span>}
                        </div>
                      </div>
                    </div>

                    {/* Traits & Feats Badges */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {char.traits && char.traits.map((tId) => (
                        <span
                          key={tId}
                          style={{
                            fontSize: '9px',
                            background: 'rgba(212, 175, 55, 0.15)',
                            color: '#fbbf24',
                            padding: '1px 5px',
                            borderRadius: '3px',
                          }}
                        >
                          {TRAITS[tId]?.name || tId}
                        </span>
                      ))}
                      {char.feats && char.feats.map((fId) => (
                        <span
                          key={fId}
                          style={{
                            fontSize: '9px',
                            background: 'rgba(56, 189, 248, 0.15)',
                            color: '#38bdf8',
                            padding: '1px 5px',
                            borderRadius: '3px',
                            border: '1px solid rgba(56, 189, 248, 0.3)',
                          }}
                        >
                          ⭐ {fId}
                        </span>
                      ))}
                    </div>

                    {/* Adventure Participation Status */}
                    <div
                      style={{
                        fontSize: '10.5px',
                        color: charAdvs.length > 0 ? '#cbd5e1' : '#94a3b8',
                        background: 'rgba(0, 0, 0, 0.25)',
                        padding: '4px 8px',
                        borderRadius: '4px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span>
                        🗺️ Included in <strong>{charAdvs.length}</strong> saved adventure{charAdvs.length === 1 ? '' : 's'}
                      </span>
                      {completedCount > 0 && (
                        <span style={{ color: '#86efac', fontWeight: 'bold', fontSize: '10px' }}>
                          🏆 {completedCount} Cleared
                        </span>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: '4px',
                        borderTop: '1px solid rgba(255,255,255,0.06)',
                        paddingTop: '8px',
                        gap: '6px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => handleDelete(char.id, char.name, e)}
                        className="fantasy-button"
                        style={{ padding: '5px 9px', fontSize: '11px', color: '#fca5a5' }}
                        title="Delete hero from vault"
                      >
                        🗑️
                      </button>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        {canEntityLevelUp(savedCharacterToEntity(char)) && (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playClick()
                              setLevelingUpEntity(savedCharacterToEntity(char))
                            }}
                            className="fantasy-button gold-glow"
                            style={{
                              padding: '5px 12px',
                              fontSize: '11px',
                              fontWeight: 'bold',
                              color: '#fff',
                              background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.45) 0%, rgba(245, 158, 11, 0.65) 100%)',
                              borderColor: '#fbbf24',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                            title="Level up this hero now!"
                          >
                            <span>⭐</span>
                            <span>Level Up!</span>
                          </button>
                        )}

                        {/* Option 1: Look at stats */}
                        <button
                          type="button"
                          onClick={() => {
                            soundFX.playClick()
                            setInspectingStatsChar(char)
                          }}
                          className="fantasy-button"
                          style={{
                            padding: '5px 12px',
                            fontSize: '11px',
                            fontWeight: 'bold',
                            color: '#fbbf24',
                            borderColor: 'rgba(212, 175, 55, 0.5)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                          title="Open full character sheet with attributes, modifiers, spells, and backstory"
                        >
                          <span>📊</span>
                          <span>View Stats</span>
                        </button>

                        {/* Option 2: See adventures this character is included in or completed */}
                        <button
                          type="button"
                          onClick={() => {
                            soundFX.playClick()
                            setAdventuresModalChar(char)
                          }}
                          className="fantasy-button"
                          style={{
                            padding: '5px 12px',
                            fontSize: '11px',
                            fontWeight: 'bold',
                            color: charAdvs.length > 0 ? '#38bdf8' : '#94a3b8',
                            borderColor: charAdvs.length > 0 ? 'rgba(56, 189, 248, 0.5)' : 'rgba(255,255,255,0.15)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                          title="See what adventures and campaigns this character is included in or completed"
                        >
                          <span>🗺️</span>
                          <span>Adventures ({charAdvs.length})</span>
                        </button>

                        {/* Optional creator mode import */}
                        {mode === 'creator' && onSelectCharacter && (
                          <button
                            type="button"
                            onClick={() => {
                              soundFX.playClick()
                              onSelectCharacter(char)
                              onClose()
                            }}
                            className="fantasy-button primary"
                            style={{ padding: '5px 12px', fontSize: '11px', fontWeight: 'bold' }}
                            title="Load this hero into Character Creator Studio"
                          >
                            📥 Load Template
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Footer */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              💡 Tip: To start an adventure with any vault hero, open <strong>Forge Adventure</strong> on the main menu and select them under <em>Hero for this Adventure</em>.
            </div>
            <button onClick={onClose} className="fantasy-button" style={{ padding: '6px 18px', fontSize: '12px' }}>
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Full BG3 Character Sheet Modal for inspecting hero stats */}
      {inspectingStatsChar && (
        <CharacterSheetModal
          entity={savedCharacterToEntity(inspectingStatsChar)}
          onOpenLevelUp={(entity) => {
            setInspectingStatsChar(null)
            setLevelingUpEntity(entity)
          }}
          onClose={() => setInspectingStatsChar(null)}
        />
      )}

      {/* Level Up Modal for Vault Heroes */}
      {levelingUpEntity && (
        <LevelUpModal
          entity={levelingUpEntity}
          onConfirm={(entityId, choices) => {
            const tempState: GameState = {
              ...createStarterGameState(),
              entities: { [entityId]: levelingUpEntity },
              partyIds: [entityId],
              leaderId: entityId,
            }
            applyLevelUp(tempState, entityId, choices)
            const leveled = tempState.entities[entityId]
            if (leveled) {
              const updated = saveCharacter(leveled)
              setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
              soundFX.playLevelUp()
              setVaultToast(`⭐ ${leveled.name} leveled up to Level ${leveled.level}!`)
              setTimeout(() => setVaultToast(null), 3500)
            }
            setLevelingUpEntity(null)
          }}
          onClose={() => setLevelingUpEntity(null)}
        />
      )}

      {/* Vault Toast Notification */}
      {vaultToast && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'linear-gradient(135deg, rgba(20, 24, 38, 0.96) 0%, rgba(35, 25, 15, 0.94) 100%)',
            border: '1.5px solid #d4af37',
            borderRadius: '24px',
            padding: '10px 24px',
            color: '#fbbf24',
            fontWeight: 'bold',
            fontSize: '13px',
            zIndex: 400,
            boxShadow: '0 0 24px rgba(212, 175, 55, 0.5), 0 8px 32px rgba(0,0,0,0.8)',
          }}
        >
          {vaultToast}
        </div>
      )}

      {/* Included & Completed Adventures Modal */}
      {adventuresModalChar && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            background: 'rgba(0, 0, 0, 0.85)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 220,
            padding: '20px',
          }}
        >
          <div
            className="fantasy-panel filigree"
            style={{
              width: 'min(680px, 95vw)',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              padding: '22px',
              background: 'rgba(12, 16, 26, 0.98)',
              border: '1.5px solid var(--border-gold)',
              borderRadius: '8px',
              boxShadow: '0 12px 40px rgba(0, 0, 0, 0.9), 0 0 20px rgba(212, 175, 55, 0.2)',
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-gold)', paddingBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <CharacterFacePortrait
                  entity={{
                    id: adventuresModalChar.id,
                    name: adventuresModalChar.name,
                    archetype: adventuresModalChar.archetype,
                    race: adventuresModalChar.race,
                    appearance: adventuresModalChar.appearance,
                    color: adventuresModalChar.color,
                    faction: 'party',
                  }}
                  size={42}
                  style={{ border: '2px solid var(--border-gold)' }}
                />
                <div>
                  <h3 className="gold-title" style={{ margin: 0, fontSize: '18px' }}>
                    {adventuresModalChar.name}&apos;s Adventures
                  </h3>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Campaigns and saved adventures featuring this hero
                  </div>
                </div>
              </div>
              <button
                onClick={() => setAdventuresModalChar(null)}
                style={{ background: 'none', border: 'none', color: '#fff', fontSize: '20px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {/* Hero Stats Mini Ribbon */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', padding: '8px 12px', background: 'rgba(212, 175, 55, 0.08)', borderRadius: '4px', margin: '12px 0 8px', fontSize: '11px', color: '#cbd5e1' }}>
              <span>Level: <strong style={{ color: '#fbbf24' }}>{adventuresModalChar.level || 1}</strong></span>
              <span>• Included Adventures: <strong style={{ color: '#38bdf8' }}>{activeCharAdventures.length}</strong></span>
              {adventuresModalChar.lastAdventureTitle && (
                <span>• Last Campaign: <strong style={{ color: '#fff' }}>{adventuresModalChar.lastAdventureTitle}</strong></span>
              )}
            </div>

            {/* Adventures List */}
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px', paddingRight: '4px' }}>
              {activeCharAdventures.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 16px', background: 'rgba(0, 0, 0, 0.25)', borderRadius: '6px', border: '1px dashed rgba(255, 255, 255, 0.12)' }}>
                  <div style={{ fontSize: '32px', marginBottom: '8px' }}>🗺️</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#fff' }}>No Active Adventure Saves Found</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px', maxWidth: '420px', marginInline: 'auto' }}>
                    {adventuresModalChar.name} is archived in your vault. When creating an adventure in <strong>Forge Adventure</strong> from the main menu, select {adventuresModalChar.name} under <em>Hero for this Adventure</em> to embark!
                  </div>
                </div>
              ) : (
                activeCharAdventures.map((adv) => (
                  <div
                    key={adv.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '12px 14px',
                      background: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      borderRadius: '6px',
                      gap: '12px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <h4 style={{ margin: 0, fontSize: '13.5px', color: '#fff', fontWeight: 'bold' }}>
                          {adv.title}
                        </h4>
                        <span
                          style={{
                            fontSize: '10px',
                            padding: '2px 6px',
                            borderRadius: '3px',
                            fontWeight: 'bold',
                            background: adv.isCleared ? 'rgba(34, 197, 94, 0.18)' : 'rgba(56, 189, 248, 0.18)',
                            color: adv.isCleared ? '#86efac' : '#38bdf8',
                            border: `1px solid ${adv.isCleared ? '#22c55e' : '#38bdf8'}`,
                          }}
                        >
                          {adv.isCleared ? '🏆 Completed' : '⚔️ In Progress'}
                        </span>
                        {adv.isAutoSave && (
                          <span style={{ fontSize: '9px', background: 'rgba(245, 158, 11, 0.15)', color: '#fbbf24', padding: '1px 5px', borderRadius: '3px' }}>
                            Auto-Save
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                        Setting: <strong style={{ color: '#e2e8f0' }}>{adv.sceneName}</strong> ({adv.theme}) • Round {adv.turnsCount} • Updated {new Date(adv.updatedAt).toLocaleDateString()} {new Date(adv.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>

                    {onLoadSavedGame && (
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playClick()
                          onLoadSavedGame(adv.gameState)
                          setAdventuresModalChar(null)
                          onClose()
                        }}
                        className="fantasy-button primary"
                        style={{ padding: '6px 14px', fontSize: '11px', fontWeight: 'bold', whiteSpace: 'nowrap' }}
                        title="Resume this adventure"
                      >
                        ▶️ Resume
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '14px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '10px' }}>
              <button
                onClick={() => setAdventuresModalChar(null)}
                className="fantasy-button"
                style={{ padding: '5px 16px', fontSize: '11.5px' }}
              >
                Back to Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
