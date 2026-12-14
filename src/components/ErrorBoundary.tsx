import React, { Component, ErrorInfo, ReactNode } from 'react'

interface Props {
  children: ReactNode
  onReset?: () => void
}

interface State {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
  copied: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    copied: false,
  }

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[Infinity World Uncaught React Error]:', error, errorInfo)
    this.setState({ error, errorInfo })
  }

  private handleReload = () => {
    this.setState({ hasError: false, error: null, errorInfo: null })
  }

  private handleReturnToMenu = () => {
    try {
      // Clear potentially corrupted transient view states
      sessionStorage.clear()
    } catch {}
    window.location.href = window.location.origin
  }

  private handleResetCorruptedSave = () => {
    try {
      localStorage.removeItem('infinity_world_autosave_v1')
      localStorage.removeItem('infinity_world_saves_v1')
    } catch {}
    window.location.href = window.location.origin
  }

  private handleCopyDiagnostic = () => {
    const text = `[Infinity World Error Diagnostic]\nError: ${this.state.error?.name}: ${this.state.error?.message}\n\nStack:\n${this.state.error?.stack || 'No stack'}\n\nComponent Stack:\n${this.state.errorInfo?.componentStack || 'No component stack'}`
    navigator.clipboard?.writeText(text).then(() => {
      this.setState({ copied: true })
      setTimeout(() => this.setState({ copied: false }), 2500)
    }).catch(() => {})
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            background: 'radial-gradient(circle at center, #151824 0%, #08090d 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '24px',
            boxSizing: 'border-box',
            fontFamily: 'var(--font-body, "Inter", sans-serif)',
            color: '#e2e8f0',
          }}
        >
          <div
            style={{
              maxWidth: '680px',
              width: '100%',
              background: 'linear-gradient(180deg, rgba(26, 31, 46, 0.96) 0%, rgba(13, 16, 24, 0.98) 100%)',
              border: '2px solid #d4af37',
              borderRadius: '12px',
              boxShadow: '0 0 40px rgba(0, 0, 0, 0.9), 0 0 24px rgba(212, 175, 55, 0.3)',
              padding: '32px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
            }}
          >
            {/* Header with glowing rune */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div
                style={{
                  fontSize: '36px',
                  filter: 'drop-shadow(0 0 12px rgba(239, 68, 68, 0.7))',
                }}
              >
                ⚠️
              </div>
              <div>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-title, "Cinzel", serif)',
                    fontSize: '22px',
                    color: '#fbbf24',
                    letterSpacing: '1px',
                  }}
                >
                  An Arcane Disturbance Occurred
                </h2>
                <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '4px' }}>
                  The 3D tabletop engine encountered an unexpected render anomaly.
                </div>
              </div>
            </div>

            {/* Error Message Details Card */}
            <div
              style={{
                background: 'rgba(10, 12, 18, 0.85)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                borderRadius: '8px',
                padding: '14px 16px',
                maxHeight: '220px',
                overflowY: 'auto',
                fontFamily: 'monospace',
                fontSize: '12px',
                color: '#fca5a5',
                lineHeight: 1.5,
              }}
            >
              <div style={{ fontWeight: 'bold', color: '#ef4444', marginBottom: '6px' }}>
                {this.state.error?.name || 'Error'}: {this.state.error?.message || 'Unknown runtime error'}
              </div>
              {this.state.error?.stack && (
                <pre
                  style={{
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                    fontSize: '11px',
                    color: '#94a3b8',
                  }}
                >
                  {this.state.error.stack.slice(0, 800)}
                </pre>
              )}
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '8px' }}>
              <button
                onClick={this.handleReload}
                style={{
                  padding: '10px 18px',
                  fontSize: '13px',
                  fontWeight: 'bold',
                  color: '#000',
                  background: 'linear-gradient(180deg, #f1c40f 0%, #d4af37 100%)',
                  border: '1px solid #f1c40f',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 0 12px rgba(241, 196, 15, 0.4)',
                }}
              >
                <span>🔄</span>
                <span>Retry Rendering</span>
              </button>

              <button
                onClick={this.handleReturnToMenu}
                style={{
                  padding: '10px 18px',
                  fontSize: '13px',
                  fontWeight: 'bold',
                  color: '#fff',
                  background: 'linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%)',
                  border: '1px solid #3b82f6',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>🏰</span>
                <span>Return to Main Menu</span>
              </button>

              <button
                onClick={this.handleCopyDiagnostic}
                style={{
                  padding: '10px 14px',
                  fontSize: '12px',
                  color: '#cbd5e1',
                  background: 'rgba(30, 41, 59, 0.8)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>📋</span>
                <span>{this.state.copied ? 'Copied to Clipboard!' : 'Copy Diagnostic'}</span>
              </button>

              <button
                onClick={this.handleResetCorruptedSave}
                style={{
                  padding: '10px 14px',
                  fontSize: '12px',
                  color: '#f87171',
                  background: 'rgba(127, 29, 29, 0.25)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  marginLeft: 'auto',
                }}
                title="Clears saved campaign data from browser if corruption occurred"
              >
                <span>🧹</span>
                <span>Reset Local State</span>
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

