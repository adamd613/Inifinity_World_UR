import React, { useState, useMemo } from 'react'
import {
  ARCHETYPES,
  defaultAppearanceFor,
  applyZoneCosmeticTheme,
  resolveArmorThemeForScene,
  RACES,
  TRAITS,
  isTraitAllowed,
  getAvailableTraits,
  generateHeroName,
  generateHeroNameSuggestions,
} from '../../shared/rules'
import { detectThemeFromPrompt } from '../../shared/sceneBuilder'
import { extractProtagonistNameFromPremise } from '../../shared/creativeSparks'
import { ORIGINS } from '../../shared/origins'
import type {
  Attributes,
  Appearance,
  ArchetypeId,
  ArmorTheme,
  BackStyle,
  RaceId,
  Attribute,
  BodyFrame,
  BodyType,
  FacialHairStyle,
  HeadgearType,
  WeaponStyle,
  HairStyle,
} from '../../shared/types'
import { ATTRIBUTES } from '../../shared/types'
import { attrMod, signed } from '../../shared/dice'
import { soundFX } from '../audio/SoundFX'
import { saveCharacter, type SavedCharacter } from '../utils/saveManager'
import { CharacterVaultModal } from './CharacterVaultModal'
import { HeroStudio3D } from './HeroStudio3D'

interface CharacterCreatorProps {
  onComplete: (character: any) => void
  onCancel: () => void
  premisePreset?: {
    title?: string
    text?: string
    theme?: string
    protagonistName?: string
  }
}

type CreatorTab = 'class' | 'race' | 'origin' | 'traits' | 'attributes' | 'appearance'

const CREATOR_TAB_ORDER: CreatorTab[] = ['class', 'race', 'origin', 'traits', 'attributes', 'appearance']

const ATTRIBUTE_LABELS: Record<Attribute, { name: string; icon: string; desc: string }> = {
  might: { name: 'Might', icon: '💪', desc: 'Melee weapon attacks, physical damage, and athletic power.' },
  agility: { name: 'Agility', icon: '🏃', desc: 'Ranged attacks, finesse weapons, reflex saves, and movement.' },
  resilience: { name: 'Resilience', icon: '🛡️', desc: 'Physical endurance, poison resistance, and bonus Hit Points.' },
  intellect: { name: 'Intellect', icon: '🧠', desc: 'Arcane spellcasting, spell damage, and magical lore.' },
  awareness: { name: 'Awareness', icon: '👁️', desc: 'Divine spells, healing magnitude, perception, and insight.' },
  presence: { name: 'Presence', icon: '👑', desc: 'Charisma, speechcraft, warlock/bard magic, and willpower.' },
}

