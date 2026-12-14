import React, { useEffect, useState } from 'react'
import type { Entity, Appearance, ArchetypeId, HeadgearType } from '../../shared/types'
import { defaultAppearanceFor, ARCHETYPES } from '../../shared/rules'
import { portraitStudio } from '../engine/PortraitStudio'

interface CharacterFacePortraitProps {
  entity: Partial<Entity>
  size?: number
  isDead?: boolean
  className?: string
  style?: React.CSSProperties
}

/**
 * Normalizes headgear representation between numeric codes and string keys.
 */
function normalizeHeadgear(headgear: number | HeadgearType | undefined, archetype?: ArchetypeId): string {
  if (typeof headgear === 'number') {
    if (headgear === 1) return 'hood'
    if (headgear === 2) return 'helm'
    if (headgear === 3) return 'wizard_hat'
    if (headgear === 4) return 'antler_crown'
    if (headgear === 5) return 'horns'
    return 'none'
  }
  if (typeof headgear === 'string' && headgear.length > 0) {
    return headgear
  }
  // Fallbacks based on archetype if undefined
  if (archetype === 'vanguard') return 'helm'
  if (archetype === 'arcanist') return 'wizard_hat'
  if (archetype === 'shadowblade') return 'hood'
  if (archetype === 'warden') return 'antler_crown'
  if (archetype === 'warlock') return 'horns'
  if (archetype === 'ranger') return 'hood'
  return 'none'
}

const ARCHETYPE_PORTRAIT_MAP: Record<string, string> = {
  vanguard: '/assets/portraits/T_Portrait_brannoc_ironvow.png',
  shadowblade: '/assets/portraits/T_Portrait_sable_wren.png',
  arcanist: '/assets/portraits/T_Portrait_ilyra_vey.png',
  warden: '/assets/portraits/T_Portrait_oswin_thale.png',
  ranger: '/assets/portraits/T_Portrait_kaelan_bramblethorne.png',
  bard: '/assets/portraits/T_Portrait_lyra_featherquill.png',
  warlock: '/assets/portraits/T_Portrait_malakor_the_bound.png',
  monk: '/assets/portraits/T_Portrait_master_jian.png',
}

function resolveStaticPortraitUrl(entity: Partial<Entity>): string | null {
  const n = (entity.name || '').toLowerCase()
  if (n.includes('brannoc')) return '/assets/portraits/T_Portrait_brannoc_ironvow.png'
  if (n.includes('sable')) return '/assets/portraits/T_Portrait_sable_wren.png'
  if (n.includes('ilyra')) return '/assets/portraits/T_Portrait_ilyra_vey.png'
  if (n.includes('oswin')) return '/assets/portraits/T_Portrait_oswin_thale.png'
  if (n.includes('kaelan')) return '/assets/portraits/T_Portrait_kaelan_bramblethorne.png'
  if (n.includes('lyra')) return '/assets/portraits/T_Portrait_lyra_featherquill.png'
  if (n.includes('malakor')) return '/assets/portraits/T_Portrait_malakor_the_bound.png'
  if (n.includes('jian')) return '/assets/portraits/T_Portrait_master_jian.png'

  const tmpl = (entity.template || '').toLowerCase()
  if (tmpl === 'sepulcher_lich' || tmpl === 'crypt_wight' || tmpl === 'frost_wight' || tmpl === 'void_archon') {
    return '/assets/portraits/T_Portrait_sepulcher_lich.png'
  }
  if (tmpl === 'mind_flayer' || tmpl === 'ulitharid' || tmpl === 'void_star_spawn') {
    return '/assets/portraits/T_Portrait_mind_flayer.png'
  }
  if (tmpl === 'beholder' || tmpl === 'spectator') {
    return '/assets/portraits/T_Portrait_beholder.png'
  }
  if (tmpl === 'owlbear') {
    return '/assets/portraits/T_Portrait_owlbear.png'
  }
  if (tmpl === 'ancient_dragon' || tmpl === 'fire_drake' || tmpl === 'rime_drake' || tmpl === 'cloud_dragon' || tmpl === 'storm_sovereign' || tmpl === 'abyssal_dragon') {
    return '/assets/portraits/T_Portrait_ancient_dragon.png'
  }

  if ((entity.faction === 'party' || entity.isPlayer) && entity.archetype && ARCHETYPE_PORTRAIT_MAP[entity.archetype]) {
    return ARCHETYPE_PORTRAIT_MAP[entity.archetype]
  }
  return null
}

