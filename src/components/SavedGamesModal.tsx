import React, { useState, useEffect } from 'react'
import type { GameState } from '../../shared/types'
import {
  getSavedAdventures,
  getAutoSave,
  saveAdventure,
  saveHeroFromGameState,
  deleteAdventure,
  subscribeSaves,
  exportAdventureAsFile,
  importAdventureFromFile,
  type SavedAdventure,
} from '../utils/saveManager'
import { soundFX } from '../audio/SoundFX'
import { ARCHETYPES, RACES } from '../../shared/rules'

interface SavedGamesModalProps {
  currentGameState?: GameState | null
  onLoadGame: (gameState: GameState) => void
  onClose: () => void
}

export const SavedGamesModal: React.FC<SavedGamesModalProps> = ({
  currentGameState,
  onLoadGame,
  onClose,
}) => {
  const [manualSaves, setManualSaves] = useState<SavedAdventure[]>(getSavedAdventures)
  const [autoSave, setAutoSave] = useState<SavedAdventure | null>(getAutoSave)
  const [customTitle, setCustomTitle] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null)
  const [heroSaveSuccessMsg, setHeroSaveSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    const unsub = subscribeSaves(() => {
      setManualSaves(getSavedAdventures())
      setAutoSave(getAutoSave())
    })
    return () => unsub()
  }, [])

  const handleManualSave = () => {
    if (!currentGameState) return
    soundFX.playClick()
    setIsSaving(true)
    try {
      saveAdventure(currentGameState, customTitle.trim() || undefined)
      setCustomTitle('')
      setSaveSuccessMsg('💾 Adventure saved successfully!')
      setTimeout(() => setSaveSuccessMsg(null), 3000)
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveActiveHero = () => {
    if (!currentGameState) return
    soundFX.playClick()
    try {
      const leader = currentGameState.entities[currentGameState.leaderId] || Object.values(currentGameState.entities)[0]
      const saved = saveHeroFromGameState(currentGameState)
      setHeroSaveSuccessMsg(`⭐ "${saved.name}" (Lvl ${saved.level || 1} ${saved.archetype}) saved to Hero Vault!`)
      setTimeout(() => setHeroSaveSuccessMsg(null), 3500)
    } catch (e: any) {
      console.warn('Hero vault save failed:', e)
    }
  }

  const handleDelete = (id: string, title: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (window.confirm(`Are you sure you want to delete "${title}"?`)) {
      soundFX.playClick()
      deleteAdventure(id)
    }
  }

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    soundFX.playClick()
    try {
      const imported = await importAdventureFromFile(file)
      setSaveSuccessMsg(`✅ Imported "${imported.title}" from file!`)
      setTimeout(() => setSaveSuccessMsg(null), 3500)
    } catch (err: any) {
      alert(`Import error: ${err.message || 'Failed to read save file'}`)
    }
    e.target.value = ''
  }

  const handleSelectSave = (save: SavedAdventure) => {
    soundFX.playClick()
    onLoadGame(save.gameState)
    onClose()
  }

  const formatTimestamp = (ts: number) => {
    const diffMs = Date.now() - ts
    const mins = Math.floor(diffMs / 60000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  const getThemeIcon = (theme: string) => {
    switch (theme) {
      case 'crypt': return '💀'
      case 'forest': return '🌲'
      case 'temple': return '🏛️'
      case 'tavern': return '🍺'
      case 'cavern': return '⛰️'
      case 'village': return '🏡'
      case 'swamp': return '🌑'
      case 'ruins': return '🌀'
      default: return '⚔️'
    }
  }

  const allSaves = [
    ...(autoSave ? [autoSave] : []),
    ...manualSaves,
  ]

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
        zIndex: 160,
        padding: '20px',
      }}
    >
      <div
        className="fantasy-panel filigree"
        style={{
          width: 'min(680px, 95vw)',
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
              <span>💾</span>
              <span>Saved Adventures</span>
            </h2>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Saved locally in your browser storage. Resume your journey anytime or backup to a JSON file.
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <label
              className="fantasy-button"
              style={{
                padding: '5px 12px',
                fontSize: '11px',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                color: '#38bdf8',
                borderColor: 'rgba(56, 189, 248, 0.5)',
              }}
              title="Import an adventure from a .json file saved on your PC"
            >
              <span>📂</span>
              <span>Import File</span>
              <input
                type="file"
                accept=".json"
                style={{ display: 'none' }}
                onChange={handleFileInput}
              />
            </label>

            <button
              onClick={onClose}
              style={{ background: 'none', border: 'none', color: '#fff', fontSize: '20px', cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* In-Game Save Current Adventure Bar */}
        {currentGameState && (
          <div
            style={{
              marginTop: '14px',
              padding: '12px 14px',
              background: 'rgba(212, 175, 55, 0.1)',
              border: '1px solid var(--border-gold)',
              borderRadius: '6px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div>
              <div style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-gold)', marginBottom: '6px' }}>
                1. Save Campaign World State (Dungeon, Retained Realms & Progress)
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Custom save slot title (optional)..."
                  style={{
                    flex: 1,
                    background: 'rgba(0, 0, 0, 0.5)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#fff',
                    borderRadius: '4px',
                    padding: '6px 10px',
                    fontSize: '12px',
                  }}
                />
                <button
                  type="button"
                  onClick={handleManualSave}
                  disabled={isSaving}
                  className="fantasy-button primary"
                  style={{ padding: '6px 16px', fontSize: '12px', whiteSpace: 'nowrap' }}
                >
                  💾 Save Game Slot
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playClick()
                    exportAdventureAsFile(currentGameState)
                  }}
                  className="fantasy-button"
                  style={{ padding: '6px 12px', fontSize: '11.5px', whiteSpace: 'nowrap', color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.4)' }}
                  title="Download full campaign state and retained areas to a JSON backup file"
                >
                  📥 Export File
                </button>
              </div>
              {saveSuccessMsg && (
                <div style={{ fontSize: '11px', color: '#86efac', fontWeight: 'bold', marginTop: '4px' }}>
                  {saveSuccessMsg}
                </div>
              )}
            </div>

            {/* Separate Hero Vault Save */}
            <div style={{ borderTop: '1px dashed rgba(212, 175, 55, 0.3)', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '11.5px', color: '#fbbf24', fontWeight: 'bold' }}>
                  2. Hero Vault: Save Hero Independently
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                  Archive your hero's level, feats, and subclass to take them into other campaigns.
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {heroSaveSuccessMsg && (
                  <span style={{ fontSize: '10.5px', color: '#34d399', fontWeight: 'bold' }}>
                    {heroSaveSuccessMsg}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSaveActiveHero}
                  className="fantasy-button gold-glow"
                  style={{ padding: '5px 14px', fontSize: '11.5px', fontWeight: 'bold', borderColor: '#d4af37' }}
                  title="Save current hero with level and abilities to Hero Vault"
                >
                  ⭐ Save Hero to Vault
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Saves List */}
        <div style={{ flex: 1, overflowY: 'auto', marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '10px', paddingRight: '4px' }}>
          {allSaves.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '40px 20px',
                color: 'var(--text-muted)',
                background: 'rgba(0, 0, 0, 0.2)',
                borderRadius: '6px',
                border: '1px dashed rgba(255, 255, 255, 0.1)',
              }}
            >
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>📜</div>
              <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#fff' }}>No Saved Adventures Found</div>
              <div style={{ fontSize: '12px', marginTop: '4px' }}>
                Start a new adventure and your journey will automatically save as you play!
              </div>
            </div>
          ) : (
            allSaves.map((save) => {
              const cls = ARCHETYPES[save.leaderClass]
              const r = RACES[save.leaderRace]
              return (
                <div
                  key={save.id}
                  onClick={() => handleSelectSave(save)}
                  className="fantasy-panel"
                  style={{
                    padding: '12px 16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    cursor: 'pointer',
                    background: save.isAutoSave ? 'rgba(56, 189, 248, 0.08)' : 'rgba(20, 24, 38, 0.85)',
                    border: save.isAutoSave ? '1px solid #38bdf8' : '1px solid var(--border-gold)',
                    borderRadius: '6px',
                    transition: 'all 0.15s ease',
                    gap: '12px',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(212, 175, 55, 0.15)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = save.isAutoSave ? 'rgba(56, 189, 248, 0.08)' : 'rgba(20, 24, 38, 0.85)')}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ fontSize: '26px' }}>{getThemeIcon(save.theme)}</div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 'bold', color: '#fff' }}>
                          {save.title}
                        </span>
                        {save.isAutoSave && (
                          <span style={{ fontSize: '9px', background: 'rgba(56, 189, 248, 0.2)', color: '#38bdf8', padding: '1px 6px', borderRadius: '3px', fontWeight: 'bold' }}>
                            AUTOSAVE
                          </span>
                        )}
                        {save.gameState?.scenes && Object.keys(save.gameState.scenes).length > 0 && (
                          <span style={{ fontSize: '9px', background: 'rgba(212, 175, 55, 0.2)', color: '#fbbf24', border: '1px solid rgba(212, 175, 55, 0.4)', padding: '1px 6px', borderRadius: '3px', fontWeight: 'bold' }}>
                            🏰 {new Set(Object.values(save.gameState.scenes).map((s) => s.name)).size} Retained Realm{new Set(Object.values(save.gameState.scenes).map((s) => s.name)).size === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', gap: '10px' }}>
                        <span>
                          👑 <strong>{save.leaderName}</strong> (Lvl {save.leaderLevel} {r?.name || save.leaderRace} {cls?.name || save.leaderClass})
                        </span>
                        <span>•</span>
                        <span>👥 Party of {save.partyCount}</span>
                        <span>•</span>
                        <span>📍 {save.sceneName}</span>
                      </div>

                      <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px' }}>
                        Saved: {formatTimestamp(save.updatedAt)} ({new Date(save.updatedAt).toLocaleTimeString()})
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => handleSelectSave(save)}
                      className="fantasy-button primary"
                      style={{ padding: '6px 14px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
                    >
                      ▶ Resume
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        soundFX.playClick()
                        exportAdventureAsFile(save)
                      }}
                      className="fantasy-button"
                      style={{ padding: '6px 10px', fontSize: '11px', color: '#38bdf8' }}
                      title="Export this adventure to a .json file on your computer"
                    >
                      📥
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleDelete(save.id, save.title, e)}
                      className="fantasy-button"
                      style={{ padding: '6px 10px', fontSize: '11px', color: '#fca5a5' }}
                      title="Delete this save slot"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px' }}>
          <button onClick={onClose} className="fantasy-button" style={{ padding: '6px 18px', fontSize: '12px' }}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