export const CharacterCreator: React.FC<CharacterCreatorProps> = ({ onComplete, onCancel, premisePreset }) => {
  const [activeTab, setActiveTab] = useState<CreatorTab>('class')
  const [showVaultModal, setShowVaultModal] = useState(false)

  // Detect starting campaign zone theme so armor & helmet automatically match the starting environment
  const startingSceneTheme = useMemo(() => {
    const raw = premisePreset?.theme
    if (raw && raw !== 'premise_driven' && raw !== 'auto') return raw
    return detectThemeFromPrompt(premisePreset?.text || '', premisePreset?.title || '', 'ruins')
  }, [premisePreset])

  const startingArmorTheme = useMemo<ArmorTheme>(
    () => resolveArmorThemeForScene(startingSceneTheme, premisePreset?.text),
    [startingSceneTheme, premisePreset?.text]
  )

  const premiseProtagonistName = useMemo(
    () => extractProtagonistNameFromPremise(premisePreset?.text, premisePreset?.protagonistName),
    [premisePreset?.text, premisePreset?.protagonistName]
  )

  // Identity
  const [archetypeId, setArchetypeId] = useState<ArchetypeId>('vanguard')
  const [raceId, setRaceId] = useState<RaceId>('human')
  const [name, setName] = useState<string>(() => premiseProtagonistName || generateHeroName('human', 'vanguard'))
  const [isNameManuallyEdited, setIsNameManuallyEdited] = useState(() => Boolean(premiseProtagonistName))
  const [nameSuggestions, setNameSuggestions] = useState<string[]>(() =>
    generateHeroNameSuggestions(3, 'human', 'vanguard')
  )
  const [pronouns, setPronouns] = useState('they/them')
  const [originId, setOriginId] = useState('exiled_noble')
  const [bio, setBio] = useState('A disgraced heir seeking redemption in the uncharted rifts.')

  const handleRollRandomName = (targetRace = raceId, targetArchetype = archetypeId) => {
    soundFX.playDiceRoll()
    const g = pronouns.toLowerCase().includes('she') ? 'female' : pronouns.toLowerCase().includes('he') ? 'male' : 'any'
    const newName = generateHeroName(targetRace, targetArchetype, g)
    setName(newName)
    setIsNameManuallyEdited(false)
    setNameSuggestions(generateHeroNameSuggestions(3, targetRace, targetArchetype, g))
  }

  const refreshNameSuggestions = (targetRace = raceId, targetArchetype = archetypeId) => {
    soundFX.playClick()
    const g = pronouns.toLowerCase().includes('she') ? 'female' : pronouns.toLowerCase().includes('he') ? 'male' : 'any'
    setNameSuggestions(generateHeroNameSuggestions(3, targetRace, targetArchetype, g))
  }

  // Traits
  const [selectedTraits, setSelectedTraits] = useState<string[]>(['tenacious_spirit', 'shield_bastion'])
  const [traitFilter, setTraitFilter] = useState<'all' | 'class' | 'race' | 'universal'>('all')

  // Attribute allocation (base points before racial bonus)
  const arch = ARCHETYPES[archetypeId]
  const race = RACES[raceId]
  const [attrs, setAttrs] = useState<Attributes>({ ...arch.attributes })
  const [pointsLeft, setPointsLeft] = useState(4)

  // Appearance (automatically matched to the starting zone theme!)
  const [appearance, setAppearance] = useState<Appearance>(() =>
    defaultAppearanceFor('vanguard', startingSceneTheme, premisePreset?.text)
  )

  // Max traits allowed (Humans get 3 due to Human Versatility, others get 2)
  const maxTraits = raceId === 'human' ? 3 : 2

  // Keep traits valid when class or race changes
  const handleArchetypeChange = (id: ArchetypeId) => {
    soundFX.playClick()
    setArchetypeId(id)
    const newArch = ARCHETYPES[id]
    setAttrs({ ...newArch.attributes })
    setPointsLeft(4)
    setAppearance(defaultAppearanceFor(id, startingSceneTheme, premisePreset?.text))

    // Prune invalid class traits
    setSelectedTraits((prev) =>
      prev.filter((tId) => isTraitAllowed(tId, raceId, id).allowed)
    )

    if (!isNameManuallyEdited) {
      setName(generateHeroName(raceId, id))
    }
    setNameSuggestions(generateHeroNameSuggestions(3, raceId, id))
  }

  const handleRaceChange = (id: RaceId) => {
    soundFX.playClick()
    setRaceId(id)

    // Suggest default appearance elements based on race
    if (id === 'tiefling') {
      setAppearance((prev) => ({ ...prev, headgear: 'horns', skin: '#831843' }))
    } else if (id === 'dragonborn') {
      setAppearance((prev) => ({ ...prev, headgear: 'horns', skin: '#b45309' }))
    } else if (id === 'dwarf') {
      setAppearance((prev) => ({ ...prev, bodyType: 'bulky', skin: '#d97706' }))
    } else if (id === 'elf') {
      setAppearance((prev) => ({ ...prev, bodyType: 'slender', skin: '#fef08a' }))
    } else if (id === 'orc') {
      setAppearance((prev) => ({ ...prev, bodyType: 'muscular', skin: '#4d7c0f' }))
    }

    // Prune invalid race traits
    setSelectedTraits((prev) =>
      prev.filter((tId) => isTraitAllowed(tId, id, archetypeId).allowed)
    )

    if (!isNameManuallyEdited) {
      setName(generateHeroName(id, archetypeId))
    }
    setNameSuggestions(generateHeroNameSuggestions(3, id, archetypeId))
  }

  const handleToggleTrait = (traitId: string) => {
    soundFX.playClick()
    if (selectedTraits.includes(traitId)) {
      setSelectedTraits(selectedTraits.filter((id) => id !== traitId))
    } else {
      if (selectedTraits.length >= maxTraits) {
        // Replace oldest
        setSelectedTraits([...selectedTraits.slice(1), traitId])
      } else {
        setSelectedTraits([...selectedTraits, traitId])
      }
    }
  }

  const adjustAttr = (attr: Attribute, delta: number) => {
    if (delta > 0 && pointsLeft <= 0) return
    const cur = attrs[attr]
    if (cur + delta < 8 || cur + delta > 18) return
    soundFX.playClick()
    setAttrs({ ...attrs, [attr]: cur + delta })
    setPointsLeft(pointsLeft - delta)
  }

  // Final calculated attributes including racial stat bonuses
  const finalAttributes = useMemo(() => {
    const res: Attributes = { ...attrs }
    if (race.statBonuses) {
      for (const [k, v] of Object.entries(race.statBonuses)) {
        if (v && res[k as Attribute] !== undefined) {
          res[k as Attribute] += v
        }
      }
    }
    return res
  }, [attrs, race])

  const selectedOrigin = ORIGINS.find((o) => o.id === originId) || ORIGINS[0]

  const handleRollRandomHero = () => {
    soundFX.playDiceRoll()
    const classKeys = Object.keys(ARCHETYPES) as ArchetypeId[]
    const raceKeys = Object.keys(RACES) as RaceId[]
    const randomClass = classKeys[Math.floor(Math.random() * classKeys.length)]
    const randomRace = raceKeys[Math.floor(Math.random() * raceKeys.length)]
    const randomOrigin = ORIGINS[Math.floor(Math.random() * ORIGINS.length)]
    const randomName = generateHeroName(randomRace, randomClass)

    setName(randomName)
    setIsNameManuallyEdited(false)
    setNameSuggestions(generateHeroNameSuggestions(3, randomRace, randomClass))
    setArchetypeId(randomClass)
    setRaceId(randomRace)
    setOriginId(randomOrigin.id)
    const newArch = ARCHETYPES[randomClass]
    setAttrs({ ...newArch.attributes })
    setPointsLeft(0)
    setAppearance(defaultAppearanceFor(randomClass, startingSceneTheme, premisePreset?.text))

    // Select suitable traits
    const avail = getAvailableTraits(randomRace, randomClass)
    const shuffled = [...avail].sort(() => Math.random() - 0.5)
    setSelectedTraits(shuffled.slice(0, randomRace === 'human' ? 3 : 2).map((t) => t.id))
  }

  const handleLoadFromVault = (saved: SavedCharacter) => {
    soundFX.playClick()
    setName(saved.name)
    setIsNameManuallyEdited(true)
    if (saved.pronouns) setPronouns(saved.pronouns)
    setArchetypeId(saved.archetype)
    setRaceId(saved.race)
    setOriginId(saved.origin)
    setSelectedTraits(saved.traits || [])
    if (saved.appearance) setAppearance(saved.appearance)
    if (saved.bio) setBio(saved.bio)

    if (saved.attributes) {
      const r = RACES[saved.race]
      const base: Attributes = { ...saved.attributes }
      if (r) {
        for (const [attr, bonus] of Object.entries(r.statBonuses)) {
          if (bonus && (base as any)[attr]) {
            (base as any)[attr] = Math.max(8, (base as any)[attr] - bonus)
          }
        }
      }
      setAttrs(base)
    }
  }

  const handleFinish = () => {
    soundFX.playCriticalHit()
    const finalChar = {
      id: `hero_${Date.now().toString(36)}`,
      name: name.trim() || 'Hero',
      pronouns,
      archetype: archetypeId,
      race: raceId,
      raceName: race.name,
      origin: originId,
      traits: selectedTraits,
      attributes: finalAttributes,
      appearance,
      bio,
      color: appearance.cloth,
    }
    // Save to browser character vault for future playthroughs
    saveCharacter(finalChar)
    onComplete(finalChar)
  }

  const armorThemes: { id: ArmorTheme; label: string; icon: string; desc: string }[] = [
    { id: 'medieval', label: 'Medieval Chivalry', icon: '🏰', desc: 'Castles, Plains, Taverns & Dungeons' },
    { id: 'wilderness', label: 'Frontier & Wilds', icon: '🌲', desc: 'Forests, Mountains, Deserts & Seas' },
    { id: 'celestial', label: 'Celestial & Sanctum', icon: '✨', desc: 'Temples, Sky Realms & High Courts' },
    { id: 'steampunk', label: 'Clockwork Brass', icon: '⚙️', desc: 'Steampunk Foundries & Airships' },
    { id: 'scifi', label: 'Cyber-Void Sci-Fi', icon: '🚀', desc: 'Cyberpunk Grids & Starships' },
  ]

  const bodyFrames: { id: BodyFrame; label: string; pronouns: string; icon: string }[] = [
    { id: 'feminine', label: 'Feminine', pronouns: 'she/her', icon: '♀️' },
    { id: 'masculine', label: 'Masculine', pronouns: 'he/him', icon: '♂️' },
    { id: 'androgynous', label: 'Androgynous', pronouns: 'they/them', icon: '⚧️' },
  ]

  const bodyTypes: { id: BodyType; label: string; icon: string }[] = [
    { id: 'bulky', label: 'Bulky', icon: '🛡️' },
    { id: 'muscular', label: 'Muscular', icon: '💪' },
    { id: 'slender', label: 'Slender', icon: '🗡️' },
    { id: 'robed', label: 'Robed', icon: '🔮' },
    { id: 'average', label: 'Average', icon: '🏹' },
  ]

  const headgears: { id: HeadgearType; label: string }[] = [
    { id: 'none', label: 'None' },
    { id: 'helm', label: 'Crusader Helm' },
    { id: 'winged_helm', label: 'Winged Helm' },
    { id: 'horned_helm', label: 'Horned Helm' },
    { id: 'scifi_visor', label: 'Sci-Fi Visor' },
    { id: 'brass_goggles', label: 'Brass Goggles' },
    { id: 'circlet', label: 'Royal Circlet' },
    { id: 'hood', label: 'Ranger Cowl' },
    { id: 'wizard_hat', label: 'Archmage Hat' },
    { id: 'antler_crown', label: 'Antler Crown' },
    { id: 'feather_beret', label: 'Plumed Beret' },
    { id: 'tricorn', label: 'Corsair Tricorn' },
    { id: 'halo', label: 'Radiant Halo' },
    { id: 'horns', label: 'War Horns' },
  ]

  const backStyles: { id: BackStyle; label: string; icon: string }[] = [
    { id: 'auto', label: 'Auto (Class)', icon: '✨' },
    { id: 'none', label: 'None', icon: '🚫' },
    { id: 'cape', label: 'Heraldic Cape', icon: '🧣' },
    { id: 'backpack', label: 'Travel Pack', icon: '🎒' },
    { id: 'wings', label: 'Seraph Wings', icon: '🪽' },
    { id: 'thruster', label: 'Tech Thruster', icon: '🚀' },
  ]

  const weapons: { id: WeaponStyle; label: string; icon: string }[] = [
    { id: 'sword_shield', label: 'Sword & Shield', icon: '⚔️' },
    { id: 'dual_daggers', label: 'Dual Daggers', icon: '🔪' },
    { id: 'staff', label: 'Arcane Staff', icon: '🪄' },
    { id: 'bow', label: 'Recurve Bow', icon: '🏹' },
    { id: 'greatsword', label: 'Greatsword', icon: '🗡️' },
    { id: 'unarmed', label: 'Unarmed / Ki Fist', icon: '👊' },
    { id: 'wand_orb', label: 'Wand & Orb', icon: '🔮' },
  ]

  const hairStyles: { id: HairStyle; label: string }[] = [
    { id: 'short', label: 'Short' },
    { id: 'long', label: 'Long Flowing' },
    { id: 'wavy', label: 'Wavy' },
    { id: 'braided', label: 'Braided Plait' },
    { id: 'ponytail', label: 'Ponytail' },
    { id: 'bob', label: 'Sleek Bob' },
    { id: 'twin_braids', label: 'Twin Braids' },
    { id: 'topknot', label: 'Topknot' },
    { id: 'swept', label: 'Swept Back' },
    { id: 'curls', label: 'Curly Crown' },
    { id: 'mohawk', label: 'Mohawk' },
    { id: 'bald', label: 'Bald' },
  ]

  const facialHairStyles: { id: FacialHairStyle; label: string }[] = [
    { id: 'none', label: 'Clean Shaven' },
    { id: 'stubble', label: 'Stubble' },
    { id: 'short_beard', label: 'Short Beard' },
    { id: 'full_beard', label: 'Full Beard' },
    { id: 'braided_beard', label: 'Braided Beard' },
    { id: 'goatee', label: 'Goatee' },
  ]

  const eyeColors = ['#3b82f6', '#10b981', '#d97706', '#a855f7', '#dc2626', '#94a3b8']

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: 'radial-gradient(circle at 50% 15%, #182238 0%, #080b12 85%)',
        display: 'flex',
        flexDirection: 'column',
        padding: '20px 24px',
        overflowY: 'auto',
        position: 'relative',
        color: '#f8fafc',
      }}
    >
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
          borderBottom: '1px solid var(--border-gold)',
          paddingBottom: '12px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 className="gold-title" style={{ fontSize: '28px', margin: 0 }}>
              Hero Creation Studio
            </h1>
            <span
              style={{
                fontSize: '11px',
                padding: '3px 8px',
                borderRadius: '12px',
                background: 'rgba(212, 175, 55, 0.2)',
                border: '1px solid var(--border-gold)',
                color: '#fbbf24',
                fontWeight: 'bold',
              }}
            >
              INFINITY EDITION
            </span>
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '3px' }}>
            Choose your class archetype, lineage race, tactical background, traits, point-buy attributes, and custom miniature.
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => {
              soundFX.playClick()
              setShowVaultModal(true)
            }}
            className="fantasy-button"
            title="Browse or load previously saved heroes from your Character Vault"
            style={{ padding: '8px 14px', fontSize: '12px' }}
          >
            👥 Hero Vault
          </button>
          <button
            onClick={handleRollRandomHero}
            className="fantasy-button"
            title="Roll random synergistic character"
            style={{ padding: '8px 14px', fontSize: '12px' }}
          >
            🎲 Quick Random Hero
          </button>
          <button onClick={onCancel} className="fantasy-button" style={{ padding: '8px 16px' }}>
            ✕ Back to Menu
          </button>
        </div>
      </div>

      {/* Adventure Premise Banner */}
      {premisePreset?.text?.trim() && (
        <div
          className="fantasy-panel"
          style={{
            marginBottom: '14px',
            padding: '12px 16px',
            borderRadius: '10px',
            background: 'linear-gradient(135deg, rgba(28, 22, 14, 0.85), rgba(16, 13, 18, 0.9))',
            border: '1px solid rgba(212, 175, 55, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: '1 1 360px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '1.2px', color: 'var(--text-gold)', fontWeight: 700 }}>
                ✨ Adventure Premise
              </span>
              {premisePreset.title?.trim() && (
                <span style={{ fontSize: '12px', color: '#f8fafc', fontWeight: 600 }}>
                  — {premisePreset.title}
                </span>
              )}
            </div>
            <div
              style={{
                fontSize: '12.5px',
                color: '#cbd5e1',
                fontStyle: 'italic',
                lineHeight: 1.45,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              “{premisePreset.text.trim()}”
            </div>
          </div>
          <div
            style={{
              padding: '6px 10px',
              borderRadius: '999px',
              background: 'rgba(192, 132, 252, 0.12)',
              border: '1px solid rgba(192, 132, 252, 0.28)',
              fontSize: '11px',
              color: '#e9d5ff',
              whiteSpace: 'nowrap',
            }}
          >
            🎲 DM Auto-Matches Starting Gear &amp; Realm
          </div>
        </div>
      )}

      {/* Navigation Tabs Bar */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          marginBottom: '18px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          paddingBottom: '8px',
          overflowX: 'auto',
        }}
      >
        {[
          { id: 'class', label: '1. Class Archetype', icon: '⚔️', count: Object.keys(ARCHETYPES).length },
          { id: 'race', label: '2. Lineage & Race', icon: '🧝', count: Object.keys(RACES).length },
          { id: 'origin', label: '3. Identity & Origin', icon: '📜' },
          { id: 'traits', label: '4. Traits & Talents', icon: '✨', count: `${selectedTraits.length}/${maxTraits}` },
          { id: 'attributes', label: '5. Attributes (Point Buy)', icon: '💪', count: `${pointsLeft} pts` },
          { id: 'appearance', label: '6. Appearance & Miniature', icon: '🎨' },
        ].map((t) => {
          const isSelected = activeTab === t.id
          return (
            <button
              key={t.id}
              onClick={() => {
                soundFX.playClick()
                setActiveTab(t.id as CreatorTab)
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '6px',
                fontSize: '13px',
                fontWeight: 'bold',
                cursor: 'pointer',
                background: isSelected ? 'rgba(212, 175, 55, 0.25)' : 'rgba(0, 0, 0, 0.35)',
                border: isSelected ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255, 255, 255, 0.1)',
                color: isSelected ? '#fbbf24' : '#94a3b8',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{t.icon}</span>
              <span>{t.label}</span>
              {t.count !== undefined && (
                <span
                  style={{
                    fontSize: '10px',
                    padding: '1px 6px',
                    borderRadius: '8px',
                    background: isSelected ? 'rgba(251, 191, 36, 0.3)' : 'rgba(255,255,255,0.08)',
                    color: isSelected ? '#fff' : '#64748b',
                  }}
                >
                  {t.count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Main Studio Viewport Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: '20px', flex: 1, minHeight: '480px' }}>
        {/* Left Column: Active Step Content */}
        <div
          className="fantasy-panel filigree"
          style={{
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            overflowY: 'auto',
            maxHeight: '74vh',
          }}
        >
          {/* TAB 1: CLASS ARCHETYPE */}
          {activeTab === 'class' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <h3 className="gold-title" style={{ fontSize: '18px', margin: 0 }}>
                  Choose Your Class Archetype
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Selected: <strong style={{ color: arch.color }}>{arch.name}</strong>
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '18px' }}>
                {(Object.keys(ARCHETYPES) as ArchetypeId[]).map((aid) => {
                  const a = ARCHETYPES[aid]
                  const isSelected = archetypeId === aid
                  return (
                    <div
                      key={aid}
                      onClick={() => handleArchetypeChange(aid)}
                      style={{
                        padding: '12px',
                        borderRadius: '6px',
                        border: `1.5px solid ${isSelected ? a.color : 'rgba(255,255,255,0.1)'}`,
                        background: isSelected ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.3)',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        boxShadow: isSelected ? `0 0 16px ${a.color}66` : 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 'bold', color: a.color, fontSize: '15px' }}>{a.name}</span>
                          <span style={{ fontSize: '11px', color: '#94a3b8' }}>HP {a.baseHp}</span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px', lineHeight: 1.3 }}>
                          {a.tagline}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '10px', fontSize: '10px', color: '#cbd5e1' }}>
                        <span>🛡️ DEF {a.defense}</span>
                        <span>👟 {a.speed * 5}ft</span>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Class Detail Showcase */}
              <div
                style={{
                  background: 'rgba(0,0,0,0.35)',
                  border: `1px solid ${arch.color}55`,
                  borderRadius: '6px',
                  padding: '16px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ margin: 0, color: arch.color, fontSize: '16px' }}>
                    {arch.name} Combat Features & Starting Abilities
                  </h4>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Primary: {arch.id === 'vanguard' ? 'Might & Resilience' : arch.id === 'shadowblade' || arch.id === 'ranger' ? 'Agility & Awareness' : arch.id === 'arcanist' ? 'Intellect' : arch.id === 'warden' ? 'Awareness & Might' : arch.id === 'bard' || arch.id === 'warlock' ? 'Presence' : 'Agility & Awareness'}
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                  {arch.abilities.map((abId) => (
                    <span
                      key={abId}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '4px',
                        background: 'rgba(212, 175, 55, 0.15)',
                        border: '1px solid rgba(212, 175, 55, 0.35)',
                        fontSize: '11.5px',
                        color: '#fbbf24',
                        fontWeight: 'bold',
                      }}
                    >
                      ⚔️ {abId.replace(/_/g, ' ').toUpperCase()}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LINEAGE & RACE */}
          {activeTab === 'race' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <h3 className="gold-title" style={{ fontSize: '18px', margin: 0 }}>
                  Select Your Lineage & Race
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Selected: <strong style={{ color: '#fbbf24' }}>{race.name}</strong>
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '18px' }}>
                {(Object.keys(RACES) as RaceId[]).map((rid) => {
                  const r = RACES[rid]
                  const isSelected = raceId === rid
                  return (
                    <div
                      key={rid}
                      onClick={() => handleRaceChange(rid)}
                      style={{
                        padding: '12px',
                        borderRadius: '6px',
                        border: isSelected ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.1)',
                        background: isSelected ? 'rgba(212, 175, 55, 0.18)' : 'rgba(0,0,0,0.3)',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        boxShadow: isSelected ? '0 0 16px rgba(212, 175, 55, 0.4)' : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '18px' }}>{r.icon}</span>
                          <span style={{ fontWeight: 'bold', color: isSelected ? '#fbbf24' : '#fff', fontSize: '15px' }}>
                            {r.name}
                          </span>
                        </div>
                        <span style={{ fontSize: '9px', padding: '1px 5px', borderRadius: '3px', background: 'rgba(255,255,255,0.08)', color: r.physical.scale.height < 1 ? '#38bdf8' : r.physical.scale.height > 1 ? '#f59e0b' : '#94a3b8' }}>
                          {r.physical.typicalHeight}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '6px', lineHeight: 1.3 }}>
                        {r.tagline}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Race Detail Showcase */}
              <div
                style={{
                  background: 'rgba(0,0,0,0.35)',
                  border: '1px solid var(--border-gold)',
                  borderRadius: '6px',
                  padding: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '20px' }}>{race.icon}</span>
                  <h4 style={{ margin: 0, color: 'var(--text-gold)', fontSize: '16px' }}>
                    {race.name} Racial Heritage & Traits
                  </h4>
                </div>
                <div style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '6px', lineHeight: 1.4 }}>
                  {race.lore}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '12px' }}>
                  <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '4px' }}>
                    <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold' }}>STAT BONUSES</div>
                    <div style={{ fontSize: '12px', color: '#6ee7b7', marginTop: '3px' }}>
                      {Object.entries(race.statBonuses)
                        .map(([k, v]) => `+${v} ${k.toUpperCase()}`)
                        .join(' • ')}
                      {race.hpBonus > 0 && ` • +${race.hpBonus} HP`}
                      {race.defenseBonus > 0 && ` • +${race.defenseBonus} DEF`}
                      {race.speedBonus > 0 && ` • +${race.speedBonus * 5}ft SPD`}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '4px' }}>
                    <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold' }}>INHERENT PASSIVE</div>
                    <div style={{ fontSize: '12px', color: '#fff', marginTop: '3px' }}>
                      <strong>{race.passiveTrait}</strong>: {race.passiveDescription}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(212, 175, 55, 0.08)', border: '1px solid rgba(212, 175, 55, 0.25)', padding: '10px', borderRadius: '4px', gridColumn: 'span 2' }}>
                    <div style={{ fontSize: '11px', color: 'var(--text-gold)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span>📏</span>
                      <span>PHYSICAL TRAITS & STATURE</span>
                      <span style={{ marginLeft: 'auto', fontSize: '10px', background: 'rgba(212, 175, 55, 0.2)', padding: '1px 6px', borderRadius: '3px', color: '#fbbf24' }}>
                        {race.physical.sizeCategory.toUpperCase()} SIZE • {race.physical.typicalHeight}
                      </span>
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#e2e8f0', marginTop: '4px' }}>
                      {race.physical.buildDescription}
                    </div>
                    <div style={{ fontSize: '10.5px', color: '#94a3b8', marginTop: '4px' }}>
                      Tabletop Miniature Scale: <strong style={{ color: race.physical.scale.height < 1 ? '#38bdf8' : race.physical.scale.height > 1 ? '#f59e0b' : '#34d399' }}>{race.physical.scale.height}x Height</strong> • <strong>{race.physical.scale.width}x Width</strong>
                      {race.physical.scale.height <= 0.75 && ' (Diminutive Small Stature: fits through tight passages & receives smaller miniature profile)'}
                      {race.physical.scale.height >= 1.15 && ' (Towering Imposing Frame: commands presence on the battlefield)'}
                      {race.id === 'dwarf' && ' (Dense & Stocky: broad low center of gravity)'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: IDENTITY & ORIGIN */}
          {activeTab === 'origin' && (
            <div>
              <h3 className="gold-title" style={{ fontSize: '18px', marginBottom: '14px' }}>
                Identity & Background
              </h3>

              <div style={{ display: 'flex', gap: '14px', marginBottom: '16px' }}>
                <div style={{ flex: 2 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                      Hero Name
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRollRandomName()}
                      style={{
                        background: 'rgba(212,175,55,0.12)',
                        border: '1px solid var(--border-gold)',
                        color: 'var(--text-gold)',
                        borderRadius: '4px',
                        padding: '2px 8px',
                        fontSize: '11px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 'bold',
                      }}
                      title="Roll a randomized thematic name for this race & class"
                    >
                      🎲 Roll Name
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value)
                        setIsNameManuallyEdited(true)
                      }}
                      placeholder="Enter heroic name..."
                      style={{
                        flex: 1,
                        padding: '9px 12px',
                        background: 'rgba(0,0,0,0.45)',
                        border: '1px solid var(--border-gold)',
                        borderRadius: '4px',
                        color: '#fff',
                        fontSize: '14px',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleRollRandomName()}
                      style={{
                        background: 'var(--grad-gold)',
                        border: '1px solid var(--border-gold)',
                        color: '#1a1405',
                        borderRadius: '4px',
                        padding: '0 12px',
                        fontSize: '14px',
                        cursor: 'pointer',
                        fontWeight: 'bold',
                      }}
                      title="Roll new name"
                    >
                      🎲
                    </button>
                  </div>

                  {/* Name Suggestion Chips */}
                  <div style={{ display: 'flex', gap: '5px', marginTop: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Suggestions:</span>
                    {nameSuggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => {
                          soundFX.playClick()
                          setName(sug)
                          setIsNameManuallyEdited(false)
                        }}
                        style={{
                          background: name === sug ? 'rgba(212,175,55,0.25)' : 'rgba(255,255,255,0.06)',
                          border: name === sug ? '1px solid var(--border-gold)' : '1px solid rgba(255,255,255,0.12)',
                          color: name === sug ? 'var(--text-gold)' : '#cbd5e1',
                          borderRadius: '12px',
                          padding: '2px 8px',
                          fontSize: '10.5px',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {sug}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => refreshNameSuggestions()}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-gold)',
                        fontSize: '12px',
                        cursor: 'pointer',
                        padding: '0 4px',
                      }}
                      title="Roll 3 new name suggestions"
                    >
                      🔄
                    </button>
                  </div>
                </div>

                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    Pronouns
                  </label>
                  <input
                    type="text"
                    value={pronouns}
                    onChange={(e) => setPronouns(e.target.value)}
                    style={{
                      width: '100%',
                      marginTop: '4px',
                      padding: '9px 12px',
                      background: 'rgba(0,0,0,0.45)',
                      border: '1px solid var(--border-gold)',
                      borderRadius: '4px',
                      color: '#fff',
                    }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Tactical Origin
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '6px' }}>
                  {ORIGINS.map((o) => {
                    const isSelected = originId === o.id
                    return (
                      <div
                        key={o.id}
                        onClick={() => {
                          soundFX.playClick()
                          setOriginId(o.id)
                        }}
                        style={{
                          padding: '10px',
                          borderRadius: '6px',
                          border: isSelected ? '1.5px solid var(--border-gold-bright)' : '1px solid rgba(255,255,255,0.1)',
                          background: isSelected ? 'rgba(212, 175, 55, 0.2)' : 'rgba(0,0,0,0.3)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 'bold', fontSize: '13px', color: isSelected ? '#fbbf24' : '#fff' }}>
                          {o.icon} {o.name}
                        </div>
                        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px', lineHeight: 1.3 }}>
                          {o.description}
                        </div>
                        <div style={{ fontSize: '10px', color: '#fbbf24', marginTop: '6px' }}>
                          🎒 {o.startingItem.name}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Custom Hero Backstory (Fed directly into Gemini AI Game Master)
                </label>
                <textarea
                  rows={4}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell the AI DM about your hero's fears, sworn foes, secrets, or past oaths..."
                  style={{
                    width: '100%',
                    marginTop: '4px',
                    padding: '10px 12px',
                    background: 'rgba(0,0,0,0.45)',
                    border: '1px solid var(--border-gold)',
                    borderRadius: '4px',
                    color: '#fff',
                    fontFamily: 'var(--font-body)',
                    fontSize: '12px',
                    resize: 'none',
                  }}
                />
              </div>
            </div>
          )}

          {/* TAB 4: TRAITS & TALENTS */}
          {activeTab === 'traits' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <div>
                  <h3 className="gold-title" style={{ fontSize: '18px', margin: 0 }}>
                    Select Starting Traits & Talents
                  </h3>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Certain traits are exclusive to your class ({arch.name}) or lineage ({race.name}).
                  </div>
                </div>
                <div style={{ fontSize: '13px', color: '#fbbf24', fontWeight: 'bold' }}>
                  Chosen: {selectedTraits.length} / {maxTraits}
                </div>
              </div>

              {/* Filter Pills */}
              <div style={{ display: 'flex', gap: '6px', marginBottom: '14px' }}>
                {[
                  { id: 'all', label: 'All Eligible' },
                  { id: 'class', label: `${arch.name} Class Traits` },
                  { id: 'race', label: `${race.name} Racial Traits` },
                  { id: 'universal', label: 'Universal Traits' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setTraitFilter(f.id as any)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      cursor: 'pointer',
                      border: traitFilter === f.id ? '1px solid #fbbf24' : '1px solid rgba(255,255,255,0.1)',
                      background: traitFilter === f.id ? 'rgba(212, 175, 55, 0.25)' : 'rgba(0,0,0,0.3)',
                      color: traitFilter === f.id ? '#fbbf24' : '#94a3b8',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Traits List */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {Object.values(TRAITS)
                  .filter((t) => {
                    if (traitFilter === 'class') return t.category === 'class'
                    if (traitFilter === 'race') return t.category === 'race'
                    if (traitFilter === 'universal') return t.category === 'universal'
                    return true
                  })
                  .map((t) => {
                    const check = isTraitAllowed(t.id, raceId, archetypeId)
                    const isSelected = selectedTraits.includes(t.id)

                    return (
                      <div
                        key={t.id}
                        onClick={() => {
                          if (check.allowed) handleToggleTrait(t.id)
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '6px',
                          border: isSelected
                            ? '1.5px solid var(--border-gold-bright)'
                            : check.allowed
                            ? '1px solid rgba(255,255,255,0.1)'
                            : '1px solid rgba(239, 68, 68, 0.2)',
                          background: isSelected
                            ? 'rgba(212, 175, 55, 0.2)'
                            : check.allowed
                            ? 'rgba(0,0,0,0.3)'
                            : 'rgba(239, 68, 68, 0.05)',
                          cursor: check.allowed ? 'pointer' : 'not-allowed',
                          opacity: check.allowed ? 1 : 0.5,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 'bold', fontSize: '13px', color: isSelected ? '#fbbf24' : '#fff' }}>
                            {t.icon} {t.name}
                          </span>
                          <span
                            style={{
                              fontSize: '9.5px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background: t.category === 'class' ? 'rgba(59, 130, 246, 0.2)' : t.category === 'race' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(168, 85, 247, 0.2)',
                              color: t.category === 'class' ? '#60a5fa' : t.category === 'race' ? '#34d399' : '#c084fc',
                              fontWeight: 'bold',
                              textTransform: 'uppercase',
                            }}
                          >
                            {t.category}
                          </span>
                        </div>

                        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>
                          {t.description}
                        </div>
                        <div style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 'bold', marginTop: '4px' }}>
                          ⚡ {t.effectSummary}
                        </div>

                        {!check.allowed && (
                          <div style={{ fontSize: '10px', color: '#ef4444', marginTop: '4px', fontStyle: 'italic' }}>
                            🔒 {check.reason}
                          </div>
                        )}
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          {/* TAB 5: ATTRIBUTES (POINT BUY) */}
          {activeTab === 'attributes' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <div>
                  <h3 className="gold-title" style={{ fontSize: '18px', margin: 0 }}>
                    Attributes & Statistics
                  </h3>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Point buy base stats + racial stat bonuses applied automatically.
                  </div>
                </div>
                <span style={{ fontSize: '13px', color: pointsLeft > 0 ? '#2ecc71' : 'var(--text-muted)' }}>
                  Points Left: <strong>{pointsLeft}</strong>
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                {ATTRIBUTES.map((attr: Attribute) => {
                  const baseVal = attrs[attr]
                  const raceBonus = race.statBonuses[attr] || 0
                  const finalVal = baseVal + raceBonus
                  const mod = attrMod(finalVal)
                  const percent = Math.min(100, Math.max(0, ((finalVal - 8) / 12) * 100))

                  return (
                    <div
                      key={attr}
                      style={{
                        padding: '12px',
                        background: 'rgba(0,0,0,0.3)',
                        borderRadius: '6px',
                        border: '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span>{ATTRIBUTE_LABELS[attr].icon}</span>
                            <span style={{ textTransform: 'capitalize', fontWeight: 'bold', fontSize: '14px' }}>
                              {attr}
                            </span>
                            <span style={{ color: 'var(--text-gold)', fontSize: '12px', fontWeight: 'bold' }}>
                              ({signed(mod)})
                            </span>
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {ATTRIBUTE_LABELS[attr].desc}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            onClick={() => adjustAttr(attr, -1)}
                            className="fantasy-button"
                            style={{ padding: '2px 8px', fontSize: '13px', minWidth: '26px' }}
                          >
                            -
                          </button>
                          <div style={{ minWidth: '32px', textAlign: 'center' }}>
                            <div style={{ fontWeight: 'bold', fontSize: '16px' }}>{finalVal}</div>
                            {raceBonus > 0 && (
                              <div style={{ fontSize: '9px', color: '#34d399' }}>+{raceBonus} race</div>
                            )}
                          </div>
                          <button
                            onClick={() => adjustAttr(attr, 1)}
                            disabled={pointsLeft <= 0}
                            className="fantasy-button"
                            style={{ padding: '2px 8px', fontSize: '13px', minWidth: '26px' }}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {/* Bar meter */}
                      <div style={{ width: '100%', height: '4px', background: '#242e42', borderRadius: '2px', marginTop: '8px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${percent}%`,
                            height: '100%',
                            background: finalVal >= 16 ? '#f1c40f' : finalVal >= 12 ? '#3498db' : '#95a5a6',
                            transition: 'width 0.2s ease',
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* TAB 6: APPEARANCE & GEAR */}
          {activeTab === 'appearance' && (
            <div>
              <h3 className="gold-title" style={{ fontSize: '18px', marginBottom: '12px' }}>
                Appearance & Miniature Customization
              </h3>

              {/* 5 Overarching Armor & Wearable Themes (Auto-Matched to Campaign Starting Zone) */}
              <div style={{ marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    Armor & Wearable Theme (Matched to Starting Zone)
                  </label>
                  <span style={{ fontSize: '10px', color: '#38bdf8' }}>
                    Zone Default: {armorThemes.find((t) => t.id === startingArmorTheme)?.label}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
                  {armorThemes.map((t) => {
                    const isSelected = (appearance.armorTheme || startingArmorTheme) === t.id
                    return (
                      <button
                        key={t.id}
                        onClick={() => {
                          soundFX.playClick()
                          setAppearance((prev) => applyZoneCosmeticTheme(prev, archetypeId, t.id, startingSceneTheme))
                        }}
                        className="fantasy-button"
                        title={t.desc}
                        style={{
                          padding: '6px 4px',
                          fontSize: '10px',
                          flexDirection: 'column',
                          borderColor: isSelected ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                          background: isSelected ? 'rgba(212, 175, 55, 0.25)' : undefined,
                        }}
                      >
                        <span style={{ fontSize: '15px' }}>{t.icon}</span>
                        <span style={{ marginTop: '2px', textAlign: 'center', lineHeight: 1.15 }}>{t.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Body Presentation & Stature */}
              <div style={{ marginBottom: '12px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Body Presentation
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', marginTop: '4px', marginBottom: '8px' }}>
                  {bodyFrames.map((f) => {
                    const activeFrame =
                      appearance.bodyFrame ??
                      (pronouns.toLowerCase().includes('she')
                        ? 'feminine'
                        : pronouns.toLowerCase().includes('he')
                          ? 'masculine'
                          : 'androgynous')
                    const isActive = activeFrame === f.id
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          soundFX.playClick()
                          setPronouns(f.pronouns)
                          setAppearance((prev) => ({
                            ...prev,
                            bodyFrame: f.id,
                            facialHair: f.id === 'feminine' ? 'none' : prev.facialHair ?? 'none',
                            hairStyle:
                              f.id === 'feminine' && prev.hairStyle === 'short'
                                ? 'wavy'
                                : f.id === 'masculine' && prev.hairStyle === 'wavy'
                                  ? 'short'
                                  : prev.hairStyle,
                          }))
                        }}
                        className="fantasy-button"
                        style={{
                          padding: '6px 4px',
                          fontSize: '10.5px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px',
                          borderColor: isActive ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                          background: isActive ? 'rgba(212, 175, 55, 0.25)' : undefined,
                        }}
                      >
                        <span>{f.icon}</span>
                        <span>{f.label}</span>
                      </button>
                    )
                  })}
                </div>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Body Type & Stature
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px', marginTop: '4px' }}>
                  {bodyTypes.map((b) => (
                    <button
                      key={b.id}
                      onClick={() => {
                        soundFX.playClick()
                        setAppearance({ ...appearance, bodyType: b.id })
                      }}
                      className="fantasy-button"
                      style={{
                        padding: '6px 2px',
                        fontSize: '10.5px',
                        flexDirection: 'column',
                        borderColor: appearance.bodyType === b.id ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                        background: appearance.bodyType === b.id ? 'rgba(212, 175, 55, 0.25)' : undefined,
                      }}
                    >
                      <span style={{ fontSize: '14px' }}>{b.icon}</span>
                      <span style={{ marginTop: '2px' }}>{b.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Weapon Style */}
              <div style={{ marginBottom: '12px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Combat Stance & Weapons
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '4px' }}>
                  {weapons.map((w) => (
                    <button
                      key={w.id}
                      onClick={() => {
                        soundFX.playClick()
                        setAppearance({ ...appearance, weaponStyle: w.id })
                      }}
                      className="fantasy-button"
                      style={{
                        padding: '6px 8px',
                        fontSize: '11px',
                        borderColor: appearance.weaponStyle === w.id ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                        background: appearance.weaponStyle === w.id ? 'rgba(212, 175, 55, 0.25)' : undefined,
                      }}
                    >
                      <span>{w.icon}</span>
                      <span style={{ marginLeft: '6px' }}>{w.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Headgear & Helmet Subvariations */}
              <div style={{ marginBottom: '12px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Headgear & Helmet Subvariations
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '5px', marginTop: '4px' }}>
                  {headgears.map((h) => (
                    <button
                      key={h.id}
                      onClick={() => {
                        soundFX.playClick()
                        setAppearance({ ...appearance, headgear: h.id })
                      }}
                      className="fantasy-button"
                      style={{
                        padding: '5px 4px',
                        fontSize: '10px',
                        borderColor: appearance.headgear === h.id ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                        background: appearance.headgear === h.id ? 'rgba(212, 175, 55, 0.25)' : undefined,
                      }}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Back Wearable & Hairstyle */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    Cloak & Back Wearable
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginTop: '4px' }}>
                    {backStyles.map((bs) => {
                      const curBack = appearance.backStyle || 'auto'
                      return (
                        <button
                          key={bs.id}
                          onClick={() => {
                            soundFX.playClick()
                            setAppearance({ ...appearance, backStyle: bs.id })
                          }}
                          className="fantasy-button"
                          style={{
                            padding: '5px 4px',
                            fontSize: '10px',
                            borderColor: curBack === bs.id ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                            background: curBack === bs.id ? 'rgba(212, 175, 55, 0.25)' : undefined,
                          }}
                        >
                          <span>{bs.icon}</span>
                          <span style={{ marginLeft: '4px' }}>{bs.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                    Hairstyle
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginTop: '4px' }}>
                    {hairStyles.map((h) => (
                      <button
                        key={h.id}
                        onClick={() => {
                          soundFX.playClick()
                          setAppearance({ ...appearance, hairStyle: h.id })
                        }}
                        className="fantasy-button"
                        style={{
                          padding: '5px',
                          fontSize: '10px',
                          borderColor: appearance.hairStyle === h.id ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                          background: appearance.hairStyle === h.id ? 'rgba(212, 175, 55, 0.25)' : undefined,
                        }}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                  <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold', marginTop: '8px' }}>
                    Facial Hair
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginTop: '4px' }}>
                    {facialHairStyles.map((fh) => (
                      <button
                        key={fh.id}
                        type="button"
                        onClick={() => {
                          soundFX.playClick()
                          setAppearance({ ...appearance, facialHair: fh.id })
                        }}
                        className="fantasy-button"
                        style={{
                          padding: '4px',
                          fontSize: '9.5px',
                          borderColor: (appearance.facialHair ?? 'none') === fh.id ? 'var(--border-gold-bright)' : 'var(--border-gold)',
                          background: (appearance.facialHair ?? 'none') === fh.id ? 'rgba(212, 175, 55, 0.25)' : undefined,
                        }}
                      >
                        {fh.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Eye Color Swatches */}
              <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Eye Iris Color
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {eyeColors.map((ec) => (
                    <button
                      key={ec}
                      type="button"
                      onClick={() => setAppearance({ ...appearance, eyeColor: ec })}
                      style={{
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        background: ec,
                        border: (appearance.eyeColor || '#3b82f6') === ec ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.35)',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                  <input
                    type="color"
                    value={appearance.eyeColor || '#3b82f6'}
                    onChange={(e) => setAppearance({ ...appearance, eyeColor: e.target.value })}
                    style={{ width: '28px', height: '22px', background: 'none', border: '1px solid var(--border-gold)', borderRadius: '4px', cursor: 'pointer' }}
                  />
                </div>
              </div>

              {/* Palette */}
              <div>
                <label style={{ fontSize: '11px', color: 'var(--text-gold)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                  Palette Colors
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginTop: '4px' }}>
                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Armor Tint</label>
                    <input
                      type="color"
                      value={appearance.cloth}
                      onChange={(e) => setAppearance({ ...appearance, cloth: e.target.value })}
                      style={{ width: '100%', height: '28px', background: 'none', border: '1px solid var(--border-gold)', cursor: 'pointer', borderRadius: '4px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Trim Accent</label>
                    <input
                      type="color"
                      value={appearance.accent}
                      onChange={(e) => setAppearance({ ...appearance, accent: e.target.value })}
                      style={{ width: '100%', height: '28px', background: 'none', border: '1px solid var(--border-gold)', cursor: 'pointer', borderRadius: '4px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Skin Tone</label>
                    <input
                      type="color"
                      value={appearance.skin}
                      onChange={(e) => setAppearance({ ...appearance, skin: e.target.value })}
                      style={{ width: '100%', height: '28px', background: 'none', border: '1px solid var(--border-gold)', cursor: 'pointer', borderRadius: '4px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Hair Color</label>
                    <input
                      type="color"
                      value={appearance.hair}
                      onChange={(e) => setAppearance({ ...appearance, hair: e.target.value })}
                      style={{ width: '100%', height: '28px', background: 'none', border: '1px solid var(--border-gold)', cursor: 'pointer', borderRadius: '4px' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step Navigation Footer */}
          {(() => {
            const currentStepIdx = CREATOR_TAB_ORDER.indexOf(activeTab)
            const prevTab = currentStepIdx > 0 ? CREATOR_TAB_ORDER[currentStepIdx - 1] : null
            const nextTab = currentStepIdx < CREATOR_TAB_ORDER.length - 1 ? CREATOR_TAB_ORDER[currentStepIdx + 1] : null
            return (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  marginTop: '20px',
                  paddingTop: '14px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!prevTab) return
                    soundFX.playClick()
                    setActiveTab(prevTab)
                  }}
                  disabled={!prevTab}
                  className="fantasy-button"
                  style={{
                    padding: '9px 16px',
                    fontSize: '12.5px',
                    opacity: prevTab ? 1 : 0.4,
                  }}
                >
                  ← Previous Step
                </button>

                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', letterSpacing: '0.4px' }}>
                  Step {currentStepIdx + 1} of {CREATOR_TAB_ORDER.length}
                </span>

                {nextTab ? (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playClick()
                      setActiveTab(nextTab)
                    }}
                    className="fantasy-button primary"
                    style={{ padding: '9px 18px', fontSize: '12.5px' }}
                  >
                    Next Step →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinish}
                    className="fantasy-button primary"
                    style={{ padding: '9px 18px', fontSize: '12.5px' }}
                  >
                    ⚔️ Embark into the World
                  </button>
                )}
              </div>
            )
          })()}
        </div>

        {/* Right Column: Live Miniature Plinth, Sheet Summary & Embark */}
        <div
          className="fantasy-panel filigree"
          style={{
            padding: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            maxHeight: '74vh',
            overflowY: 'auto',
          }}
        >
          <div style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--text-gold)', textTransform: 'uppercase' }}>
            Hero Miniature & Roster
          </div>

          {/* Interactive 3D Hero Turntable Viewport */}
          <HeroStudio3D
            appearance={appearance}
            raceId={raceId}
            archetypeId={archetypeId}
            name={name}
            pronouns={pronouns}
            raceName={race.name}
            archetypeName={arch.name}
            height={215}
          />

          {/* Quick Stats Sheet Summary */}
          <div style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', padding: '10px' }}>
            <div style={{ fontWeight: 'bold', fontSize: '13px', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{name || 'The Hero'}</span>
              <button
                type="button"
                onClick={() => handleRollRandomName()}
                title="Randomize Hero Name (🎲)"
                style={{
                  background: 'rgba(212,175,55,0.12)',
                  border: '1px solid var(--border-gold)',
                  borderRadius: '3px',
                  color: 'var(--text-gold)',
                  cursor: 'pointer',
                  fontSize: '11px',
                  padding: '1px 5px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                🎲
              </button>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {race.name} {arch.name} • {selectedOrigin.name}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', fontSize: '11px', color: '#cbd5e1' }}>
              <span>❤️ HP {arch.baseHp + race.hpBonus}</span>
              <span>🛡️ DEF {arch.defense + race.defenseBonus}</span>
              <span>👟 {(arch.speed + race.speedBonus) * 5}ft</span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '4px',
                marginTop: '8px',
                paddingTop: '8px',
                borderTop: '1px solid rgba(255,255,255,0.06)',
              }}
            >
              {ATTRIBUTES.map((attr) => {
                const val = finalAttributes[attr]
                return (
                  <div
                    key={attr}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '3px 6px',
                      borderRadius: '4px',
                      background: 'rgba(0, 0, 0, 0.28)',
                      border: '1px solid rgba(255, 255, 255, 0.05)',
                      fontSize: '10px',
                    }}
                  >
                    <span style={{ color: '#94a3b8', fontWeight: 600 }}>
                      {ATTRIBUTE_LABELS[attr].name.slice(0, 3).toUpperCase()}
                    </span>
                    <span style={{ color: '#f8fafc', fontWeight: 700 }}>
                      {val}{' '}
                      <span style={{ color: 'var(--text-gold)', fontSize: '9.5px' }}>
                        ({signed(attrMod(val))})
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>

            {selectedTraits.length > 0 && (
              <div style={{ marginTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '6px' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-gold)', fontWeight: 'bold' }}>ACTIVE TRAITS</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '3px' }}>
                  {selectedTraits.map((tId) => (
                    <span
                      key={tId}
                      style={{
                        fontSize: '9.5px',
                        padding: '1px 5px',
                        borderRadius: '3px',
                        background: 'rgba(212, 175, 55, 0.15)',
                        color: '#fbbf24',
                      }}
                    >
                      {TRAITS[tId]?.name || tId}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Launch Embark Button */}
          <button
            onClick={handleFinish}
            className="fantasy-button primary"
            style={{
              marginTop: 'auto',
              padding: '12px',
              fontSize: '14px',
              fontWeight: 'bold',
              background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.45) 0%, rgba(245, 158, 11, 0.65) 100%)',
              borderColor: '#fbbf24',
              color: '#fff',
            }}
          >
            ⚔️ Embark into the World
          </button>
        </div>
      </div>

      {showVaultModal && (
        <CharacterVaultModal
          mode="creator"
          onSelectCharacter={handleLoadFromVault}
          onClose={() => setShowVaultModal(false)}
        />
      )}
    </div>
  )
}
