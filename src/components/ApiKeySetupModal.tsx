import React, { useState } from 'react'
import { soundFX } from '../audio/SoundFX'
import {
  getStoredGeminiKey,
  setStoredGeminiKey,
  setStoredProvider,
} from '../utils/apiKeys'

interface ApiKeySetupModalProps {
  onClose: () => void
  onKeySaved?: (key: string) => void
  zIndex?: number
}

export const ApiKeySetupModal: React.FC<ApiKeySetupModalProps> = ({
  onClose,
  onKeySaved,
  zIndex = 500,
}) => {
  const [keyInput, setKeyInput] = useState(() => getStoredGeminiKey())
  const [showKey, setShowKey] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const handleSaveKey = async () => {
    const trimmed = keyInput.trim()
    if (!trimmed) return
    setIsSaving(true)
    soundFX.playClick()

    try {
      setStoredGeminiKey(trimmed)
      setStoredProvider('gemini')

      // Sync with local backend server if active
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiApiKey: trimmed, defaultProvider: 'gemini' }),
      }).catch(() => {})

      soundFX.playCriticalHit()
      setSaveSuccess(true)
      onKeySaved?.(trimmed)
      setTimeout(() => {
        onClose()
      }, 1400)
    } finally {
      setIsSaving(false)
    }
  }

  return (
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
        zIndex,
        padding: '16px',
        boxSizing: 'border-box',
      }}
    >
      <div
        className="fantasy-panel filigree"
        style={{
          width: 'min(700px, 95vw)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          border: '1.5px solid var(--border-gold-bright)',
          boxShadow: '0 0 40px rgba(0,0,0,0.95), 0 0 25px rgba(245, 158, 11, 0.3)',
          background: 'linear-gradient(180deg, rgba(24, 28, 44, 0.99) 0%, rgba(13, 15, 25, 0.99) 100%)',
          borderRadius: '10px',
          overflow: 'hidden',
          animation: 'fadeIn 0.25s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px 14px',
            borderBottom: '1px solid var(--border-gold)',
            background: 'linear-gradient(90deg, rgba(212, 175, 55, 0.15) 0%, transparent 100%)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '26px', filter: 'drop-shadow(0 0 8px rgba(245, 158, 11, 0.6))' }}>
              ⚡
            </span>
            <div>
              <h2 className="gold-title" style={{ fontSize: '20px', margin: 0, letterSpacing: '1px' }}>
                Setup Free Gemini AI Game Master
              </h2>
              <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>
                Unlock full dynamic storytelling, spoken voices, and 3D world architecting in 60 seconds
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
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

        {/* Highlights Bar */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '8px',
            padding: '10px 24px',
            background: 'rgba(0, 0, 0, 0.35)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '11px', color: '#34d399', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
            <span>✅</span>
            <span style={{ fontWeight: 'bold' }}>100% Free Forever</span>
          </div>
          <div style={{ fontSize: '11px', color: '#60a5fa', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
            <span>⚡</span>
            <span style={{ fontWeight: 'bold' }}>No Credit Card Required</span>
          </div>
          <div style={{ fontSize: '11px', color: '#fbbf24', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
            <span>🔒</span>
            <span style={{ fontWeight: 'bold' }}>100% Private (Local Storage)</span>
          </div>
        </div>

        {/* Scrollable Guide Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Step 1 */}
          <div
            style={{
              background: 'rgba(0,0,0,0.25)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '8px',
              padding: '14px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span
                style={{
                  background: 'linear-gradient(135deg, #d97706, #fbbf24)',
                  color: '#000',
                  fontWeight: 'bold',
                  fontSize: '11px',
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                1
              </span>
              <span style={{ fontSize: '13.5px', fontWeight: 'bold', color: '#fff' }}>
                Get Your Free Key from Google AI Studio
              </span>
            </div>

            <p style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: '1.5', margin: '0 0 12px 30px' }}>
              Google provides free Gemini API access for personal games and projects with generous rate limits (15 requests per minute at zero cost).
            </p>

            <div style={{ marginLeft: '30px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                onClick={() => soundFX.playClick()}
                className="fantasy-button gold-glow"
                style={{
                  padding: '9px 16px',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  color: '#000',
                  background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
                  textDecoration: 'none',
                  borderRadius: '6px',
                  width: 'fit-content',
                }}
              >
                <span>🌐</span>
                <span>Open Google AI Studio (aistudio.google.com/apikey)</span>
                <span>↗</span>
              </a>

              <div style={{ fontSize: '11.5px', color: '#94a3b8', lineHeight: '1.6', marginTop: '4px' }}>
                <strong>Quick steps inside Google AI Studio:</strong>
                <ol style={{ margin: '4px 0 0 16px', padding: 0 }}>
                  <li>Sign in with any standard Google account.</li>
                  <li>Click the blue <strong>"Create API key"</strong> button.</li>
                  <li>Copy the generated key (it starts with <code style={{ color: '#fbbf24', background: 'rgba(255,255,255,0.08)', padding: '1px 4px', borderRadius: '3px' }}>AIzaSy...</code>).</li>
                </ol>
              </div>
            </div>
          </div>

          {/* Step 2: Input Field & Save */}
          <div
            style={{
              background: 'rgba(212, 175, 55, 0.06)',
              border: '1px solid rgba(212, 175, 55, 0.3)',
              borderRadius: '8px',
              padding: '14px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span
                style={{
                  background: 'linear-gradient(135deg, #d97706, #fbbf24)',
                  color: '#000',
                  fontWeight: 'bold',
                  fontSize: '11px',
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                2
              </span>
              <span style={{ fontSize: '13.5px', fontWeight: 'bold', color: '#fbbf24' }}>
                Paste & Activate Your Key Here
              </span>
            </div>

            <div style={{ marginLeft: '30px' }}>
              <p style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: '1.5', margin: '0 0 10px 0' }}>
                Paste your key below. It will be stored exclusively in your browser’s private <code style={{ color: '#60a5fa' }}>localStorage</code> and used directly for your game session.
              </p>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 280px' }}>
                  <input
                    type={showKey ? 'text' : 'password'}
                    placeholder="Paste Gemini API key (AIzaSy...)"
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.6)',
                      border: '1px solid var(--border-gold)',
                      borderRadius: '6px',
                      padding: '10px 40px 10px 12px',
                      color: '#fff',
                      fontSize: '12.5px',
                      fontFamily: 'monospace',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      fontSize: '14px',
                      padding: 0,
                    }}
                    title={showKey ? 'Hide key' : 'Show key'}
                  >
                    {showKey ? '🙈' : '👁️'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSaveKey}
                  disabled={!keyInput.trim() || isSaving}
                  className="fantasy-button gold-glow"
                  style={{
                    padding: '10px 18px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    color: '#fff',
                    background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.7) 0%, rgba(245, 158, 11, 0.9) 100%)',
                    borderColor: '#fbbf24',
                    cursor: keyInput.trim() && !isSaving ? 'pointer' : 'not-allowed',
                    opacity: keyInput.trim() ? 1 : 0.6,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flexShrink: 0,
                  }}
                >
                  {isSaving ? (
                    <span>Saving...</span>
                  ) : saveSuccess ? (
                    <span>✅ Key Activated!</span>
                  ) : (
                    <>
                      <span>✨</span>
                      <span>Activate AI GM</span>
                    </>
                  )}
                </button>
              </div>

              {saveSuccess && (
                <div style={{ marginTop: '8px', fontSize: '11.5px', color: '#34d399', fontWeight: 'bold' }}>
                  🎉 Gemini API key successfully activated! Enjoy your adventure.
                </div>
              )}
            </div>
          </div>

          {/* Step 3: What You Unlock */}
          <div
            style={{
              background: 'rgba(0,0,0,0.25)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '8px',
              padding: '14px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <span
                style={{
                  background: 'linear-gradient(135deg, #d97706, #fbbf24)',
                  color: '#000',
                  fontWeight: 'bold',
                  fontSize: '11px',
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                3
              </span>
              <span style={{ fontSize: '13.5px', fontWeight: 'bold', color: '#fff' }}>
                How to Play with the AI Game Master
              </span>
            </div>

            <div style={{ marginLeft: '30px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
              <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fbbf24', marginBottom: '4px' }}>
                  🎭 Dynamic Roleplay
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4' }}>
                  Type anything into the chat bar—talk to NPCs, interrogate suspects, or attempt daring tactical maneuvers.
                </div>
              </div>

              <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#60a5fa', marginBottom: '4px' }}>
                  🎲 d20 Skill Checks
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4' }}>
                  The DM prompts skill checks (Arcana, Athletics, Persuasion) with live 3D d20 rolls and consequences.
                </div>
              </div>

              <div style={{ background: 'rgba(0,0,0,0.3)', padding: '10px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#34d399', marginBottom: '4px' }}>
                  🗺️ Procedural 3D Realms
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4' }}>
                  Ask to journey anywhere—volcanoes, glaciers, sunken catacombs—and watch the 3D board generate in real-time.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 24px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            background: 'rgba(0, 0, 0, 0.4)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
            Prefer OpenAI? You can also configure a GPT-4o key anytime in Settings (⚙️).
          </div>

          <button
            type="button"
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            className="fantasy-button"
            style={{ padding: '6px 18px', fontSize: '11.5px' }}
          >
            Close Guide
          </button>
        </div>
      </div>
    </div>
  )
}

