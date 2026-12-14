import React, { useState } from 'react'
import type { GameState, SceneBlueprint, Theme, ZoneSummary } from '../../shared/types'
import { isCampScene, isPlaceholderSceneName } from '../../shared/state'
import { soundFX } from '../audio/SoundFX'

interface WorldMapModalProps {
  isOpen: boolean
  onClose: () => void
  gameState: GameState
  onTravelToScene: (theme: Theme, name: string, description: string) => void
  onArchitectRealm?: (prompt: string) => void
  onGoToCamp: () => void
  isCombatActive: boolean
  isLoading?: boolean
}

interface Waypoint {
  id: string
  theme: Theme
  name: string
  tagline: string
  description: string
  type: 'hub' | 'wilds' | 'dungeon' | 'sacred' | 'astral'
}

const KNOWN_WORLD_WAYPOINTS: Waypoint[] = [
  {
    id: 'tavern_hearth',
    theme: 'tavern',
    name: 'The Hearth & Tankard',
    tagline: 'Social Hub & Frontier Rest',
    description: 'A boisterous roadside sanctuary filled with roasted stew, fine ale, and rumors of ancient vaults.',
    type: 'hub',
  },
  {
    id: 'forest_pines',
    theme: 'forest',
    name: 'Whispering Pines Trail',
    tagline: 'Ancient Canopy & Woodland Trails',
    description: 'Winding paths through towering evergreens draped in quiet morning mists and dappled sunlight.',
    type: 'wilds',
  },
  {
    id: 'crypt_catacombs',
    theme: 'crypt',
    name: 'Sunken Catacombs',
    tagline: 'Ancient Tombs & Sepulchers',
    description: 'Cold subterranean stone corridors echoing with long-sealed burial chambers and forgotten dust.',
    type: 'dungeon',
  },
  {
    id: 'village_square',
    theme: 'village',
    name: 'Oakhaven Village Square',
    tagline: 'Trading Post & Settlement',
    description: 'A picturesque crossroads village with timber houses, cobblestone lanes, and friendly merchants.',
    type: 'hub',
  },
  {
    id: 'cavern_crystals',
    theme: 'cavern',
    name: 'Luminous Crystal Caverns',
    tagline: 'Subterranean Crystal Grottos',
    description: 'Breathtaking caves lit by glowing blue phosphor crystal clusters and cascading subterranean waterfalls.',
    type: 'wilds',
  },
  {
    id: 'temple_sunstone',
    theme: 'temple',
    name: 'Sunstone Sanctum',
    tagline: 'Hallowed Celestial Dais',
    description: 'Towering marble pillars and sacred runes bathed in golden radiant beams of divine magic.',
    type: 'sacred',
  },
  {
    id: 'ruins_waygate',
    theme: 'ruins',
    name: 'Arcane Waygate Ruins',
    tagline: 'Overgrown Leyline Gateway',
    description: 'Crumbled stone arches humming with residual ley energy from an ancient planar portal.',
    type: 'dungeon',
  },
  {
    id: 'swamp_bog',
    theme: 'swamp',
    name: 'Gloomwater Bog',
    tagline: 'Veiled Toxic Wetlands',
    description: 'Twisted cypress roots emerge from murky mists and deep moss-choked waters.',
    type: 'wilds',
  },
  {
    id: 'volcano_caldera',
    theme: 'volcano',
    name: 'Basalt Magma Caldera',
    tagline: 'Scorched Obsidian Chasm',
    description: 'Obsidian ledges suspended above slow-moving rivers of bubbling liquid fire.',
    type: 'dungeon',
  },
  {
    id: 'glacier_precipice',
    theme: 'glacier',
    name: 'Frostbite Precipice',
    tagline: 'Frozen Northern Ridges',
    description: 'Perilous azure ice bridges spanning bottomless glacial chasms under howling winds.',
    type: 'wilds',
  },
  {
    id: 'astral_convergence',
    theme: 'astral',
    name: 'Astral Convergence',
    tagline: 'Cosmic Planar Rift',
    description: 'Floating crystalline monoliths drifting in the iridescent void of deep astral space.',
    type: 'astral',
  },
  {
    id: 'sky_gardens',
    theme: 'sky',
    name: 'Floating Gardens of Aetheria',
    tagline: 'Celestial Cloud Terraces',
    description: 'Suspended marble islands adorned with luminous celestial flora and panoramic cloud vistas.',
    type: 'wilds',
  },
  {
    id: 'abyssal_rift',
    theme: 'abyssal',
    name: 'Brimstone Nether-Rift',
    tagline: 'Fiendish Obsidian Chasm',
    description: 'Jagged obsidian crags overlooking boiling rifts of abyssal hellfire and soul-chains.',
    type: 'dungeon',
  },
  {
    id: 'deep_space',
    theme: 'space',
    name: 'Sovereign Star-Cruiser',
    tagline: 'Deep Space Flagship Deck',
    description: 'An armored star-cruiser with a raised command bridge, humming warp cores, and broadside plasma turrets cruising through deep space.',
    type: 'astral',
  },
  {
    id: 'celestial_court',
    theme: 'celestial',
    name: 'Empyrean Solar Court',
    tagline: 'Radiant Sunlit Sanctuaries',
    description: 'Golden dawnlight illuminates majestic marble terraces and holy solar altars above the clouds.',
    type: 'sacred',
  },
  {
    id: 'ocean_expanse',
    theme: 'ocean',
    name: 'The Endless Azure Swells',
    tagline: 'High-Seas Galleon Quarterdeck',
    description: 'A mighty war galleon cutting through rolling sapphire waves, surrounded by distant coral trenches.',
    type: 'wilds',
  },
  {
    id: 'island_lagoon',
    theme: 'island',
    name: 'Sunlit Coral Atoll',
    tagline: 'Tropical Sands & Swaying Palms',
    description: 'Powdery white beaches, turquoise tidal lagoons, and sun-bleached driftwood under clear sunny skies.',
    type: 'wilds',
  },
  {
    id: 'modern_city_metro',
    theme: 'city',
    name: 'Metro Central Boulevard',
    tagline: 'Modern Skyscrapers & Asphalt Avenues',
    description: 'High-rise glass towers, crosswalks, parked cruisers, and transit shelters beneath glowing city streetlights.',
    type: 'hub',
  },
  {
    id: 'futuristic_cyber_city',
    theme: 'cyberpunk',
    name: 'Neo-Veridia Sector 9',
    tagline: 'Futuristic Arcology Spires & Hover-Lanes',
    description: 'Towering holographic billboards, anti-gravity hovercars, and neon hard-light barriers in a cyber-metropolis.',
    type: 'astral',
  },
  {
    id: 'steampunk_brass_foundry',
    theme: 'steampunk',
    name: 'Clockwork Brass Foundry & Sky-Dock',
    tagline: 'Victorian Boilers, Gears & Airships',
    description: 'Riveted iron catwalks, hissing copper steam boilers, interlocking brass cogwheels, and moored airship gantries.',
    type: 'hub',
  },
  {
    id: 'sanguine_blood_citadel',
    theme: 'sanguine',
    name: 'Crimson Sanguine Spire',
    tagline: 'Gothic Vampire Spires & Velvet Chambers',
    description: 'Dark gothic arches, ebony coffins, bubbling blood fountains, and ornate candelabras bathed in crimson mist.',
    type: 'dungeon',
  },
  {
    id: 'castle_high_keep',
    theme: 'castle',
    name: 'Sovereign High Castle',
    tagline: 'Royal Throne Halls & Battlements',
    description: 'Towering crenellated stone keeps, suits of plate armor, royal throne daises, and hanging heraldic banners.',
    type: 'hub',
  },
  {
    id: 'sewer_undercity_depths',
    theme: 'sewer',
    name: 'Cistern of the Low-Reach',
    tagline: 'Toxic Sludge, Grates & Steam Culverts',
    description: 'Mossy brick aqueducts, dripping green sludge barrels, iron maintenance ladders, and subterranean discharge valves.',
    type: 'dungeon',
  },
  {
    id: 'mountain_sky_crags',
    theme: 'mountain',
    name: 'Frost-Peak Alpine Crag',
    tagline: 'Snow-Capped Spires & Rope Bridges',
    description: 'High windblown mountain ridges, hardy alpine pines, ancient trail cairns, and swaying rope bridges over abyssal chasms.',
    type: 'wilds',
  },
  {
    id: 'plains_sunlit_frontier',
    theme: 'plains',
    name: 'Golden Windmill Prairie',
    tagline: 'Waving Wheat, Grain Silos & Split Rails',
    description: 'Sun-drenched golden grasslands dotted with creaking windmills, rolled haystacks, farm wagons, and split-rail fences.',
    type: 'wilds',
  },
  {
    id: 'dessert_sugar_palace',
    theme: 'dessert',
    name: 'Confectionery Sugar Kingdom',
    tagline: 'Giant Cupcakes, Candies & Frosting Fountains',
    description: 'A whimsical realm sculpted from waffle cones, peppermint candy canes, gingerbread ramparts, and sparkling sugar glaze.',
    type: 'wilds',
  },
  {
    id: 'desert_sunbaked_dunes',
    theme: 'desert',
    name: 'Oasis of the Sun-Gilded Dune',
    tagline: 'Arid Sand Seas, Saguaro & Oasis Wells',
    description: 'Vast rolling sand dunes with sculpted ridges, towering saguaro cacti, fluted sandstone pillars, and nomadic shade tents.',
    type: 'wilds',
  },
]