export const CharacterFacePortrait: React.FC<CharacterFacePortraitProps> = ({
  entity,
  size = 48,
  isDead = false,
  className = '',
  style = {},
}) => {
  const dead = isDead || (entity.hp !== undefined && entity.hp <= 0)
  const template = (entity.template || '').toLowerCase()
  const nameLower = (entity.name || '').toLowerCase()
  const isNpc = !template && (entity.isNpc === true || entity.faction === 'npc' || entity.faction !== 'party')
  const isMonster = entity.faction === 'enemy' && !isNpc
  const isEnemy = entity.faction === 'enemy' || entity.disposition === 'hostile'
  const archetype = entity.archetype || 'vanguard'
  const defaultApp = defaultAppearanceFor(archetype)
  const app: Appearance = {
    ...defaultApp,
    ...(entity.appearance || {}),
  }

  const raceId = entity.race || 'human'
  const rawHeadgear = normalizeHeadgear(app.headgear, archetype)
  const headgear = rawHeadgear === 'helm' && app.armorTheme === 'scifi' ? 'scifi_visor' : rawHeadgear
  const isFullFaceHelm = headgear === 'helm' || headgear === 'scifi_visor'
  const archColor = ARCHETYPES[archetype]?.color || '#f1c40f'

  // Colors
  const skinColor = app.skin || '#e0ac69'
  const hairColor = app.hair || '#2c3e50'
  const clothColor = app.cloth || (isMonster ? '#7f1d1d' : isNpc ? '#3b82f6' : '#c0392b')
  const accentColor = app.accent || '#d4af37'
  const eyeColor = app.eyeColor || (archetype === 'arcanist' ? '#a855f7' : archetype === 'shadowblade' ? '#0ea5e9' : '#3b82f6')
  const bodyFrame =
    app.bodyFrame ||
    ((entity.pronouns || '').toLowerCase().includes('she')
      ? 'feminine'
      : (entity.pronouns || '').toLowerCase().includes('they')
        ? 'androgynous'
        : /\b(lady|sister|queen|priestess|witch|maiden|madam|elara|lyanna|vivienne|clara|eleanor|carmilla|helga|evelyn|lyra)\b/i.test(
              `${entity.name || ''} ${entity.role || ''} ${entity.description || ''}`
            )
          ? 'feminine'
          : 'masculine')
  const hasBeard =
    app.facialHair !== undefined
      ? app.facialHair !== 'none'
      : raceId === 'dwarf' && bodyFrame === 'masculine'
  const hairStyle = app.hairStyle || (bodyFrame === 'feminine' ? 'wavy' : archetype === 'shadowblade' ? 'topknot' : archetype === 'monk' ? 'bald' : archetype === 'arcanist' ? 'long' : 'short')

  // Generate a deterministic SVG ID based on entity id or properties
  const safeId = (entity.id || `portrait-${archetype}-${raceId}`).replace(/[^a-zA-Z0-9_-]/g, '_')
  const staticPortraitUrl = resolveStaticPortraitUrl(entity)
  const portraitKey = portraitStudio.getCacheKey(entity, dead)
  const [bustUrl, setBustUrl] = useState<string | null>(() => staticPortraitUrl || portraitStudio.getCached(portraitKey))

  useEffect(() => {
    if (staticPortraitUrl) {
      setBustUrl(staticPortraitUrl)
      return
    }
    const cached = portraitStudio.getCached(portraitKey)
    if (cached) {
      setBustUrl(cached)
      return
    }
    let cancelled = false
    setBustUrl(null)
    void portraitStudio.requestBustPortrait(entity, dead).then((url) => {
      if (!cancelled && url) {
        setBustUrl(url)
      }
    })
    return () => {
      cancelled = true
    }
  }, [portraitKey, dead, staticPortraitUrl])

  return (
    <div
      className={`character-face-portrait ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        position: 'relative',
        background: '#0d1117',
        boxShadow: 'inset 0 0 8px rgba(0, 0, 0, 0.85)',
        filter: dead ? 'grayscale(85%) contrast(85%) brightness(65%)' : 'none',
        ...style,
      }}
      title={`${entity.name || 'Hero'} (${dead ? 'Defeated' : `${entity.hp}/${entity.maxHp} HP`})`}
    >
      {bustUrl ? (
        <>
          <img
            src={bustUrl}
            alt={entity.name || 'Character Portrait'}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '50%',
              boxShadow: 'inset 0 0 0 1.5px rgba(212,175,55,0.45), inset 0 -6px 12px rgba(0,0,0,0.65)',
              pointerEvents: 'none',
            }}
          />
          {dead && (
            <div
              style={{
                position: 'absolute',
                bottom: '4px',
                fontSize: `${Math.max(8, Math.round(size * 0.16))}px`,
                fontWeight: 'bold',
                color: '#f87171',
                letterSpacing: '0.06em',
                textShadow: '0 1px 3px rgba(0,0,0,0.95)',
                pointerEvents: 'none',
              }}
            >
              FALLEN
            </div>
          )}
        </>
      ) : (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <defs>
          <clipPath id={`clip-${safeId}`}>
            <circle cx="50" cy="50" r="49" />
          </clipPath>

          <radialGradient id={`bg-${safeId}`} cx="50%" cy="45%" r="60%">
            {dead ? (
              <>
                <stop offset="0%" stopColor="#334155" stopOpacity="0.8" />
                <stop offset="100%" stopColor="#090d16" stopOpacity="0.95" />
              </>
            ) : isEnemy ? (
              <>
                <stop offset="0%" stopColor="#7f1d1d" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#180404" stopOpacity="0.95" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor={archColor} stopOpacity="0.35" />
                <stop offset="100%" stopColor="#0b0f19" stopOpacity="0.95" />
              </>
            )}
          </radialGradient>
        </defs>

        <g clipPath={`url(#clip-${safeId})`}>
          {/* Background disc */}
          <rect width="100" height="100" fill={`url(#bg-${safeId})`} />

          {/* ======================================================== */}
          {/* 1. ENEMY RENDERING (Monsters only, not NPCs)            */}
          {/* ======================================================== */}
          {isMonster ? (
            template === 'sepulcher_lich' ? (
              // Sepulcher Lich Lord (Skull with jeweled gold crown, glowing violet eyes, necrotic shroud)
              <g>
                <path d="M 12 100 Q 50 62 88 100 Z" fill="#2d133b" />
                <path d="M 32 60 Q 50 78 68 60 L 64 45 L 36 45 Z" fill="#3b0764" />
                {/* Cowl */}
                <path d="M 22 48 Q 50 14 78 48 Q 84 82 72 85 Q 50 70 28 85 Q 16 82 22 48 Z" fill="#1e1b4b" />
                {/* Bone Skull */}
                <ellipse cx="50" cy="52" rx="18" ry="20" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1" />
                {/* Eye Sockets with Violet Soul Fire */}
                <ellipse cx="42" cy="48" rx="5" ry="6" fill="#0f172a" />
                <ellipse cx="58" cy="48" rx="5" ry="6" fill="#0f172a" />
                <circle cx="42" cy="48" r="3" fill="#a855f7" />
                <circle cx="42" cy="48" r="1.2" fill="#ffffff" />
                <circle cx="58" cy="48" r="3" fill="#a855f7" />
                <circle cx="58" cy="48" r="1.2" fill="#ffffff" />
                {/* Nasal Cavity & Teeth */}
                <polygon points="50,54 48,60 52,60" fill="#0f172a" />
                <path d="M 42 66 Q 50 68 58 66" stroke="#0f172a" strokeWidth="2" fill="none" />
                <line x1="45" y1="63" x2="45" y2="69" stroke="#0f172a" strokeWidth="1.5" />
                <line x1="50" y1="63" x2="50" y2="69" stroke="#0f172a" strokeWidth="1.5" />
                <line x1="55" y1="63" x2="55" y2="69" stroke="#0f172a" strokeWidth="1.5" />
                {/* Gold Arch-Lich Crown */}
                <polygon points="32,32 38,18 44,28 50,14 56,28 62,18 68,32" fill="#d4af37" stroke="#78350f" strokeWidth="1" />
                <circle cx="50" cy="24" r="2.5" fill="#a855f7" />
              </g>
            ) : template === 'infernal_pyrolord' ? (
              // Infernal Pyrolord (Living Magma Colossus with Horned Obsidian Crown)
              <g>
                <path d="M 10 100 L 24 62 L 76 62 L 90 100 Z" fill="#450a0a" />
                <ellipse cx="50" cy="52" rx="22" ry="24" fill="#1c1917" stroke="#dc2626" strokeWidth="2" />
                {/* Magma Fissures */}
                <path d="M 50 36 L 48 50 L 53 62 L 50 72" stroke="#ea580c" strokeWidth="2" fill="none" />
                <path d="M 38 46 L 44 54" stroke="#f97316" strokeWidth="1.5" fill="none" />
                <path d="M 62 46 L 56 54" stroke="#f97316" strokeWidth="1.5" fill="none" />
                {/* Burning Eyes */}
                <polygon points="36,46 46,49 38,53" fill="#facc15" />
                <polygon points="64,46 54,49 62,53" fill="#facc15" />
                {/* Horned Obsidian Spikes */}
                <polygon points="30,40 18,16 36,32" fill="#0c0a09" stroke="#ea580c" strokeWidth="1" />
                <polygon points="70,40 82,16 64,32" fill="#0c0a09" stroke="#ea580c" strokeWidth="1" />
                <polygon points="45,30 50,12 55,30" fill="#0c0a09" stroke="#ea580c" strokeWidth="1" />
              </g>
            ) : template === 'rime_colossus' ? (
              // Rime Colossus (Ancient Glacier Titan with Jagged Frost Horns)
              <g>
                <path d="M 10 100 L 24 64 L 76 64 L 90 100 Z" fill="#0c4a6e" />
                <ellipse cx="50" cy="52" rx="23" ry="25" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
                {/* Glacial Carapace facets */}
                <polygon points="32,32 50,22 68,32 50,44" fill="#bae6fd" opacity="0.6" />
                <polygon points="50,44 68,32 72,56 50,68" fill="#7dd3fc" opacity="0.6" />
                <polygon points="50,44 32,32 28,56 50,68" fill="#0284c7" opacity="0.5" />
                {/* Glowing Sub-zero Eyes */}
                <circle cx="40" cy="50" r="4" fill="#ffffff" />
                <circle cx="40" cy="50" r="2" fill="#0284c7" />
                <circle cx="60" cy="50" r="4" fill="#ffffff" />
                <circle cx="60" cy="50" r="2" fill="#0284c7" />
                {/* Massive Frost Horns */}
                <polygon points="28,38 12,14 36,28" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="1" />
                <polygon points="72,38 88,14 64,28" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="1" />
              </g>
            ) : template === 'void_archon' ? (
              // Void Archon Dreadnought (Cosmic Rift Entity with Floating Celestial Sigils)
              <g>
                <circle cx="50" cy="50" r="38" fill="#020617" stroke="#8b5cf6" strokeWidth="3" />
                <circle cx="50" cy="50" r="24" fill="#1e1b4b" opacity="0.8" />
                <circle cx="50" cy="50" r="12" fill="#a855f7" />
                <circle cx="50" cy="50" r="5" fill="#ffffff" />
                {/* Floating Dimensional Rings */}
                <ellipse cx="50" cy="50" rx="34" ry="14" fill="none" stroke="#c084fc" strokeWidth="1.5" transform="rotate(-25 50 50)" />
                <ellipse cx="50" cy="50" rx="34" ry="14" fill="none" stroke="#38bdf8" strokeWidth="1.5" transform="rotate(35 50 50)" />
              </g>
            ) : template === 'high_inquisitor' || template === 'sunstone_sentinel' || template === 'rune_knight' ? (
              // Knight / Sentinel / Inquisitor (Armored Helm with Radiant/Runic Visor)
              <g>
                <path d="M 12 100 L 26 66 L 74 66 L 88 100 Z" fill={template === 'high_inquisitor' ? '#b45309' : '#1e293b'} />
                <rect x="28" y="28" width="44" height="48" rx="8" fill={template === 'high_inquisitor' ? '#d4af37' : '#475569'} stroke={template === 'high_inquisitor' ? '#f59e0b' : '#94a3b8'} strokeWidth="2" />
                {/* Slit Visor */}
                <rect x="34" y="46" width="32" height="6" rx="2" fill="#0f172a" />
                <rect x="36" y="47.5" width="28" height="3" fill={template === 'high_inquisitor' ? '#fbbf24' : template === 'rune_knight' ? '#38bdf8' : '#f59e0b'} />
                {/* Crest */}
                <polygon points="50,14 44,28 56,28" fill={template === 'high_inquisitor' ? '#fbbf24' : '#64748b'} />
              </g>
            ) : template === 'swamp_hydra' ? (
              // Nine-Headed Mire Hydra (Toxic serpent draconic maw)
              <g>
                <path d="M 20 100 Q 50 72 80 100 Z" fill="#064e3b" />
                <path d="M 32 40 Q 50 20 68 40 L 72 68 Q 50 82 28 68 Z" fill="#047857" stroke="#065f46" strokeWidth="2" />
                {/* Poisonous Emerald Eyes */}
                <ellipse cx="38" cy="44" rx="4" ry="3" fill="#a7f3d0" />
                <circle cx="38" cy="44" r="1.5" fill="#064e3b" />
                <ellipse cx="62" cy="44" rx="4" ry="3" fill="#a7f3d0" />
                <circle cx="62" cy="44" r="1.5" fill="#064e3b" />
                {/* Jaws & Fangs */}
                <path d="M 36 60 Q 50 68 64 60" stroke="#064e3b" strokeWidth="2" fill="none" />
                <polygon points="42,60 44,65 46,60" fill="#ffffff" />
                <polygon points="54,60 56,65 58,60" fill="#ffffff" />
              </g>
            ) : template === 'cavern_troll' ? (
              // Cavern Troll (Heavy brow, tusked lower jaw, mossy stone skin)
              <g>
                <path d="M 10 100 Q 50 65 90 100 Z" fill="#2d3748" />
                <ellipse cx="50" cy="50" rx="24" ry="24" fill="#4a6b53" stroke="#2f4f38" strokeWidth="2" />
                <rect x="30" y="38" width="40" height="8" rx="3" fill="#3b5342" />
                <circle cx="40" cy="46" r="3" fill="#eab308" />
                <circle cx="60" cy="46" r="3" fill="#eab308" />
                {/* Tusks */}
                <polygon points="38,64 42,52 46,64" fill="#f8fafc" />
                <polygon points="54,64 58,52 62,64" fill="#f8fafc" />
              </g>
            ) : template === 'shadow_direwolf' ? (
              // Shadow Direwolf (Lupine fangs and crimson eyes)
              <g>
                <polygon points="30,36 18,12 38,26" fill="#18181b" />
                <polygon points="70,36 82,12 62,26" fill="#18181b" />
                <polygon points="26,42 50,78 74,42 50,30" fill="#27272a" />
                <ellipse cx="40" cy="45" rx="3.5" ry="2.5" fill="#ef4444" />
                <ellipse cx="60" cy="45" rx="3.5" ry="2.5" fill="#ef4444" />
                <polygon points="46,68 50,74 54,68" fill="#000" />
              </g>
            ) : template.includes('gryphon') || template.includes('griffin') || template.includes('griffon') || nameLower.includes('gryphon') || nameLower.includes('griffin') || nameLower.includes('griffon') ? (
              // Sky Gryphon (Noble Golden Eagle crest, feathered white-gold head, hooked raptor beak, fierce amber eyes)
              <g>
                {/* Golden Lion Shoulders & Feathered Wing Tips */}
                <path d="M 12 100 Q 50 64 88 100 Z" fill="#b45309" />
                <polygon points="6,88 18,46 30,74" fill="#d97706" stroke="#fef08a" strokeWidth="1" />
                <polygon points="94,88 82,46 70,74" fill="#d97706" stroke="#fef08a" strokeWidth="1" />
                {/* Swept Eagle Ear Plumes / Crest */}
                <polygon points="28,40 12,12 40,28" fill="#fef3c7" stroke="#d97706" strokeWidth="1.2" />
                <polygon points="72,40 88,12 60,28" fill="#fef3c7" stroke="#d97706" strokeWidth="1.2" />
                <polygon points="44,26 50,10 56,26" fill="#fde68a" stroke="#d97706" strokeWidth="1" />
                {/* Eagle Feathered Head */}
                <ellipse cx="50" cy="48" rx="22" ry="20" fill="#fef3c7" stroke="#d97706" strokeWidth="1.5" />
                {/* Fierce Raptor Brow & Glowing Amber Eyes */}
                <polygon points="32,38 46,42 34,44" fill="#b45309" />
                <polygon points="68,38 54,42 66,44" fill="#b45309" />
                <ellipse cx="40" cy="45" rx="4.5" ry="3.2" fill="#f59e0b" />
                <circle cx="40" cy="45" r="1.6" fill="#1c1917" />
                <circle cx="39" cy="44" r="0.7" fill="#ffffff" />
                <ellipse cx="60" cy="45" rx="4.5" ry="3.2" fill="#f59e0b" />
                <circle cx="60" cy="45" r="1.6" fill="#1c1917" />
                <circle cx="59" cy="44" r="0.7" fill="#ffffff" />
                {/* Hooked Golden Raptor Beak */}
                <path d="M 41 49 Q 50 44 59 49 L 54 68 L 50 76 L 46 68 Z" fill="#f59e0b" stroke="#92400e" strokeWidth="1.5" />
                <polygon points="46,64 54,64 50,76" fill="#d97706" />
              </g>
            ) : template.includes('seraph') || nameLower.includes('seraph') ? (
              // Solar Seraph (Radiant golden helm, halo, 6 wings)
              <g>
                <polygon points="6,78 16,32 34,62" fill="#fde047" opacity="0.85" />
                <polygon points="94,78 84,32 66,62" fill="#fde047" opacity="0.85" />
                <circle cx="50" cy="46" r="28" fill="none" stroke="#fef08a" strokeWidth="3" />
                <path d="M 16 100 Q 50 66 84 100 Z" fill="#fffbeb" stroke="#f59e0b" strokeWidth="1.5" />
                <ellipse cx="50" cy="48" rx="18" ry="21" fill="#f59e0b" stroke="#fef08a" strokeWidth="1.5" />
                <ellipse cx="42" cy="46" rx="4" ry="2.5" fill="#ffffff" />
                <ellipse cx="58" cy="46" rx="4" ry="2.5" fill="#ffffff" />
              </g>
            ) : template.includes('dragon') || template.includes('drake') || template.includes('storm_sovereign') || nameLower.includes('dragon') || nameLower.includes('drake') || nameLower.includes('wyrm') ? (
              // Dragon / Drake (Horned reptilian head, glowing slit eyes, draconic snout)
              <g>
                <polygon points="28,36 10,10 38,28" fill="#1f2937" stroke="#94a3b8" strokeWidth="1" />
                <polygon points="72,36 90,10 62,28" fill="#1f2937" stroke="#94a3b8" strokeWidth="1" />
                <path d="M 16 100 Q 50 68 84 100 Z" fill={template.includes('cloud') || template.includes('storm') ? '#0284c7' : '#991b1b'} />
                <polygon points="28,34 72,34 64,74 36,74" fill={template.includes('cloud') || template.includes('storm') ? '#38bdf8' : '#dc2626'} stroke="#1f2937" strokeWidth="1.5" />
                <polygon points="36,44 46,47 38,50" fill="#fef08a" />
                <polygon points="64,44 54,47 62,50" fill="#fef08a" />
                <polygon points="40,68 43,75 46,68" fill="#f8fafc" />
                <polygon points="54,68 57,75 60,68" fill="#f8fafc" />
              </g>
            ) : template.includes('owlbear') || nameLower.includes('owlbear') ? (
              // Owlbear (Thick brown fur, golden owl facial disc, hooked beak, feather tufts)
              <g>
                <path d="M 10 100 Q 50 62 90 100 Z" fill="#5c3d2e" />
                <polygon points="26,34 14,14 38,26" fill="#a16207" />
                <polygon points="74,34 86,14 62,26" fill="#a16207" />
                <circle cx="50" cy="50" r="24" fill="#5c3d2e" stroke="#a16207" strokeWidth="3" />
                <circle cx="40" cy="46" r="5" fill="#facc15" />
                <circle cx="40" cy="46" r="2" fill="#000" />
                <circle cx="60" cy="46" r="5" fill="#facc15" />
                <circle cx="60" cy="46" r="2" fill="#000" />
                <polygon points="44,52 56,52 50,68" fill="#d97706" stroke="#451a03" strokeWidth="1" />
              </g>
            ) : template.includes('mind_flayer') || template.includes('ulitharid') || nameLower.includes('mind flayer') || nameLower.includes('illithid') ? (
              // Illithid Mind Flayer (Bulbous purple cranium, 4 facial tentacles, glowing eyes)
              <g>
                <path d="M 14 100 Q 50 66 86 100 Z" fill="#18181b" stroke="#a855f7" strokeWidth="1.5" />
                <ellipse cx="50" cy="40" rx="22" ry="22" fill="#7e57c2" />
                <ellipse cx="41" cy="42" rx="4" ry="2.5" fill="#f43f5e" />
                <ellipse cx="59" cy="42" rx="4" ry="2.5" fill="#f43f5e" />
                <path d="M 40 55 Q 34 72 30 84" stroke="#7e57c2" strokeWidth="4" strokeLinecap="round" fill="none" />
                <path d="M 46 56 Q 44 74 42 88" stroke="#7e57c2" strokeWidth="4" strokeLinecap="round" fill="none" />
                <path d="M 54 56 Q 56 74 58 88" stroke="#7e57c2" strokeWidth="4" strokeLinecap="round" fill="none" />
                <path d="M 60 55 Q 66 72 70 84" stroke="#7e57c2" strokeWidth="4" strokeLinecap="round" fill="none" />
              </g>
            ) : template.includes('beholder') || template.includes('spectator') || nameLower.includes('beholder') || nameLower.includes('spectator') ? (
              // Beholder (Floating sphere, giant central eye, eyestalks, toothy maw)
              <g>
                <line x1="30" y1="30" x2="18" y2="14" stroke="#4c1d95" strokeWidth="3" />
                <circle cx="18" cy="14" r="4" fill="#ef4444" />
                <line x1="50" y1="24" x2="50" y2="10" stroke="#4c1d95" strokeWidth="3" />
                <circle cx="50" cy="10" r="4" fill="#10b981" />
                <line x1="70" y1="30" x2="82" y2="14" stroke="#4c1d95" strokeWidth="3" />
                <circle cx="82" cy="14" r="4" fill="#38bdf8" />
                <circle cx="50" cy="54" r="26" fill="#4c1d95" stroke="#7c3aed" strokeWidth="2" />
                <circle cx="50" cy="48" r="11" fill="#fef9c3" />
                <ellipse cx="50" cy="48" rx="4" ry="7" fill="#dc2626" />
                <path d="M 34 66 Q 50 76 66 66" stroke="#111827" strokeWidth="4" fill="none" />
              </g>
            ) : template.includes('skeleton') || nameLower.includes('skeleton') || nameLower.includes('skeletal') ? (
              // Skeleton Warrior / Deadeye (Bone skull with cyan soul-fire eyes)
              <g>
                <path d="M 18 100 Q 50 70 82 100 Z" fill="#334155" />
                <ellipse cx="50" cy="46" rx="19" ry="20" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
                <rect x="41" y="58" width="18" height="12" rx="2" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1" />
                <circle cx="42" cy="45" r="5" fill="#0f172a" />
                <circle cx="58" cy="45" r="5" fill="#0f172a" />
                <circle cx="42" cy="45" r="2.5" fill="#38bdf8" />
                <circle cx="58" cy="45" r="2.5" fill="#38bdf8" />
                <polygon points="50,51 47,56 53,56" fill="#0f172a" />
              </g>
            ) : template.includes('githyanki') || nameLower.includes('githyanki') ? (
              // Githyanki Astral Raider (Chartreuse skin, pointed ears, topknot, astral silver armor)
              <g>
                <path d="M 14 100 L 26 68 L 74 68 L 86 100 Z" fill="#64748b" stroke="#991b1b" strokeWidth="1.5" />
                <polygon points="32,45 14,36 30,53" fill="#84cc16" />
                <polygon points="68,45 86,36 70,53" fill="#84cc16" />
                <ellipse cx="50" cy="48" rx="18" ry="21" fill="#84cc16" stroke="#4d7c0f" strokeWidth="1" />
                <circle cx="50" cy="20" r="6" fill="#1e293b" />
                <ellipse cx="42" cy="45" rx="3.5" ry="2.5" fill="#facc15" />
                <circle cx="42" cy="45" r="1.2" fill="#000" />
                <ellipse cx="58" cy="45" rx="3.5" ry="2.5" fill="#facc15" />
                <circle cx="58" cy="45" r="1.2" fill="#000" />
              </g>
            ) : template.includes('harpy') || nameLower.includes('harpy') || nameLower.includes('siren') ? (
              // Cliff Harpy Siren (Feathered plumage crown, fierce avian eyes)
              <g>
                <path d="M 14 100 Q 50 68 86 100 Z" fill="#78716c" />
                <polygon points="26,38 14,16 38,28" fill="#57534e" />
                <polygon points="74,38 86,16 62,28" fill="#57534e" />
                <polygon points="38,28 50,10 62,28" fill="#78716c" />
                <ellipse cx="50" cy="48" rx="18" ry="20" fill="#d6d3d1" />
                <ellipse cx="42" cy="44" rx="4" ry="2.5" fill="#f59e0b" />
                <ellipse cx="58" cy="44" rx="4" ry="2.5" fill="#f59e0b" />
                <ellipse cx="50" cy="58" rx="5" ry="4" fill="#1c1917" />
              </g>
            ) : template === 'ash_ghoul' ? (
              // Ash Ghoul (Emaciated, glowing crimson eyes, razor fangs)
              <g>
                <path d="M 12 100 Q 50 62 88 100 Z" fill="#2d3139" />
                <path d="M 36 68 Q 50 84 64 68 L 60 52 L 40 52 Z" fill="#444952" />
                <ellipse cx="50" cy="46" rx="20" ry="24" fill="#5a5d64" />
                <ellipse cx="40" cy="43" rx="5.5" ry="6.5" fill="#18191c" />
                <ellipse cx="60" cy="43" rx="5.5" ry="6.5" fill="#18191c" />
                <circle cx="40" cy="43" r="3.2" fill="#ff0033" />
                <circle cx="40" cy="43" r="1.2" fill="#ffffff" />
                <circle cx="60" cy="43" r="3.2" fill="#ff0033" />
                <circle cx="60" cy="43" r="1.2" fill="#ffffff" />
                <path d="M 38 58 Q 50 67 62 58 Q 50 62 38 58 Z" fill="#18191c" />
                <polygon points="42,58 44,62 46,58" fill="#e2e8f0" />
                <polygon points="49,58 51,63 53,58" fill="#e2e8f0" />
                <polygon points="56,58 58,62 60,58" fill="#e2e8f0" />
              </g>
            ) : template === 'chrono_golem' ? (
              // Chrono Golem (Brass & Dark Steel Automaton, Glowing Cyan Core)
              <g>
                <path d="M 10 100 L 25 68 L 75 68 L 90 100 Z" fill="#b45309" stroke="#78350f" strokeWidth="2" />
                <rect x="28" y="24" width="44" height="44" rx="4" fill="#2d3748" stroke="#c8963e" strokeWidth="3" />
                <circle cx="34" cy="30" r="1.5" fill="#c8963e" />
                <circle cx="66" cy="30" r="1.5" fill="#c8963e" />
                <circle cx="34" cy="62" r="1.5" fill="#c8963e" />
                <circle cx="66" cy="62" r="1.5" fill="#c8963e" />
                <circle cx="50" cy="45" r="13" fill="#0f172a" stroke="#c8963e" strokeWidth="2" />
                <circle cx="50" cy="45" r="7.5" fill="#00ffff" />
                <circle cx="50" cy="45" r="2.5" fill="#ffffff" />
                <line x1="42" y1="60" x2="42" y2="64" stroke="#c8963e" strokeWidth="2" />
                <line x1="47" y1="60" x2="47" y2="64" stroke="#c8963e" strokeWidth="2" />
                <line x1="53" y1="60" x2="53" y2="64" stroke="#c8963e" strokeWidth="2" />
                <line x1="58" y1="60" x2="58" y2="64" stroke="#c8963e" strokeWidth="2" />
              </g>
            ) : (
              // Goblinoid / Raider / Marauder (Olive skin, bat ears, yellow eyes)
              <g>
                <polygon points="34,42 6,36 32,54" fill="#4d7c0f" stroke="#365314" strokeWidth="1" />
                <polygon points="32,43 12,38 30,51" fill="#713f12" opacity="0.35" />
                <polygon points="66,42 94,36 68,54" fill="#4d7c0f" stroke="#365314" strokeWidth="1" />
                <polygon points="68,43 88,38 70,51" fill="#713f12" opacity="0.35" />
                <path d="M 14 100 Q 50 68 86 100 Z" fill={clothColor} />
                <ellipse cx="50" cy="48" rx="20" ry="22" fill="#4d7c0f" stroke="#365314" strokeWidth="1.5" />
                <rect x="29" y="32" width="42" height="7" rx="2" fill="#451a03" />
                <circle cx="36" cy="35.5" r="1.5" fill="#cbd5e1" />
                <circle cx="50" cy="35.5" r="1.5" fill="#cbd5e1" />
                <circle cx="64" cy="35.5" r="1.5" fill="#cbd5e1" />
                <ellipse cx="42" cy="44" rx="4" ry="3" fill="#eab308" />
                <circle cx="42" cy="44" r="1.5" fill="#000" />
                <ellipse cx="58" cy="44" rx="4" ry="3" fill="#eab308" />
                <circle cx="58" cy="44" r="1.5" fill="#000" />
                <path d="M 40 58 Q 50 64 60 58" stroke="#1c1917" strokeWidth="2" fill="none" />
                <polygon points="44,57 46,61 48,57" fill="#fef08a" />
                <polygon points="53,57 55,62 57,57" fill="#fef08a" />
              </g>
            )
          ) : (
            // ========================================================
            // 2. HERO PARTY & NPC RENDERING
            // ========================================================
            <g>
              {/* Shoulders / Armor / Collar */}
              <path d="M 10 100 L 26 70 L 74 70 L 90 100 Z" fill={clothColor} />
              <path d="M 32 70 Q 50 82 68 70 L 64 85 Q 50 94 36 85 Z" fill={accentColor} />

              {/* Heavy Pauldrons for Vanguard or bulky characters */}
              {(archetype === 'vanguard' || app.bodyType === 'bulky' || app.bodyType === 'muscular') && (
                <g>
                  <rect x="10" y="68" width="18" height="18" rx="4" fill="#64748b" stroke={accentColor} strokeWidth="1.2" />
                  <rect x="72" y="68" width="18" height="18" rx="4" fill="#64748b" stroke={accentColor} strokeWidth="1.2" />
                </g>
              )}

              {/* Flowing Long / Wavy / Braided Hair (Back Layer) */}
              {(hairStyle === 'long' || hairStyle === 'wavy' || hairStyle === 'twin_braids' || hairStyle === 'braided' || hairStyle === 'ponytail' || hairStyle === 'bob') && headgear !== 'helm' && (
                <g fill={hairColor}>
                  <path d={hairStyle === 'bob' ? 'M 28 40 Q 25 56 27 66 Q 34 62 34 52 Z' : 'M 28 40 Q 22 66 18 86 Q 30 84 34 72 Q 32 52 34 42 Z'} />
                  <path d={hairStyle === 'bob' ? 'M 72 40 Q 75 56 73 66 Q 66 62 66 52 Z' : 'M 72 40 Q 78 66 82 86 Q 70 84 66 72 Q 68 52 66 42 Z'} />
                </g>
              )}

              {/* Neck */}
              <rect x="42" y="56" width="16" height="18" rx="2" fill={skinColor} />
              <path d="M 42 58 Q 50 65 58 58 L 58 63 Q 50 70 42 63 Z" fill="#000" opacity="0.18" />

              {/* Racial Ears (Elf / Gnome) */}
              {raceId === 'elf' && headgear !== 'helm' && (
                <g fill={skinColor}>
                  <polygon points="34,45 14,35 32,53" stroke="#000" strokeWidth="0.5" strokeOpacity="0.2" />
                  <polygon points="33,46 20,38 31,51" fill="#000" opacity="0.12" />
                  <polygon points="66,45 86,35 68,53" stroke="#000" strokeWidth="0.5" strokeOpacity="0.2" />
                  <polygon points="67,46 80,38 69,51" fill="#000" opacity="0.12" />
                </g>
              )}

              {raceId === 'gnome' && headgear !== 'helm' && (
                <g fill={skinColor}>
                  <polygon points="33,46 18,42 32,52" />
                  <polygon points="67,46 82,42 68,52" />
                </g>
              )}

              {/* Normal Human / Dwarf / Halfling / Orc Ears (not Dragonborn) */}
              {raceId !== 'elf' && raceId !== 'gnome' && raceId !== 'dragonborn' && headgear !== 'helm' && (
                <g fill={skinColor}>
                  <ellipse cx="30" cy="49" rx="3.5" ry="6" />
                  <ellipse cx="70" cy="49" rx="3.5" ry="6" />
                </g>
              )}

              {/* Demonic Horns (Tiefling race or horns headgear) */}
              {(raceId === 'tiefling' || headgear === 'horns') && (
                <g>
                  <path d="M 36 34 Q 18 16 12 6 Q 18 4 30 20 Z" fill="#3b0764" stroke="#581c87" strokeWidth="1.2" />
                  <path d="M 64 34 Q 82 16 88 6 Q 82 4 70 20 Z" fill="#3b0764" stroke="#581c87" strokeWidth="1.2" />
                  <line x1="26" y1="18" x2="22" y2="16" stroke="#a855f7" strokeWidth="1" />
                  <line x1="74" y1="18" x2="78" y2="16" stroke="#a855f7" strokeWidth="1" />
                </g>
              )}

              {/* Dragonborn Cranial Crest Horns */}
              {raceId === 'dragonborn' && !isFullFaceHelm && (
                <g>
                  <path d="M 34 32 Q 14 14 8 2 Q 16 6 30 22 Z" fill="#78350f" stroke="#451a03" strokeWidth="1.2" />
                  <path d="M 66 32 Q 86 14 92 2 Q 84 6 70 22 Z" fill="#78350f" stroke="#451a03" strokeWidth="1.2" />
                  <path d="M 39 24 Q 28 8 26 0 Q 34 6 41 18 Z" fill="#92400e" stroke="#451a03" strokeWidth="1" />
                  <path d="M 61 24 Q 72 8 74 0 Q 66 6 59 18 Z" fill="#92400e" stroke="#451a03" strokeWidth="1" />
                </g>
              )}

              {/* Head / Face Base */}
              <ellipse cx="50" cy="46" rx="19" ry="21" fill={skinColor} />

              {/* Facial Features (Shown when not completely covered by greathelm) */}
              {!isFullFaceHelm && (
                <g>
                  {/* Eyebrows */}
                  <path d="M 36 39 Q 43 37 46 40" stroke={hairColor} strokeWidth="2.2" strokeLinecap="round" fill="none" />
                  <path d="M 64 39 Q 57 37 54 40" stroke={hairColor} strokeWidth="2.2" strokeLinecap="round" fill="none" />

                  {/* Eyes */}
                  <ellipse cx="42" cy="44" rx="4.5" ry="3" fill="#ffffff" />
                  <ellipse cx="58" cy="44" rx="4.5" ry="3" fill="#ffffff" />

                  <circle cx="42" cy="44" r="2.2" fill={eyeColor} />
                  <circle cx="58" cy="44" r="2.2" fill={eyeColor} />

                  <circle cx="42" cy="44" r="1.1" fill="#000" />
                  <circle cx="58" cy="44" r="1.1" fill="#000" />

                  <circle cx="41.2" cy="43.2" r="0.7" fill="#ffffff" />
                  <circle cx="57.2" cy="43.2" r="0.7" fill="#ffffff" />

                  <path d="M 37.5 44 Q 42 41.5 46.5 44" stroke="#1e293b" strokeWidth="1.2" fill="none" />
                  <path d="M 53.5 44 Q 58 41.5 62.5 44" stroke="#1e293b" strokeWidth="1.2" fill="none" />

                  {/* Nose */}
                  <path d="M 50 43 L 49 51 L 52 51" stroke="#000" strokeWidth="1.2" strokeOpacity="0.25" fill="none" strokeLinecap="round" />

                  {/* Mouth */}
                  <path d="M 44 57 Q 50 60 56 57" stroke="#000" strokeWidth="1.4" strokeOpacity="0.35" fill="none" strokeLinecap="round" />

                  {/* Dragonborn Reptilian Snout & Slits */}
                  {raceId === 'dragonborn' && (
                    <g>
                      <path d="M 38 41 Q 50 38 62 41" stroke="#451a03" strokeWidth="1.5" fill="none" opacity="0.5" />
                      <path d="M 44 48 Q 50 46 56 48 L 54 56 Q 50 59 46 56 Z" fill={skinColor} stroke="#451a03" strokeWidth="1" />
                      <line x1="48" y1="51" x2="49" y2="53" stroke="#451a03" strokeWidth="1.2" strokeLinecap="round" />
                      <line x1="52" y1="51" x2="51" y2="53" stroke="#451a03" strokeWidth="1.2" strokeLinecap="round" />
                    </g>
                  )}

                  {/* Facial Hair / Dwarf Beard (strictly honors bodyFrame + explicit facialHair) */}
                  {hasBeard && (
                    <g>
                      <path
                        d="M 33 50 Q 28 72 36 86 Q 50 96 64 86 Q 72 72 67 50 Q 60 56 50 56 Q 40 56 33 50 Z"
                        fill={hairColor}
                        stroke="#000"
                        strokeWidth="1"
                        strokeOpacity="0.2"
                      />
                      <rect x="47" y="74" width="6" height="4" rx="1" fill="#fbbf24" stroke="#b45309" strokeWidth="0.5" />
                      <path d="M 38 55 Q 50 52 50 57 Q 50 52 62 55 Q 50 60 38 55 Z" fill={hairColor} />
                    </g>
                  )}

                  {/* Orc Tusks */}
                  {raceId === 'orc' && (
                    <g fill="#f8fafc">
                      <polygon points="41,59 43,53 45,59" stroke="#64748b" strokeWidth="0.5" />
                      <polygon points="55,59 57,53 59,59" stroke="#64748b" strokeWidth="0.5" />
                    </g>
                  )}

                  {/* Gnome Tinker Goggles on Forehead */}
                  {raceId === 'gnome' && (
                    <g>
                      <path d="M 30 33 Q 50 36 70 33" stroke="#451a03" strokeWidth="3" fill="none" />
                      <circle cx="41" cy="33" r="6.5" fill="#b45309" stroke="#d97706" strokeWidth="1.2" />
                      <circle cx="41" cy="33" r="4.5" fill="#06b6d4" />
                      <circle cx="39.5" cy="31.5" r="1.3" fill="#ffffff" opacity="0.8" />
                      <circle cx="59" cy="33" r="6.5" fill="#b45309" stroke="#d97706" strokeWidth="1.2" />
                      <circle cx="59" cy="33" r="4.5" fill="#06b6d4" />
                      <circle cx="57.5" cy="31.5" r="1.3" fill="#ffffff" opacity="0.8" />
                      <line x1="47.5" y1="33" x2="52.5" y2="33" stroke="#d97706" strokeWidth="2" />
                    </g>
                  )}
                </g>
              )}

              {/* Hair (Front / Crown) */}
              {(headgear === 'none' || headgear === 'antler_crown' || headgear === 'horns' || headgear === 'circlet' || headgear === 'halo' || headgear === 'brass_goggles') && (
                <g fill={hairColor}>
                  {(hairStyle === 'short' || hairStyle === 'swept' || hairStyle === 'curls') && (
                    <g>
                      <path d="M 29 40 Q 30 20 50 20 Q 70 20 71 40 Q 65 32 50 33 Q 35 32 29 40 Z" />
                      <polygon points="30,38 33,48 35,42" />
                      <polygon points="70,38 67,48 65,42" />
                    </g>
                  )}
                  {(hairStyle === 'long' || hairStyle === 'wavy' || hairStyle === 'braided' || hairStyle === 'ponytail' || hairStyle === 'bob' || hairStyle === 'twin_braids') && (
                    <path d="M 28 38 Q 30 18 50 18 Q 70 18 72 38 Q 66 28 50 30 Q 34 28 28 38 Z" />
                  )}
                  {hairStyle === 'mohawk' && (
                    <path d="M 43 34 L 45 10 L 55 10 L 57 34 Z" />
                  )}
                  {hairStyle === 'topknot' && (
                    <g>
                      <path d="M 30 38 Q 32 22 50 22 Q 68 22 70 38 Q 62 30 50 30 Q 38 30 30 38 Z" />
                      <circle cx="50" cy="15" r="7" stroke="#000" strokeWidth="0.5" strokeOpacity="0.3" />
                      <line x1="42" y1="15" x2="58" y2="15" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" />
                    </g>
                  )}
                  {hairStyle === 'bald' && (
                    <ellipse cx="50" cy="30" rx="9" ry="4" fill="#ffffff" opacity="0.12" />
                  )}
                </g>
              )}

              {/* ======================================================== */}
              {/* HEADGEAR                                                 */}
              {/* ======================================================== */}
              {headgear === 'helm' && (
                // Medieval Crusader Greathelm (steel faceplate, brass cross, dark eye slits, horsehair plume)
                <g>
                  {/* Horsehair Plume Crest */}
                  <path d="M 46 21 Q 50 5 64 11 Q 58 20 53 22 Z" fill={accentColor} stroke="#0f172a" strokeWidth="0.9" />
                  {/* Forged Steel Greathelm Body */}
                  <path d="M 27 24 Q 50 16 73 24 L 75 59 Q 50 72 25 59 Z" fill="#64748b" stroke="#334155" strokeWidth="2" />
                  {/* Brass / Gold Crusader Face Cross */}
                  <rect x="48" y="20" width="4" height="46" fill="#d4af37" opacity="0.9" />
                  <rect x="30" y="39" width="40" height="5" fill="#d4af37" opacity="0.9" />
                  {/* Dark Shadowed Eye Slits */}
                  <rect x="33" y="40.2" width="13" height="2.6" rx="1" fill="#090d16" />
                  <rect x="54" y="40.2" width="13" height="2.6" rx="1" fill="#090d16" />
                  {/* Rivets & Breathing Holes */}
                  <circle cx="32" cy="28" r="1.5" fill="#cbd5e1" />
                  <circle cx="68" cy="28" r="1.5" fill="#cbd5e1" />
                  <circle cx="39" cy="52" r="1.1" fill="#1e293b" />
                  <circle cx="43" cy="55" r="1.1" fill="#1e293b" />
                  <circle cx="39" cy="58" r="1.1" fill="#1e293b" />
                  <circle cx="61" cy="52" r="1.1" fill="#1e293b" />
                  <circle cx="57" cy="55" r="1.1" fill="#1e293b" />
                  <circle cx="61" cy="58" r="1.1" fill="#1e293b" />
                </g>
              )}

              {headgear === 'scifi_visor' && (
                // Cyber-Void Tactical Visor Helm (sleek dark titanium dome + glowing neon cyan HUD visor + antenna)
                <g>
                  <path d="M 26 25 Q 50 14 74 25 L 75 58 Q 50 70 25 58 Z" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
                  <line x1="72" y1="36" x2="77" y2="14" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
                  <circle cx="77" cy="14" r="2.2" fill="#00d4ff" />
                  <rect x="31" y="37" width="38" height="10" rx="3" fill="#090d16" stroke="#0284c7" strokeWidth="1.2" />
                  <rect x="34" y="40" width="32" height="4" rx="1.5" fill="#00d4ff" />
                  <rect x="42" y="41" width="16" height="1.8" rx="0.8" fill="#ffffff" />
                  <line x1="42" y1="54" x2="58" y2="54" stroke="#38bdf8" strokeWidth="1.2" opacity="0.7" />
                </g>
              )}

              {headgear === 'winged_helm' && (
                // Valkyrie / Paladin Open-Faced Winged Helm with Golden Feather Wings & Nasal Guard
                <g>
                  <path d="M 28 36 L 10 15 L 22 25 L 14 27 L 28 41 Z" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.2" />
                  <path d="M 72 36 L 90 15 L 78 25 L 86 27 L 72 41 Z" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.2" />
                  <path d="M 28 38 Q 30 17 50 17 Q 70 17 72 38 L 72 52 L 66 52 L 66 37 L 52 37 L 52 47 L 48 47 L 48 37 L 34 37 L 34 52 L 28 52 Z" fill="#94a3b8" stroke="#475569" strokeWidth="1.5" />
                  <path d="M 28 35 Q 50 40 72 35" stroke="#d4af37" strokeWidth="2.5" fill="none" />
                </g>
              )}

              {headgear === 'horned_helm' && (
                // Barbarian / Viking Horned Spangenhelm with Curved Ivory Horns
                <g>
                  <path d="M 30 32 Q 13 24 12 10 Q 19 20 33 27 Z" fill="#fef3c7" stroke="#78350f" strokeWidth="1.3" />
                  <path d="M 70 32 Q 87 24 88 10 Q 81 20 67 27 Z" fill="#fef3c7" stroke="#78350f" strokeWidth="1.3" />
                  <path d="M 28 39 Q 30 19 50 19 Q 70 19 72 39 L 53 39 L 53 47 L 47 47 L 47 39 Z" fill="#57534e" stroke="#292524" strokeWidth="1.6" />
                  <path d="M 28 37 L 72 37" stroke="#a8a29e" strokeWidth="2.5" />
                </g>
              )}

              {headgear === 'brass_goggles' && (
                // Artificer Brass Goggles with Leather Head-Strap & Twin Cyan Lenses
                <g>
                  <path d="M 28 34 Q 50 38 72 34" stroke="#451a03" strokeWidth="3.5" fill="none" />
                  <circle cx="41" cy="34" r="6.8" fill="#b45309" stroke="#fbbf24" strokeWidth="1.5" />
                  <circle cx="41" cy="34" r="4.6" fill="#06b6d4" />
                  <circle cx="39.5" cy="32.5" r="1.4" fill="#ffffff" opacity="0.85" />
                  <circle cx="59" cy="34" r="6.8" fill="#b45309" stroke="#fbbf24" strokeWidth="1.5" />
                  <circle cx="59" cy="34" r="4.6" fill="#06b6d4" />
                  <circle cx="57.5" cy="32.5" r="1.4" fill="#ffffff" opacity="0.85" />
                  <line x1="47.5" y1="34" x2="52.5" y2="34" stroke="#fbbf24" strokeWidth="2.2" />
                </g>
              )}

              {headgear === 'circlet' && (
                // Royal Diadem / Circlet with Central Cut Gemstone
                <g>
                  <path d="M 29 35 Q 50 40 71 35 L 69 31 L 60 35 L 50 26 L 40 35 L 31 31 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="1.2" />
                  <polygon points="50,28 53,33 50,37 47,33" fill="#38bdf8" stroke="#0284c7" strokeWidth="0.7" />
                </g>
              )}

              {headgear === 'hood' && (
                // Assassin Shadow Cowl (deep fabric cowl casting forehead shadow)
                <g>
                  <path d="M 23 48 Q 20 18 50 14 Q 80 18 77 48 L 73 60 Q 50 56 27 60 Z" fill={clothColor} stroke="#0f172a" strokeWidth="1.5" />
                  <path d="M 28 32 Q 50 39 72 32 Q 62 44 50 44 Q 38 44 28 32 Z" fill="#000000" opacity="0.65" />
                  <path d="M 46 16 Q 50 8 54 16 Z" fill={clothColor} />
                </g>
              )}

              {headgear === 'wizard_hat' && (
                // Archmage Pointed Wizard Hat
                <g>
                  <ellipse cx="50" cy="34" rx="36" ry="8" fill={clothColor} stroke="#0f172a" strokeWidth="1.5" />
                  <path d="M 33 33 Q 46 5 62 6 Q 66 18 67 33 Z" fill={clothColor} stroke="#0f172a" strokeWidth="1" />
                  <path d="M 34 30 Q 50 36 66 30 L 66 34 Q 50 40 34 34 Z" fill={accentColor} />
                  <rect x="47" y="30" width="6" height="5" rx="1" fill="#fef08a" stroke="#854d0e" strokeWidth="0.8" />
                  <polygon points="50,14 52,18 55,20 52,22 50,26 48,22 45,20 48,18" fill="#38bdf8" />
                </g>
              )}

              {headgear === 'antler_crown' && (
                // Druidic Antler Crown
                <g>
                  <path d="M 38 28 L 22 10 M 32 18 L 18 19 M 26 13 L 23 6" stroke="#8b5a2b" strokeWidth="3" strokeLinecap="round" />
                  <path d="M 62 28 L 78 10 M 68 18 L 82 19 M 74 13 L 77 6" stroke="#8b5a2b" strokeWidth="3" strokeLinecap="round" />
                  <path d="M 30 32 Q 50 36 70 32" stroke="#15803d" strokeWidth="3" fill="none" />
                  <circle cx="44" cy="33.5" r="2" fill="#22c55e" />
                  <circle cx="56" cy="33.5" r="2" fill="#22c55e" />
                </g>
              )}

              {headgear === 'horns' && (
                // Infernal / Warlock Curved Horns
                <g>
                  <path d="M 36 28 Q 22 16 20 6 Q 28 14 40 24 Z" fill="#1e293b" stroke="#0f172a" strokeWidth="1.2" />
                  <path d="M 64 28 Q 78 16 80 6 Q 72 14 60 24 Z" fill="#1e293b" stroke="#0f172a" strokeWidth="1.2" />
                </g>
              )}

              {headgear === 'feather_beret' && (
                // Bardic Feathered Beret
                <g>
                  <ellipse cx="52" cy="27" rx="24" ry="9" transform="rotate(-8 52 27)" fill={clothColor} stroke="#0f172a" strokeWidth="1.3" />
                  <path d="M 62 24 Q 78 8 84 12 Q 76 22 65 26 Z" fill="#fef08a" stroke="#ca8a04" strokeWidth="1" />
                </g>
              )}

              {headgear === 'tricorn' && (
                // Corsair Captain Tricorn Hat
                <g>
                  <path d="M 18 34 L 50 16 L 82 34 Q 50 39 18 34 Z" fill="#1e293b" stroke="#d4af37" strokeWidth="1.6" />
                  <circle cx="50" cy="28" r="3" fill="#d4af37" />
                </g>
              )}

              {headgear === 'halo' && (
                // Radiant Celestial Halo
                <g>
                  <ellipse cx="50" cy="14" rx="20" ry="4.5" fill="none" stroke="#fef08a" strokeWidth="3" />
                  <ellipse cx="50" cy="14" rx="20" ry="4.5" fill="none" stroke="#ffffff" strokeWidth="1.2" />
                </g>
              )}
            </g>
          )}

          {/* ======================================================== */}
          {/* DEFEATED / DEAD OVERLAY                                  */}
          {/* ======================================================== */}
          {dead && (
            <g>
              <rect width="100" height="100" fill="#000000" opacity="0.45" />
              <path d="M 38 40 L 46 48 M 46 40 L 38 48" stroke="#cbd5e1" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M 54 40 L 62 48 M 62 40 L 54 48" stroke="#cbd5e1" strokeWidth="2.5" strokeLinecap="round" />
              <text x="50" y="78" textAnchor="middle" fill="#ef4444" fontSize="11" fontWeight="bold" letterSpacing="1">
                FALLEN
              </text>
            </g>
          )}

          {/* Lens rim lighting */}
          <circle cx="50" cy="50" r="48" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="1.5" />
        </g>
      </svg>
      )}
    </div>
  )
}
