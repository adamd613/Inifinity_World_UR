import React, { useEffect, useState } from 'react'

export interface XpNotificationItem {
  id: string
  amount: number
  reason?: string
}

interface XpNotificationBannerProps {
  notifications: XpNotificationItem[]
  onDismiss: (id: string) => void
}

export const XpNotificationBanner: React.FC<XpNotificationBannerProps> = ({
  notifications,
  onDismiss,
}) => {
  if (notifications.length === 0) return null

  return (
    <div
      style={{
        position: 'fixed',
        top: '68px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 120,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        pointerEvents: 'none',
      }}
    >
      {notifications.map((item) => (
        <XpBannerItem key={item.id} item={item} onDismiss={onDismiss} />
      ))}
    </div>
  )
}

const XpBannerItem: React.FC<{ item: XpNotificationItem; onDismiss: (id: string) => void }> = ({
  item,
  onDismiss,
}) => {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    // Fade in
    const inTimer = setTimeout(() => setVisible(true), 10)
    // Fade out and dismiss
    const outTimer = setTimeout(() => {
      setVisible(false)
      setTimeout(() => onDismiss(item.id), 400)
    }, 3200)

    return () => {
      clearTimeout(inTimer)
      clearTimeout(outTimer)
    }
  }, [item.id, onDismiss])

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '8px 24px',
        background: 'linear-gradient(135deg, rgba(20, 24, 38, 0.96) 0%, rgba(35, 25, 15, 0.94) 100%)',
        border: '1.5px solid #d4af37',
        borderRadius: '24px',
        boxShadow: '0 0 24px rgba(212, 175, 55, 0.5), inset 0 0 12px rgba(212, 175, 55, 0.2), 0 8px 32px rgba(0,0,0,0.8)',
        backdropFilter: 'blur(10px)',
        transform: visible ? 'translateY(0) scale(1)' : 'translateY(-20px) scale(0.9)',
        opacity: visible ? 1 : 0,
        transition: 'all 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
      }}
    >
      {/* Golden Sparkle Crest */}
      <div
        style={{
          width: '28px',
          height: '28px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, #f59e0b 0%, #b45309 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 0 12px #f59e0b',
          fontSize: '14px',
        }}
      >
        ✨
      </div>

      {/* Main XP Text */}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
          <span
            style={{
              fontFamily: "'Cinzel', 'Inter', serif",
              fontWeight: '900',
              fontSize: '18px',
              color: '#fbbf24',
              textShadow: '0 0 10px rgba(251, 191, 36, 0.8)',
              letterSpacing: '1px',
            }}
          >
            +{item.amount} XP
          </span>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 'bold',
              color: '#fef08a',
              textTransform: 'uppercase',
              letterSpacing: '1px',
            }}
          >
            PARTY GAIN
          </span>
        </div>

        {item.reason && (
          <div
            style={{
              fontSize: '10.5px',
              color: '#e2e8f0',
              fontStyle: 'italic',
              textShadow: '0 1px 2px rgba(0,0,0,0.8)',
            }}
          >
            {item.reason}
          </div>
        )}
      </div>
    </div>
  )
}