const THEME_ICONS: Record<Theme, string> = {
  tavern: '🍺',
  forest: '🌲',
  crypt: '💀',
  village: '🏘️',
  cavern: '💎',
  temple: '🏛️',
  ruins: '🌀',
  swamp: '🍄',
  volcano: '🌋',
  glacier: '❄️',
  astral: '🌌',
  sky: '☁️',
  abyssal: '🔥',
  space: '🚀',
  celestial: '☀️',
  ocean: '🌊',
  island: '🏝️',
  city: '🏙️',
  cyberpunk: '🌆',
  steampunk: '⚙️',
  sanguine: '🩸',
  castle: '🏰',
  sewer: '🐀',
  mountain: '🏔️',
  plains: '🌾',
  dessert: '🍰',
  desert: '🏜️',
}

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  isOpen,
  onClose,
  gameState,
  onTravelToScene,
  onArchitectRealm,
  onGoToCamp,
  isCombatActive,
  isLoading = false,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'hub' | 'dungeon' | 'wilds'>('all')
  const [expandedChronicles, setExpandedChronicles] = useState<Record<string, boolean>>({})

  if (!isOpen) return null

  const currentScene = gameState.scene
  const curName = currentScene?.name || 'Unknown Location'
  const visitedNames = gameState.visited || []

  const findZoneSummary = (sceneId?: string, sceneName?: string): ZoneSummary | undefined => {
    const summaries = gameState.zoneSummaries
    if (!summaries) return undefined
    if (sceneId && summaries[sceneId]) return summaries[sceneId]
    const normName = sceneName?.toLowerCase().trim()
    if (normName && summaries[normName]) return summaries[normName]
    if (normName) {
      return Object.values(summaries).find((s) => s.sceneName.toLowerCase().trim() === normName)
    }
    return undefined
  }

  const toggleChronicleExpand = (key: string) => {
    soundFX.playClick()
    setExpandedChronicles((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const renderZoneChronicle = (summary: ZoneSummary | undefined, cardKey: string) => {
    if (!summary) return null
    const allEvents = summary.keyEvents || []
    const isExpanded = Boolean(expandedChronicles[cardKey])
    const displayedEvents = isExpanded ? allEvents : allEvents.slice(-2)
    const hiddenCount = Math.max(0, allEvents.length - 2)

    return (
      <div
        style={{
          marginTop: '6px',
          padding: '7px 9px',
          borderRadius: '5px',
          background: 'rgba(10, 12, 20, 0.72)',
          border: '1px solid rgba(212, 175, 55, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#fbbf24', letterSpacing: '0.4px' }}>
            📜 Zone Chronicle
          </span>
          {summary.visitCount > 0 && (
            <span style={{ fontSize: '9px', color: '#94a3b8' }}>
              Visited {summary.visitCount}x
            </span>
          )}
        </div>

        {summary.statusSnapshot && (
          <div style={{ fontSize: '9.5px', color: '#86efac', lineHeight: 1.3 }}>
            {summary.statusSnapshot}
          </div>
        )}

        {summary.narrativeSummary && (
          <div style={{ fontSize: '10px', color: '#cbd5e1', lineHeight: 1.38 }}>
            {summary.narrativeSummary}
          </div>
        )}

        {displayedEvents.length > 0 && (
          <ul style={{ margin: '2px 0 0 0', paddingLeft: '14px', fontSize: '9.5px', color: '#94a3b8', lineHeight: 1.35 }}>
            {displayedEvents.map((ev, i) => (
              <li key={i}>{ev}</li>
            ))}
          </ul>
        )}

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              toggleChronicleExpand(cardKey)
            }}
            style={{
              alignSelf: 'flex-start',
              marginTop: '2px',
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              fontSize: '9.5px',
              color: '#fbbf24',
              fontWeight: 600,
            }}
          >
            {isExpanded ? 'Show less' : `+${hiddenCount} more event${hiddenCount === 1 ? '' : 's'}`}
          </button>
        )}
      </div>
    )
  }

  // Helper to determine waypoint type from theme
  const getWaypointType = (theme?: Theme): Waypoint['type'] => {
    if (theme === 'tavern' || theme === 'village') return 'hub'
    if (theme === 'crypt' || theme === 'temple' || theme === 'ruins' || theme === 'volcano') return 'dungeon'
    if (theme === 'astral') return 'astral'
    return 'wilds'
  }

  // Build complete list of waypoints strictly from non-camp regions visited on this adventure,
  // maintaining consistent first-visited chronological order.
  const allWaypoints: Waypoint[] = []
  const seenNames = new Set<string>()

  const isCampWaypoint = (sc?: SceneBlueprint | null, name?: string) =>
    isCampScene(sc, name, gameState) || isPlaceholderSceneName(name || sc?.name)

  const findRetainedByName = (normName: string): SceneBlueprint | undefined => {
    if (!gameState.scenes) return undefined
    const direct = gameState.scenes[normName]
    if (direct && !isCampWaypoint(direct, direct.name)) return direct
    return Object.values(gameState.scenes).find(
      (s) => s && !isCampWaypoint(s, s.name) && s.name.toLowerCase().trim() === normName
    )
  }

  const buildWaypointForScene = (sc: SceneBlueprint | undefined, fallbackName: string): Waypoint => {
    const norm = fallbackName.toLowerCase().trim()
    const isCurrentNonCamp = Boolean(
      currentScene &&
      !isCampWaypoint(currentScene, currentScene.name) &&
      currentScene.name.toLowerCase().trim() === norm
    )
    const activeSc = isCurrentNonCamp ? currentScene! : sc
    const resolvedTheme = activeSc?.theme
    const preset = KNOWN_WORLD_WAYPOINTS.find((p) => p.name.toLowerCase().trim() === norm)
    const nameStr = activeSc?.name || fallbackName
    return {
      id: activeSc?.id || preset?.id || `visited_${norm}`,
      theme: resolvedTheme || preset?.theme || 'ruins',
      name: nameStr,
      tagline: isCurrentNonCamp
        ? resolvedTheme === 'tavern' || resolvedTheme === 'village'
          ? 'Current Settlement Hub'
          : 'Current Active Realm'
        : resolvedTheme === 'tavern' || resolvedTheme === 'village'
        ? 'Retained Settlement Hub'
        : preset?.tagline || (activeSc ? 'Explored Realm' : 'Explored Frontier Realm'),
      description:
        activeSc?.description ||
        preset?.description ||
        (activeSc
          ? 'A previously visited realm preserved in your world atlas.'
          : 'A charted realm explored during your adventure.'),
      type: preset?.type || getWaypointType(resolvedTheme),
    }
  }

  // 1. Primary: visitedNames in first-visited chronological order
  for (const vName of visitedNames) {
    if (!vName) continue
    const lower = vName.toLowerCase().trim()
    if (seenNames.has(lower) || isCampWaypoint(undefined, vName)) continue
    const retainedScene = findRetainedByName(lower)
    if (retainedScene && isCampWaypoint(retainedScene, retainedScene.name)) continue
    seenNames.add(lower)
    allWaypoints.push(buildWaypointForScene(retainedScene, vName))
  }

  // 2. Fallback: any retained non-camp scenes in gameState.scenes not yet listed
  if (gameState.scenes) {
    for (const sc of Object.values(gameState.scenes)) {
      if (!sc || !sc.name || isCampWaypoint(sc, sc.name)) continue
      const lower = sc.name.toLowerCase().trim()
      if (seenNames.has(lower)) continue
      seenNames.add(lower)
      allWaypoints.push(buildWaypointForScene(sc, sc.name))
    }
  }

  // 3. Fallback: current active scene if non-camp and not yet listed
  if (currentScene && currentScene.name && !isCampWaypoint(currentScene, currentScene.name)) {
    const lower = currentScene.name.toLowerCase().trim()
    if (!seenNames.has(lower)) {
      seenNames.add(lower)
      allWaypoints.push(buildWaypointForScene(currentScene, currentScene.name))
    }
  }

  const filteredWaypoints = allWaypoints.filter((w) => {
    if (filterType === 'hub') return w.type === 'hub'
    if (filterType === 'dungeon') return w.type === 'dungeon' || w.type === 'sacred'
    if (filterType === 'wilds') return w.type === 'wilds' || w.type === 'astral'
    return true
  })

  const handleFastTravel = (w: Waypoint) => {
    if (isCombatActive) return
    soundFX.playClick()
    onTravelToScene(w.theme, w.name, w.description)
    onClose()
  }

  return (
    <div
      className="fantasy-modal-backdrop"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 250,
        padding: '16px',
        boxSizing: 'border-box',
      }}
      onClick={onClose}
    >
      <div
        className="fantasy-modal"
        style={{
          maxWidth: '860px',
          width: '95%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(180deg, rgba(14, 18, 28, 0.98) 0%, rgba(8, 10, 16, 0.99) 100%)',
          border: '1.5px solid var(--border-gold)',
          boxShadow: '0 12px 40px rgba(0, 0, 0, 0.85), 0 0 25px rgba(212, 175, 55, 0.2)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '14px 20px',
            borderBottom: '1px solid rgba(212, 175, 55, 0.25)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '24px' }}>🗺️</span>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-title)',
                  fontSize: '18px',
                  color: 'var(--text-gold)',
                  letterSpacing: '1px',
                }}
              >
                REALM ATLAS & WORLD MAP
              </h2>
              <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                Fast travel between discovered regions and return to camp.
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
              color: '#94a3b8',
              fontSize: '20px',
              cursor: 'pointer',
              padding: '4px 8px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Compact Camp Sanctuary Bar */}
          <div
            style={{
              padding: '10px 14px',
              background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15) 0%, rgba(30, 20, 10, 0.8) 100%)',
              border: '1.5px solid #f59e0b',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
              flexWrap: 'wrap',
              boxShadow: '0 0 15px rgba(245, 158, 11, 0.15)',
            }}
          >
            <div style={{ flex: '1 1 320px', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '10px', textTransform: 'uppercase', color: '#fcd34d', fontWeight: 'bold', letterSpacing: '0.8px' }}>
                  ⛺ Party Sanctuary
                </span>
                <span style={{ fontSize: '10px', color: '#fde68a', background: 'rgba(245, 158, 11, 0.18)', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '1px 6px', borderRadius: '4px' }}>
                  Long Rest Hub
                </span>
              </div>
              <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#fef3c7', marginTop: '2px' }}>
                The Campfire Haven
              </div>
              <div style={{ fontSize: '11px', color: '#fed7aa', lineHeight: '1.35', marginTop: '2px' }}>
                Talk to companions, recover HP and spell slots, and take a full Long Rest.
              </div>
            </div>

            <button
              onClick={() => {
                soundFX.playClick()
                onGoToCamp()
                onClose()
              }}
              disabled={isCombatActive}
              className="fantasy-button"
              style={{
                padding: '7px 14px',
                fontSize: '12px',
                fontWeight: 'bold',
                borderColor: '#f59e0b',
                color: '#fff',
                background: 'linear-gradient(180deg, #b45309 0%, #78350f 100%)',
                cursor: isCombatActive ? 'not-allowed' : 'pointer',
                opacity: isCombatActive ? 0.5 : 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              title={isCombatActive ? 'Cannot travel to camp during active combat!' : 'Enter camp to rest and speak with companions'}
            >
              <span>🔥</span>
              <span>Enter Camp / Long Rest</span>
            </button>
          </div>

          {/* Explored Regions & Fast Travel */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-gold)', letterSpacing: '0.5px' }}>
                🗺️ EXPLORED REGIONS ON THIS ADVENTURE ({filteredWaypoints.length})
              </div>

              {/* Filter Pills */}
              <div style={{ display: 'flex', gap: '4px' }}>
                {(['all', 'hub', 'dungeon', 'wilds'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      soundFX.playClick()
                      setFilterType(t)
                    }}
                    style={{
                      background: filterType === t
                        ? 'linear-gradient(180deg, rgba(212, 175, 55, 0.32) 0%, rgba(161, 98, 7, 0.48) 100%)'
                        : 'rgba(255, 255, 255, 0.05)',
                      color: filterType === t ? '#fef08a' : '#94a3b8',
                      border: filterType === t
                        ? '1px solid var(--border-gold-bright)'
                        : '1px solid rgba(212, 175, 55, 0.3)',
                      boxShadow: filterType === t ? '0 0 8px rgba(212, 175, 55, 0.28)' : 'none',
                      borderRadius: '3px',
                      padding: '2px 8px',
                      fontSize: '10px',
                      fontWeight: 'bold',
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                    }}
                  >
                    {t === 'all' ? `All (${allWaypoints.length})` : t === 'hub' ? 'Hubs' : t === 'dungeon' ? 'Dungeons' : 'Wilds'}
                  </button>
                ))}
              </div>
            </div>

            {/* Grid of Explored Waypoints */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
                gap: '10px',
              }}
            >
              {filteredWaypoints.map((w) => {
                const isCurrent = w.name.toLowerCase() === curName.toLowerCase()
                const isRetained = Boolean(
                  gameState.scenes?.[w.name.toLowerCase().trim()] ||
                  Object.values(gameState.scenes || {}).some(
                    (s) => s.name.toLowerCase().trim() === w.name.toLowerCase().trim()
                  )
                )
                const summary = findZoneSummary(w.id, w.name)

                return (
                  <div
                    key={w.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '6px',
                      background: isCurrent
                        ? 'rgba(34, 197, 94, 0.12)'
                        : isRetained
                        ? 'rgba(28, 22, 38, 0.9)'
                        : 'rgba(20, 24, 34, 0.85)',
                      border: isCurrent
                        ? '1.5px solid #22c55e'
                        : isRetained
                        ? '1px solid rgba(212, 175, 55, 0.6)'
                        : '1px solid rgba(212, 175, 55, 0.35)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '6px',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '18px' }}>{THEME_ICONS[w.theme] || '🗺️'}</span>
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                          {(summary?.visitCount || 0) > 0 && (
                            <span style={{ fontSize: '9px', background: 'rgba(255, 255, 255, 0.08)', color: '#cbd5e1', padding: '1px 5px', borderRadius: '3px', fontWeight: 600 }}>
                              Visited {summary!.visitCount}x
                            </span>
                          )}
                          {isCurrent ? (
                            <span style={{ fontSize: '9px', background: '#22c55e', color: '#000', padding: '1px 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                              YOU ARE HERE
                            </span>
                          ) : isRetained ? (
                            <span style={{ fontSize: '9px', background: 'rgba(212, 175, 55, 0.25)', color: '#fbbf24', border: '1px solid rgba(212, 175, 55, 0.5)', padding: '1px 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                              🏰 EXPLORED
                            </span>
                          ) : (
                            <span style={{ fontSize: '9px', background: 'rgba(212, 175, 55, 0.25)', color: '#fbbf24', padding: '1px 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                              VISITED
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ fontSize: '13px', fontWeight: 'bold', color: isCurrent ? '#86efac' : '#fff', marginTop: '4px' }}>
                        {w.name}
                      </div>
                      <div style={{ fontSize: '10px', color: '#94a3b8', fontStyle: 'italic' }}>
                        {w.tagline}
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#cbd5e1', marginTop: '4px', lineHeight: '1.3' }}>
                        {w.description}
                      </div>
                      {renderZoneChronicle(summary, `wp_${w.id}`)}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleFastTravel(w)}
                      disabled={isCurrent || isCombatActive}
                      className="fantasy-button"
                      style={{
                        marginTop: '4px',
                        padding: '4px 8px',
                        fontSize: '11px',
                        fontWeight: 'bold',
                        color: isCurrent ? '#94a3b8' : '#fff',
                        borderColor: isCurrent ? 'transparent' : 'var(--border-gold)',
                        background: isCurrent ? 'rgba(255,255,255,0.05)' : undefined,
                        cursor: isCurrent || isCombatActive ? 'default' : 'pointer',
                        opacity: isCurrent ? 0.6 : isCombatActive ? 0.5 : 1,
                      }}
                      title={isCurrent ? 'You are currently here' : isCombatActive ? 'Cannot fast-travel in combat!' : isRetained ? 'Return to this explored realm' : 'Fast travel party to this location'}
                    >
                      {isCurrent ? '✓ Current Location' : isRetained ? '🚶 Return to Realm' : '🚶 Fast Travel'}
                    </button>
                  </div>
                )
              })}

              {allWaypoints.length <= 1 && (
                <div
                  style={{
                    gridColumn: '1 / -1',
                    padding: '14px 18px',
                    background: 'rgba(212, 175, 55, 0.04)',
                    border: '1px dashed rgba(212, 175, 55, 0.3)',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    marginTop: '4px',
                  }}
                >
                  <span style={{ fontSize: '24px' }}>🧭</span>
                  <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.5' }}>
                    <strong style={{ color: 'var(--text-gold)' }}>Uncharted Frontiers:</strong> You are currently at your starting location. As your party journeys forward into new corridors and travels with the DM, every discovered region will be permanently charted here for instant fast travel!
                  </div>
                </div>
              )}

              {filteredWaypoints.length === 0 && allWaypoints.length > 0 && (
                <div
                  style={{
                    gridColumn: '1 / -1',
                    padding: '16px',
                    textAlign: 'center',
                    color: '#94a3b8',
                    fontSize: '12px',
                    fontStyle: 'italic',
                  }}
                >
                  No explored regions matching this category yet.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '10px 20px',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'rgba(10, 12, 18, 0.95)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
            Tip: Fast-traveling outside combat allows instant transit without random ambush penalties.
          </div>
          <button
            onClick={() => {
              soundFX.playClick()
              onClose()
            }}
            className="fantasy-button"
            style={{ padding: '6px 16px', fontSize: '12px' }}
          >
            Close Map
          </button>
        </div>
      </div>
    </div>
  )
}

