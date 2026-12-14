import type { Theme } from '../../shared/types'
import { audioMixer, type MusicPresetId } from './AudioMixer'

export type MusicMood = 'exploration' | 'camp' | 'combat' | 'boss' | 'victory'
export type CombatStyle = 'orchestral' | 'tribal_fire' | 'gothic_clockwork' | 'synth_pulse'

export interface SoundtrackPresetInfo {
  id: Exclude<MusicPresetId, 'auto'>
  name: string
  subtitle: string
  icon: string
  themes: Theme[]
  bpm: number
  timeFeel: '4/4' | '3/4' | '6/8'
  combatStyle: CombatStyle
}

export interface ActiveTrackInfo {
  preset: SoundtrackPresetInfo
  theme: Theme
  mood: MusicMood
  effectiveMood: MusicMood
  isOverride: boolean
}

type PadTimbre = 'strings' | 'choir' | 'organ' | 'synth' | 'rhodes' | 'none'
type PluckTimbre = 'harp' | 'lute' | 'harpsichord' | 'oud' | 'marimba' | 'synth_arp' | 'celesta' | 'rhodes'
type LeadTimbre = 'flute' | 'celesta' | 'brass' | 'synth' | 'rhodes' | 'organ' | 'harp' | 'oud'
type BassStyle = 'acoustic' | 'cello' | 'synth' | 'sub'
type PercussionStyle = 'none' | 'hand_drum' | 'brush' | 'tick' | 'war_drum' | 'synth_kit'

interface SoundtrackArrangement {
  chords: number[][]
  melodyA: Array<number | null>
  melodyB: Array<number | null>
  arpPattern: number[]
  padTimbre: PadTimbre
  pluckTimbre: PluckTimbre
  leadTimbre: LeadTimbre
  bassStyle: BassStyle
  percussion: PercussionStyle
  combatRootMidi: number
  panSpread?: number
}

export const MUSIC_PRESETS: readonly SoundtrackPresetInfo[] = [
  {
    id: 'emerald_wilds',
    name: 'Emerald Wilds',
    subtitle: 'Pastoral harp, wooden flute & warm strings',
    icon: '🌿',
    themes: ['forest', 'plains', 'village'],
    bpm: 92,
    timeFeel: '4/4',
    combatStyle: 'orchestral',
  },
  {
    id: 'tavern_hearth',
    name: 'Hearth & Tankard',
    subtitle: 'Warm acoustic lute & lively tavern waltz',
    icon: '🍺',
    themes: ['tavern'],
    bpm: 110,
    timeFeel: '3/4',
    combatStyle: 'orchestral',
  },
  {
    id: 'shadowed_depths',
    name: 'Shadowed Depths',
    subtitle: 'Brooding cello drone & dark subterranean bells',
    icon: '💀',
    themes: ['crypt', 'swamp', 'sewer'],
    bpm: 74,
    timeFeel: '4/4',
    combatStyle: 'gothic_clockwork',
  },
  {
    id: 'echoing_ruins',
    name: 'Echoing Ruins',
    subtitle: 'Mysterious crystalline harp & ancient echoes',
    icon: '🏛️',
    themes: ['cavern', 'ruins'],
    bpm: 82,
    timeFeel: '4/4',
    combatStyle: 'orchestral',
  },
  {
    id: 'radiant_sanctum',
    name: 'Radiant Sanctum',
    subtitle: 'Ethereal choir pad, golden harp & Lydian chimes',
    icon: '✨',
    themes: ['temple', 'celestial', 'sky'],
    bpm: 78,
    timeFeel: '4/4',
    combatStyle: 'orchestral',
  },
  {
    id: 'sovereign_court',
    name: 'Sovereign Court',
    subtitle: 'Noble harpsichord, French horn & royal strings',
    icon: '👑',
    themes: ['castle'],
    bpm: 98,
    timeFeel: '4/4',
    combatStyle: 'orchestral',
  },
  {
    id: 'crimson_nocturne',
    name: 'Crimson Nocturne',
    subtitle: 'Gothic harpsichord arpeggios & pipe organ waltz',
    icon: '🩸',
    themes: ['sanguine'],
    bpm: 94,
    timeFeel: '3/4',
    combatStyle: 'gothic_clockwork',
  },
  {
    id: 'tides_voyage',
    name: 'Tides & Tradewinds',
    subtitle: 'Rolling 6/8 sea-shanty guitar & island marimba',
    icon: '⚓',
    themes: ['ocean', 'island'],
    bpm: 108,
    timeFeel: '6/8',
    combatStyle: 'tribal_fire',
  },
  {
    id: 'desert_mirage',
    name: 'Dunes of Mirage',
    subtitle: 'Hijaz oud pluck, warm drone & frame-drum pulse',
    icon: '🏜️',
    themes: ['desert'],
    bpm: 90,
    timeFeel: '4/4',
    combatStyle: 'tribal_fire',
  },
  {
    id: 'frostbound_peaks',
    name: 'Frostbound Peaks',
    subtitle: 'Glass celesta, icy strings & alpine wind pad',
    icon: '❄️',
    themes: ['glacier', 'mountain'],
    bpm: 72,
    timeFeel: '4/4',
    combatStyle: 'orchestral',
  },
  {
    id: 'volcanic_fury',
    name: 'Caldera & Brimstone',
    subtitle: 'Heavy low brass swells & smoldering war-toms',
    icon: '🌋',
    themes: ['volcano', 'abyssal'],
    bpm: 86,
    timeFeel: '4/4',
    combatStyle: 'tribal_fire',
  },
  {
    id: 'clockwork_foundry',
    name: 'Clockwork Foundry',
    subtitle: 'Ticking brass gears & bouncy steampunk strings',
    icon: '⚙️',
    themes: ['steampunk'],
    bpm: 114,
    timeFeel: '4/4',
    combatStyle: 'gothic_clockwork',
  },
  {
    id: 'neon_arcology',
    name: 'Neon Arcology',
    subtitle: 'Analog synthwave bassline, retro pads & neon arp',
    icon: '🌃',
    themes: ['cyberpunk'],
    bpm: 108,
    timeFeel: '4/4',
    combatStyle: 'synth_pulse',
  },
  {
    id: 'midnight_city',
    name: 'Midnight Metropolis',
    subtitle: 'Warm Rhodes jazz 9th chords & brushed groove',
    icon: '🎷',
    themes: ['city'],
    bpm: 86,
    timeFeel: '4/4',
    combatStyle: 'synth_pulse',
  },
  {
    id: 'starlight_drift',
    name: 'Starlight Drift',
    subtitle: 'Deep cosmic synth pads & shimmering star chimes',
    icon: '🌌',
    themes: ['space', 'astral'],
    bpm: 68,
    timeFeel: '4/4',
    combatStyle: 'synth_pulse',
  },
  {
    id: 'sugarplum_waltz',
    name: 'Sugarplum Waltz',
    subtitle: 'Playful music-box celesta & fairy-tale waltz',
    icon: '🍬',
    themes: ['dessert'],
    bpm: 106,
    timeFeel: '3/4',
    combatStyle: 'orchestral',
  },
]

const THEME_TO_PRESET: Record<Theme, Exclude<MusicPresetId, 'auto'>> = {
  forest: 'emerald_wilds',
  plains: 'emerald_wilds',
  village: 'emerald_wilds',
  tavern: 'tavern_hearth',
  crypt: 'shadowed_depths',
  swamp: 'shadowed_depths',
  sewer: 'shadowed_depths',
  cavern: 'echoing_ruins',
  ruins: 'echoing_ruins',
  temple: 'radiant_sanctum',
  celestial: 'radiant_sanctum',
  sky: 'radiant_sanctum',
  castle: 'sovereign_court',
  sanguine: 'crimson_nocturne',
  ocean: 'tides_voyage',
  island: 'tides_voyage',
  desert: 'desert_mirage',
  glacier: 'frostbound_peaks',
  mountain: 'frostbound_peaks',
  volcano: 'volcanic_fury',
  abyssal: 'volcanic_fury',
  steampunk: 'clockwork_foundry',
  cyberpunk: 'neon_arcology',
  city: 'midnight_city',
  space: 'starlight_drift',
  astral: 'starlight_drift',
  dessert: 'sugarplum_waltz',
}

const ARRANGEMENTS: Record<Exclude<MusicPresetId, 'auto'>, SoundtrackArrangement> = {
  emerald_wilds: {
    // D Dorian: Dm9 -> G6 -> Cmaj7 -> Am7
    chords: [
      [50, 57, 60, 64],
      [43, 55, 59, 64],
      [48, 55, 59, 64],
      [45, 52, 57, 60],
    ],
    melodyA: [69, null, 72, 74, 76, null, 74, 72, 71, null, 67, null, 69, null, null, null],
    melodyB: [76, null, 74, 72, 71, 69, 67, null, 69, null, 72, 69, 64, null, null, null],
    arpPattern: [0, 1, 2, -1, 3, 2, -1, 1],
    padTimbre: 'strings',
    pluckTimbre: 'harp',
    leadTimbre: 'flute',
    bassStyle: 'acoustic',
    percussion: 'none',
    combatRootMidi: 38, // D2
  },
  tavern_hearth: {
    // 3/4 folk waltz in G major: G -> D -> Em7 -> Cmaj7
    chords: [
      [43, 55, 59, 62],
      [50, 57, 62, 66],
      [52, 59, 62, 67],
      [48, 55, 60, 64],
    ],
    melodyA: [67, null, 71, 74, null, 71, 69, 66, 62, 69, null, null],
    melodyB: [71, null, 74, 76, 74, 71, 72, 69, 67, 67, null, null],
    arpPattern: [0, 1, 2, 3, 2, 1],
    padTimbre: 'strings',
    pluckTimbre: 'lute',
    leadTimbre: 'flute',
    bassStyle: 'acoustic',
    percussion: 'hand_drum',
    combatRootMidi: 43, // G2
  },
  shadowed_depths: {
    // C Phrygian / C minor: Cm -> DbMaj7 -> Bbm7 -> Gm7
    chords: [
      [48, 55, 60, 63],
      [49, 56, 60, 65],
      [46, 53, 58, 61],
      [43, 50, 55, 58],
    ],
    melodyA: [67, null, null, 68, 67, null, 63, null, 61, null, 60, null, null, null, null, null],
    melodyB: [70, null, 68, null, 67, null, 65, null, 63, null, 62, null, 60, null, null, null],
    arpPattern: [0, -1, 2, -1, 1, -1, 3, -1],
    padTimbre: 'strings',
    pluckTimbre: 'celesta',
    leadTimbre: 'organ',
    bassStyle: 'cello',
    percussion: 'none',
    combatRootMidi: 36, // C2
  },
  echoing_ruins: {
    // E Dorian: Em9 -> Aadd9 -> Cmaj7 -> Bm7
    chords: [
      [52, 59, 62, 66],
      [45, 57, 61, 64],
      [48, 55, 59, 64],
      [47, 54, 59, 62],
    ],
    melodyA: [71, null, 74, null, 76, null, 73, null, 69, null, null, 71, 73, null, null, null],
    melodyB: [76, null, 74, 71, 72, null, 67, null, 66, null, 71, null, 64, null, null, null],
    arpPattern: [0, 2, 1, 3, -1, 2, 1, -1],
    padTimbre: 'strings',
    pluckTimbre: 'harp',
    leadTimbre: 'celesta',
    bassStyle: 'cello',
    percussion: 'none',
    combatRootMidi: 40, // E2
  },
  radiant_sanctum: {
    // F Lydian: Fmaj7 -> G6/F -> Em7 -> Dm9
    chords: [
      [53, 60, 64, 69],
      [55, 62, 67, 71],
      [52, 59, 64, 67],
      [50, 57, 60, 64],
    ],
    melodyA: [69, null, 72, null, 76, null, 74, 72, 71, null, 74, null, 79, null, null, null],
    melodyB: [76, null, 74, 72, 71, null, 67, null, 69, null, 72, null, 69, null, null, null],
    arpPattern: [0, 1, 2, 3, 2, -1, 1, -1],
    padTimbre: 'choir',
    pluckTimbre: 'harp',
    leadTimbre: 'celesta',
    bassStyle: 'sub',
    percussion: 'none',
    combatRootMidi: 41, // F2
  },
  sovereign_court: {
    // D minor / F major noble court: Dm -> BbMaj7 -> Gm7 -> A7sus4
    chords: [
      [50, 57, 62, 65],
      [46, 53, 58, 62],
      [43, 55, 58, 62],
      [45, 52, 57, 62],
    ],
    melodyA: [69, null, 74, null, 72, 70, 69, null, 65, null, 69, 70, 74, null, null, null],
    melodyB: [70, null, 69, 67, 65, null, 67, null, 69, null, 73, null, 69, null, null, null],
    arpPattern: [0, 2, 1, 2, 3, 2, 1, 2],
    padTimbre: 'strings',
    pluckTimbre: 'harpsichord',
    leadTimbre: 'brass',
    bassStyle: 'cello',
    percussion: 'hand_drum',
    combatRootMidi: 38, // D2
  },
  crimson_nocturne: {
    // 3/4 Gothic waltz in A harmonic minor: Am -> Dm6 -> Fmaj7 -> E7
    chords: [
      [45, 57, 60, 64],
      [50, 57, 60, 65],
      [41, 53, 57, 60],
      [40, 52, 56, 62],
    ],
    melodyA: [72, null, 71, 69, null, 64, 65, 69, 72, 71, null, null],
    melodyB: [72, 76, 77, 76, null, 72, 71, 68, 64, 69, null, null],
    arpPattern: [0, 1, 2, 3, 2, 1],
    padTimbre: 'organ',
    pluckTimbre: 'harpsichord',
    leadTimbre: 'organ',
    bassStyle: 'cello',
    percussion: 'none',
    combatRootMidi: 45, // A2
  },
  tides_voyage: {
    // 6/8 C Mixolydian sea-shanty: C -> Bb -> F -> Gsus4
    chords: [
      [48, 55, 60, 64],
      [46, 53, 58, 62],
      [41, 53, 57, 60],
      [43, 55, 60, 62],
    ],
    melodyA: [67, 72, 74, 72, 70, 67, 70, null, 65, 67, 70, null],
    melodyB: [69, 72, 74, 77, 74, 72, 74, null, 72, 71, 67, null],
    arpPattern: [0, 1, 2, 3, 2, 1],
    padTimbre: 'strings',
    pluckTimbre: 'marimba',
    leadTimbre: 'flute',
    bassStyle: 'acoustic',
    percussion: 'hand_drum',
    combatRootMidi: 36, // C2
  },
  desert_mirage: {
    // D Hijaz / Phrygian Dominant: D(b9) -> Eb -> Gm -> A7
    chords: [
      [50, 54, 57, 62],
      [51, 55, 58, 63],
      [43, 55, 58, 62],
      [45, 52, 57, 61],
    ],
    melodyA: [69, 68, 66, null, 62, 66, 68, 69, 70, null, 69, 67, 66, null, null, null],
    melodyB: [74, null, 70, 69, 67, 66, 63, 62, 66, 67, 69, null, 62, null, null, null],
    arpPattern: [0, 2, 1, 3, 2, 1, 2, -1],
    padTimbre: 'choir',
    pluckTimbre: 'oud',
    leadTimbre: 'oud',
    bassStyle: 'acoustic',
    percussion: 'hand_drum',
    combatRootMidi: 38, // D2
  },
  frostbound_peaks: {
    // A Aeolian crystalline winter: Am9 -> Fmaj7 -> G6 -> Em7
    chords: [
      [45, 57, 60, 64],
      [41, 53, 60, 64],
      [43, 55, 59, 64],
      [40, 52, 59, 62],
    ],
    melodyA: [76, null, null, 74, 72, null, 69, null, 72, null, null, 71, 69, null, null, null],
    melodyB: [79, null, 76, null, 74, null, 71, null, 67, null, 71, null, 69, null, null, null],
    arpPattern: [0, -1, 2, 3, -1, 1, -1, 2],
    padTimbre: 'strings',
    pluckTimbre: 'celesta',
    leadTimbre: 'celesta',
    bassStyle: 'sub',
    percussion: 'none',
    combatRootMidi: 45, // A2
  },
  volcanic_fury: {
    // D Phrygian heavy brass & war-toms: Dm -> EbMaj7 -> Cm7 -> Bb
    chords: [
      [38, 50, 57, 60],
      [39, 51, 58, 62],
      [36, 48, 55, 58],
      [46, 53, 58, 62],
    ],
    melodyA: [62, null, null, 63, 62, null, 57, null, 63, null, 65, 63, 62, null, null, null],
    melodyB: [67, null, 65, null, 63, null, 62, 60, 58, null, 62, null, 57, null, null, null],
    arpPattern: [0, 1, -1, 2, 0, -1, 3, -1],
    padTimbre: 'strings',
    pluckTimbre: 'oud',
    leadTimbre: 'brass',
    bassStyle: 'cello',
    percussion: 'war_drum',
    combatRootMidi: 38, // D2
  },
  clockwork_foundry: {
    // G minor mechanical clockwork: Gm -> Cm7 -> D7 -> EbMaj7
    chords: [
      [43, 55, 58, 62],
      [48, 55, 58, 63],
      [50, 57, 60, 66],
      [51, 58, 62, 67],
    ],
    melodyA: [67, 70, 74, null, 72, 70, 67, null, 63, 67, 70, null, 69, null, null, null],
    melodyB: [74, 72, 70, 69, 66, 69, 74, null, 70, 67, 66, 69, 67, null, null, null],
    arpPattern: [0, 2, 1, 3, 0, 2, 3, 1],
    padTimbre: 'organ',
    pluckTimbre: 'harpsichord',
    leadTimbre: 'brass',
    bassStyle: 'cello',
    percussion: 'tick',
    combatRootMidi: 43, // G2
  },
  neon_arcology: {
    // F#m synthwave: F#m7 -> Dmaj7 -> A -> E
    chords: [
      [42, 54, 57, 61],
      [50, 57, 61, 66],
      [45, 57, 61, 64],
      [40, 52, 56, 64],
    ],
    melodyA: [73, null, 76, null, 78, null, 73, null, 74, null, 73, null, 69, null, null, null],
    melodyB: [76, null, 73, null, 71, 69, 68, null, 71, null, 68, null, 69, null, null, null],
    arpPattern: [0, 1, 2, 3, 2, 1, 2, 3],
    padTimbre: 'synth',
    pluckTimbre: 'synth_arp',
    leadTimbre: 'synth',
    bassStyle: 'synth',
    percussion: 'synth_kit',
    combatRootMidi: 42, // F#2
  },
  midnight_city: {
    // EbMaj9 -> Cm9 -> Fm9 -> Bb13 jazz noir
    chords: [
      [51, 58, 62, 67],
      [48, 55, 62, 63],
      [41, 53, 60, 63],
      [46, 56, 62, 67],
    ],
    melodyA: [70, null, 74, 75, null, 74, 70, null, 67, null, 70, null, 72, null, null, null],
    melodyB: [75, null, 72, 70, 68, null, 67, null, 70, null, 74, null, 70, null, null, null],
    arpPattern: [0, -1, 1, 2, -1, 3, -1, 2],
    padTimbre: 'rhodes',
    pluckTimbre: 'rhodes',
    leadTimbre: 'rhodes',
    bassStyle: 'acoustic',
    percussion: 'brush',
    combatRootMidi: 39, // Eb2
  },
  starlight_drift: {
    // Ambient cosmic fifths in C#m9 / Emaj7 / Badd9 / Aadd9
    chords: [
      [49, 56, 63, 68],
      [52, 59, 64, 68],
      [47, 54, 61, 66],
      [45, 52, 59, 64],
    ],
    melodyA: [76, null, null, 75, null, null, 71, null, 73, null, null, null, 76, null, null, null],
    melodyB: [78, null, null, 76, 75, null, 71, null, 68, null, null, 71, 69, null, null, null],
    arpPattern: [0, -1, -1, 2, -1, 3, -1, 1],
    padTimbre: 'synth',
    pluckTimbre: 'celesta',
    leadTimbre: 'celesta',
    bassStyle: 'sub',
    percussion: 'none',
    combatRootMidi: 37, // C#2
  },
  sugarplum_waltz: {
    // 3/4 playful C major music-box waltz: C -> G/B -> Am7 -> Fmaj7
    chords: [
      [48, 60, 64, 67],
      [47, 55, 62, 67],
      [45, 57, 60, 64],
      [41, 53, 57, 60],
    ],
    melodyA: [72, 76, 79, 76, null, 74, 71, 74, 79, 74, null, null],
    melodyB: [76, 79, 81, 79, 76, 72, 74, 72, 69, 72, null, null],
    arpPattern: [0, 1, 2, 3, 2, 1],
    padTimbre: 'strings',
    pluckTimbre: 'celesta',
    leadTimbre: 'celesta',
    bassStyle: 'acoustic',
    percussion: 'none',
    combatRootMidi: 36, // C2
  },
}

const CAMP_CHORDS: number[][] = [
  [50, 57, 61, 66], // Dmaj7
  [45, 57, 61, 64], // Aadd9
  [47, 54, 59, 62], // Bm7
  [43, 55, 59, 66], // Gmaj7
]
const CAMP_ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, -1]
const CAMP_MELODY = [74, null, 73, null, 69, null, null, 71, 74, null, 73, 71, 69, null, null, null]

const COMBAT_OSTINATOS: Record<CombatStyle, { combat: number[]; boss: number[] }> = {
  orchestral: {
    combat: [0, 0, 7, 0, 3, 0, 5, 7],
    boss: [0, 0, 7, 12, 6, 0, 8, 7],
  },
  tribal_fire: {
    combat: [0, 0, 5, 0, 1, 5, 7, 5],
    boss: [0, 1, 0, 7, 8, 7, 5, 1],
  },
  gothic_clockwork: {
    combat: [0, 7, 3, 7, 0, 8, 7, 3],
    boss: [0, 12, 11, 7, 8, 7, 6, 3],
  },
  synth_pulse: {
    combat: [0, 0, 12, 0, 10, 10, 7, 10],
    boss: [0, 12, 0, 12, 3, 15, 7, 19],
  },
}

export function resolveMusicState(inCombat: boolean, hasBoss: boolean, isCamp: boolean): MusicMood {
  if (isCamp) return 'camp'
  if (inCombat) return hasBoss ? 'boss' : 'combat'
  return 'exploration'
}

export function resolveThemeSoundtrack(theme: Theme, presetOverride?: MusicPresetId): SoundtrackPresetInfo {
  if (presetOverride && presetOverride !== 'auto') {
    const found = MUSIC_PRESETS.find((p) => p.id === presetOverride)
    if (found) return found
  }
  const id = THEME_TO_PRESET[theme] ?? 'emerald_wilds'
  return MUSIC_PRESETS.find((p) => p.id === id) ?? MUSIC_PRESETS[0]
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

class MusicEngineManager {
  private mood: MusicMood = 'exploration'
  private theme: Theme = 'forest'
  private schedulerId: ReturnType<typeof setInterval> | null = null
  private nextNoteTime = 0
  private stepIdx = 0
  private victoryTimeout: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<() => void>()
  private lastResolvedKey = ''
  private streamEl: HTMLAudioElement | null = null
  private streamUrl = ''
  private streamReady = false
  private streamFailed = false

  constructor() {
    this.lastResolvedKey = this.computeResolvedKey()
    audioMixer.subscribe(() => {
      const nextKey = this.computeResolvedKey()
      if (nextKey !== this.lastResolvedKey) {
        this.lastResolvedKey = nextKey
        this.stepIdx = 0
        this.syncStudioStream()
        this.notify()
      }
      this.updateStreamVolume()
    })
  }

  private resolveStudioTrackUrl(): string {
    const mood = this.getEffectiveMood()
    if (mood === 'boss') return '/audio/soundtrack/07_boss_battle.mp3'
    if (mood === 'combat') return '/audio/soundtrack/06_tactical_combat.mp3'
    if (mood === 'camp') return '/audio/soundtrack/03_tavern_camp.mp3'
    const t = this.theme
    if (t === 'tavern' || t === 'village' || t === 'city') return '/audio/soundtrack/03_tavern_camp.mp3'
    if (t === 'forest' || t === 'swamp' || t === 'island' || t === 'plains' || t === 'mountain') {
      return '/audio/soundtrack/04_whispering_woods.mp3'
    }
    if (t === 'sanguine' || t === 'abyssal' || t === 'astral' || t === 'volcano') {
      return '/audio/soundtrack/05_abyssal_court.mp3'
    }
    return '/audio/soundtrack/02_sunken_crypt.mp3'
  }

  private updateStreamVolume(): void {
    if (!this.streamEl) return
    const cfg = audioMixer.getConfig()
    const enabled = cfg.masterEnabled && cfg.musicEnabled
    this.streamEl.volume = enabled ? Math.max(0, Math.min(1, cfg.masterVolume * cfg.musicVolume * 0.65)) : 0
    if (!enabled && !this.streamEl.paused) {
      this.streamEl.pause()
    } else if (enabled && this.streamReady && this.streamEl.paused) {
      void this.streamEl.play().catch(() => {})
    }
  }

  private syncStudioStream(): void {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return
    const cfg = audioMixer.getConfig()
    if (!cfg.masterEnabled || !cfg.musicEnabled) {
      if (this.streamEl && !this.streamEl.paused) this.streamEl.pause()
      return
    }
    const url = this.resolveStudioTrackUrl()
    if (url === this.streamUrl && this.streamEl) {
      this.updateStreamVolume()
      return
    }
    this.streamUrl = url
    this.streamReady = false
    this.streamFailed = false
    if (this.streamEl) {
      this.streamEl.pause()
      this.streamEl.src = ''
      this.streamEl = null
    }
    const audio = new Audio(url)
    audio.loop = true
    audio.preload = 'auto'
    audio.oncanplaythrough = () => {
      if (this.streamEl !== audio) return
      this.streamReady = true
      this.streamFailed = false
      this.updateStreamVolume()
      void audio.play().catch(() => {
        this.streamFailed = true
        this.streamReady = false
      })
    }
    audio.onerror = () => {
      if (this.streamEl !== audio) return
      this.streamFailed = true
      this.streamReady = false
    }
    this.streamEl = audio
  }

  private computeResolvedKey(): string {
    const info = this.getActiveTrackInfo()
    return `${info.preset.id}|${info.effectiveMood}|${info.theme}`
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  private notify(): void {
    for (const cb of this.listeners) {
      try {
        cb()
      } catch {}
    }
  }

  public getEffectiveMood(): MusicMood {
    if ((this.mood === 'combat' || this.mood === 'boss') && !audioMixer.getConfig().musicDynamicCombat) {
      return 'exploration'
    }
    return this.mood
  }

  public getActiveTrackInfo(): ActiveTrackInfo {
    const cfg = audioMixer.getConfig()
    const preset = resolveThemeSoundtrack(this.theme, cfg.musicPreset)
    return {
      preset,
      theme: this.theme,
      mood: this.mood,
      effectiveMood: this.getEffectiveMood(),
      isOverride: cfg.musicPreset !== 'auto',
    }
  }

  public setTheme(theme: Theme): void {
    if (this.theme === theme) return
    this.theme = theme
    const nextKey = this.computeResolvedKey()
    if (nextKey !== this.lastResolvedKey) {
      this.lastResolvedKey = nextKey
      this.stepIdx = 0
      this.syncStudioStream()
      this.notify()
    }
  }

  public setMood(nextMood: MusicMood): void {
    if (this.mood === nextMood) return
    this.mood = nextMood
    const nextKey = this.computeResolvedKey()
    if (nextKey !== this.lastResolvedKey) {
      this.lastResolvedKey = nextKey
      this.stepIdx = 0
      this.syncStudioStream()
      this.notify()
    }
  }

  public previewSoundtrack(presetOverride?: MusicPresetId): void {
    const ctx = audioMixer.ensureUnlocked()
    this.ensureStarted()
    if (!ctx || !audioMixer.getMusicBus()) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    const targetPreset = resolveThemeSoundtrack(this.theme, presetOverride ?? audioMixer.getConfig().musicPreset)
    const arr = ARRANGEMENTS[targetPreset.id]
    const chord = arr.chords[0]
    const now = ctx.currentTime + 0.03

    chord.forEach((midi, idx) => {
      this.playPluck(ctx, midiToHz(midi + 12), now + idx * 0.085, 1.35, arr.pluckTimbre, 0.075, -0.25 + idx * 0.16)
    })
    this.playBass(ctx, midiToHz(chord[0] - 12), now, 1.6, arr.bassStyle, 0.09)
  }

  public playVictorySting(): void {
    const ctx = audioMixer.getContext()
    if (!ctx || !audioMixer.getMusicBus() || ctx.state !== 'running') return
    if (this.victoryTimeout) clearTimeout(this.victoryTimeout)

    const prevMood = this.mood
    this.mood = 'victory'
    this.notify()
    const now = ctx.currentTime
    const fanfare = [62, 66, 69, 74] // D4 F#4 A4 D5
    fanfare.forEach((m, i) => {
      this.playLead(ctx, midiToHz(m), now + i * 0.13, 1.35 - i * 0.1, 'brass', 0.09, -0.2 + i * 0.13)
      this.playPluck(ctx, midiToHz(m + 12), now + i * 0.13 + 0.02, 1.1, 'harp', 0.055, 0.25 - i * 0.1)
    })
    this.playWarmPad(ctx, [50, 57, 62, 66], now + 0.35, 1.8, 0.038, 'strings')

    this.victoryTimeout = setTimeout(() => {
      if (this.mood === 'victory') {
        this.mood = prevMood === 'combat' || prevMood === 'boss' ? 'exploration' : prevMood
        this.stepIdx = 0
        this.lastResolvedKey = this.computeResolvedKey()
        this.notify()
      }
    }, 2200)
  }

  public ensureStarted(): void {
    if (typeof window === 'undefined') return
    this.syncStudioStream()
    if (this.schedulerId) return
    const ctx = audioMixer.getContext()
    if (!ctx) return
    this.nextNoteTime = ctx.currentTime + 0.1
    this.schedulerId = setInterval(() => this.tick(), 140)
  }

  private tick(): void {
    if (this.streamReady && !this.streamFailed && this.streamEl && !this.streamEl.paused) {
      this.updateStreamVolume()
      return
    }
    const ctx = audioMixer.getContext()
    if (!ctx || !audioMixer.getMusicBus() || ctx.state !== 'running') return

    const cfg = audioMixer.getConfig()
    if (!cfg.masterEnabled || !cfg.musicEnabled) {
      this.nextNoteTime = ctx.currentTime + 0.1
      return
    }

    const lookahead = 0.36
    while (this.nextNoteTime < ctx.currentTime + lookahead) {
      const dur = this.scheduleStep(ctx, this.nextNoteTime, this.stepIdx)
      this.stepIdx++
      this.nextNoteTime += dur
    }
  }

  private getCurrentPreset(): SoundtrackPresetInfo {
    const cfg = audioMixer.getConfig()
    return resolveThemeSoundtrack(this.theme, cfg.musicPreset)
  }

  private getStepDuration(preset: SoundtrackPresetInfo, effectiveMood: MusicMood): number {
    if (effectiveMood === 'boss') return 60 / 134 / 2
    if (effectiveMood === 'combat') return 60 / 118 / 2
    if (effectiveMood === 'camp') return 0.38
    return 60 / preset.bpm / 2
  }

  private scheduleStep(ctx: AudioContext, t: number, step: number): number {
    const preset = this.getCurrentPreset()
    const effectiveMood = this.getEffectiveMood()
    const stepDur = this.getStepDuration(preset, effectiveMood)

    if (effectiveMood === 'victory') return stepDur

    if (effectiveMood === 'camp') {
      const chordIdx = Math.floor(step / 8) % CAMP_CHORDS.length
      const chord = CAMP_CHORDS[chordIdx]
      const sub = step % 8

      if (sub === 0) {
        this.playWarmPad(ctx, chord, t, 8 * stepDur * 1.08, 0.028, 'strings')
        this.playBass(ctx, midiToHz(chord[0] - 12), t, 2.2, 'acoustic', 0.075)
      }

      const arpChoice = CAMP_ARP_PATTERN[sub]
      if (arpChoice >= 0) {
        const arpMidi = chord[arpChoice % chord.length] + (sub >= 4 ? 12 : 0)
        this.playPluck(ctx, midiToHz(arpMidi), t, 0.85, 'harp', 0.055, -0.22)
      }

      if (Math.floor(step / 16) % 2 === 1) {
        const melNote = CAMP_MELODY[step % CAMP_MELODY.length]
        if (melNote !== null) {
          this.playLead(ctx, midiToHz(melNote), t, 0.72, 'flute', 0.048, 0.2)
        }
      }
      return stepDur
    }

    const arr = ARRANGEMENTS[preset.id]

    if (effectiveMood === 'combat' || effectiveMood === 'boss') {
      const isBoss = effectiveMood === 'boss'
      const style = preset.combatStyle
      const seq = COMBAT_OSTINATOS[style][isBoss ? 'boss' : 'combat']
      const bassMidi = arr.combatRootMidi + seq[step % seq.length]
      const beat = step % 8

      const bassTimbre: BassStyle = style === 'synth_pulse' ? 'synth' : style === 'tribal_fire' ? 'cello' : 'cello'
      this.playBass(ctx, midiToHz(bassMidi), t, stepDur * 0.92, bassTimbre, isBoss ? 0.095 : 0.078)

      // Percussion per combat style
      if (style === 'synth_pulse') {
        if (beat === 0 || beat === 4) {
          this.playPercussion(ctx, t, 'war_drum', isBoss ? 0.14 : 0.11, 0)
        } else if (beat === 2 || beat === 6) {
          this.playPercussion(ctx, t, 'brush', 0.065, 0.15)
        }
      } else if (style === 'tribal_fire') {
        if (beat === 0 || beat === 3 || beat === 4 || (isBoss && beat === 6)) {
          this.playPercussion(ctx, t, 'hand_drum', beat === 0 ? 0.14 : 0.095, beat % 2 === 0 ? -0.15 : 0.15)
        }
      } else if (style === 'gothic_clockwork') {
        if (beat === 0 || beat === 4) {
          this.playPercussion(ctx, t, 'war_drum', 0.13, 0)
        }
        if (beat % 2 === 1) {
          this.playPercussion(ctx, t, 'tick', 0.055, 0.18)
        }
      } else {
        if (beat === 0 || beat === 4 || (isBoss && (beat === 2 || beat === 6))) {
          this.playPercussion(ctx, t, 'war_drum', beat === 0 ? 0.14 : 0.095, 0)
        }
      }

      // Chord accent every 2 bars (16 steps) + energetic motif in boss mode
      if (step % 16 === 0) {
        const leadType: LeadTimbre = style === 'synth_pulse' ? 'synth' : style === 'gothic_clockwork' ? 'organ' : 'brass'
        this.playLead(ctx, midiToHz(bassMidi + 19), t, 0.85, leadType, 0.068, -0.2)
        if (isBoss) {
          this.playLead(ctx, midiToHz(bassMidi + 24), t, 1.0, leadType, 0.065, 0.22)
        }
      }
      if (isBoss && (beat === 2 || beat === 5 || beat === 7)) {
        const stabInterval = beat === 2 ? 15 : beat === 5 ? 19 : 22
        this.playPluck(ctx, midiToHz(bassMidi + stabInterval), t, 0.35, arr.pluckTimbre, 0.05, 0.25)
      }
      return stepDur
    }

    // Exploration Mode: bespoke bar feel (4/4 = 8 steps, 3/4 & 6/8 = 6 steps), 4-chord progression
    const barSteps = preset.timeFeel === '4/4' ? 8 : 6
    const barIdx = Math.floor(step / barSteps)
    const chordIdx = barIdx % arr.chords.length
    const chord = arr.chords[chordIdx]
    const sub = step % barSteps

    // Warm pad & deep bass on downbeat of each bar
    if (sub === 0) {
      if (arr.padTimbre !== 'none') {
        this.playWarmPad(ctx, chord, t, barSteps * stepDur * 1.06, 0.032, arr.padTimbre)
      }
      this.playBass(ctx, midiToHz(chord[0] - 12), t, barSteps * stepDur * 0.72, arr.bassStyle, 0.075)
    }

    // Arpeggio / Pluck accompaniment
    if (arr.arpPattern.length > 0) {
      const arpChoice = arr.arpPattern[sub % arr.arpPattern.length]
      if (arpChoice >= 0) {
        const arpMidi = chord[arpChoice % chord.length] + (arr.pluckTimbre === 'celesta' ? 12 : 0)
        this.playPluck(ctx, midiToHz(arpMidi), t, Math.max(0.45, stepDur * 1.9), arr.pluckTimbre, 0.048, -0.26)
      }
    }

    // Call & Response Lead Melody (A across bars 0-1, B across bars 2-3, resting lightly every alternate cycle)
    const cycleNum = Math.floor(barIdx / 4)
    const isAltBreath = cycleNum % 3 === 2 && barIdx % 4 === 0
    if (!isAltBreath) {
      const halfPhraseIdx = step % (barSteps * 2)
      const useB = barIdx % 4 >= 2
      const phrase = useB ? arr.melodyB : arr.melodyA
      const note = phrase[halfPhraseIdx % phrase.length]
      if (note !== null && note !== undefined) {
        const noteDur = Math.max(0.55, stepDur * 2.2)
        this.playLead(ctx, midiToHz(note), t, noteDur, arr.leadTimbre, 0.058, 0.24)
      }
    }

    // Theme-specific subtle percussion pulse
    if (arr.percussion === 'hand_drum') {
      if (sub === 0) {
        this.playPercussion(ctx, t, 'hand_drum', 0.055, -0.15)
      } else if (preset.timeFeel === '6/8' && sub === 3) {
        this.playPercussion(ctx, t, 'hand_drum', 0.04, 0.15)
      } else if (preset.timeFeel === '4/4' && (sub === 3 || sub === 6)) {
        this.playPercussion(ctx, t, 'hand_drum', 0.036, 0.15)
      }
    } else if (arr.percussion === 'brush') {
      if (sub % 2 === 0) {
        this.playPercussion(ctx, t, 'brush', sub === 2 || sub === 6 ? 0.035 : 0.022, 0.18)
      }
    } else if (arr.percussion === 'tick') {
      if (sub % 2 === 0) {
        this.playPercussion(ctx, t, 'tick', sub === 0 ? 0.042 : 0.026, sub % 4 === 0 ? -0.2 : 0.2)
      }
    } else if (arr.percussion === 'war_drum') {
      if (sub === 0 || sub === 4) {
        this.playPercussion(ctx, t, 'war_drum', sub === 0 ? 0.068 : 0.045, 0)
      }
    } else if (arr.percussion === 'synth_kit') {
      if (sub === 0 || sub === 4) {
        this.playPercussion(ctx, t, 'war_drum', 0.058, 0)
      } else if (sub === 2 || sub === 6) {
        this.playPercussion(ctx, t, 'brush', 0.03, 0.15)
      }
    }

    return stepDur
  }

  private playWarmPad(
    ctx: AudioContext,
    chord: number[],
    t: number,
    dur: number,
    peakPerVoice: number,
    timbre: Exclude<PadTimbre, 'none'>
  ): void {
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = timbre === 'synth' ? 1250 : timbre === 'organ' ? 1400 : timbre === 'choir' ? 1100 : 1350
    lp.Q.value = 0.55

    const g = ctx.createGain()
    const attack = Math.min(0.65, dur * 0.25)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peakPerVoice, t + attack)
    g.gain.setTargetAtTime(0.0001, t + Math.max(attack, dur * 0.72), Math.max(0.18, dur * 0.16))

    lp.connect(g)
    audioMixer.connectMusicNode(g, { pan: 0, reverbSend: 0.48 })

    const stopAt = t + dur + 0.4
    for (let i = 0; i < chord.length; i++) {
      const freq = midiToHz(chord[i])
      const oscA = ctx.createOscillator()
      const oscB = ctx.createOscillator()
      oscA.type = timbre === 'synth' || timbre === 'strings' ? 'sawtooth' : 'triangle'
      oscB.type = timbre === 'choir' || timbre === 'rhodes' ? 'sine' : 'triangle'
      oscA.frequency.setValueAtTime(freq * 0.9965, t)
      oscB.frequency.setValueAtTime(freq * 1.0035, t)

      const vGain = ctx.createGain()
      vGain.gain.value = 0.55 / Math.sqrt(chord.length)
      oscA.connect(vGain)
      oscB.connect(vGain)
      vGain.connect(lp)

      oscA.start(t)
      oscB.start(t)
      oscA.stop(stopAt)
      oscB.stop(stopAt)
    }
  }

  private playPluck(
    ctx: AudioContext,
    freq: number,
    t: number,
    dur: number,
    timbre: PluckTimbre,
    peak: number,
    pan: number
  ): void {
    const osc = ctx.createOscillator()
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = timbre === 'synth_arp' ? 1.6 : 0.7

    const g = ctx.createGain()

    if (timbre === 'harpsichord' || timbre === 'synth_arp') {
      osc.type = 'sawtooth'
      lp.frequency.setValueAtTime(Math.min(4400, freq * 5.2), t)
      lp.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 1.35), t + Math.min(0.24, dur * 0.6))
    } else if (timbre === 'oud' || timbre === 'lute') {
      osc.type = 'triangle'
      lp.frequency.setValueAtTime(Math.min(3600, freq * 4.5), t)
      lp.frequency.exponentialRampToValueAtTime(Math.max(100, freq * 1.4), t + 0.16)
    } else if (timbre === 'marimba' || timbre === 'celesta' || timbre === 'rhodes') {
      osc.type = 'sine'
      lp.frequency.value = Math.min(4800, freq * 4.0)
      const overtone = ctx.createOscillator()
      const og = ctx.createGain()
      overtone.type = 'sine'
      overtone.frequency.setValueAtTime(timbre === 'marimba' ? freq * 4 : freq * 2, t)
      og.gain.setValueAtTime(0.22, t)
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
      overtone.connect(og)
      og.connect(lp)
      overtone.start(t)
      overtone.stop(t + 0.11)
    } else {
      // harp
      osc.type = 'triangle'
      lp.frequency.setValueAtTime(Math.min(3200, freq * 3.8), t)
      lp.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 1.5), t + 0.2)
    }

    osc.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peak, t + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(lp)
    lp.connect(g)
    audioMixer.connectMusicNode(g, { pan, reverbSend: 0.36 })

    osc.start(t)
    osc.stop(t + dur + 0.03)
  }

  private playLead(
    ctx: AudioContext,
    freq: number,
    t: number,
    dur: number,
    timbre: LeadTimbre,
    peak: number,
    pan: number
  ): void {
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = 0.65

    const g = ctx.createGain()
    const attack = timbre === 'celesta' || timbre === 'harp' || timbre === 'oud' || timbre === 'rhodes' ? 0.018 : 0.075
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peak, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    lp.connect(g)
    audioMixer.connectMusicNode(g, { pan, reverbSend: 0.44 })

    const osc = ctx.createOscillator()
    osc.frequency.setValueAtTime(freq, t)

    if (timbre === 'flute') {
      osc.type = 'triangle'
      lp.frequency.value = Math.min(2600, freq * 3.0)
      const vib = ctx.createOscillator()
      const vibGain = ctx.createGain()
      vib.frequency.value = 5.2
      vibGain.gain.value = freq * 0.009
      vib.connect(vibGain)
      vibGain.connect(osc.frequency)
      vib.start(t + 0.12)
      vib.stop(t + dur + 0.03)
    } else if (timbre === 'brass') {
      osc.type = 'sawtooth'
      lp.frequency.setValueAtTime(Math.max(180, freq * 1.4), t)
      lp.frequency.linearRampToValueAtTime(Math.min(3200, freq * 3.8), t + Math.min(0.14, dur * 0.3))
      lp.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.8), t + dur)
    } else if (timbre === 'synth') {
      osc.type = 'sawtooth'
      lp.frequency.value = Math.min(3400, freq * 3.6)
      const osc2 = ctx.createOscillator()
      osc2.type = 'sawtooth'
      osc2.frequency.setValueAtTime(freq * 1.005, t)
      osc2.connect(lp)
      osc2.start(t)
      osc2.stop(t + dur + 0.03)
    } else if (timbre === 'organ') {
      osc.type = 'triangle'
      lp.frequency.value = Math.min(2800, freq * 3.5)
      const h2 = ctx.createOscillator()
      const h2g = ctx.createGain()
      h2.type = 'sine'
      h2.frequency.setValueAtTime(freq * 2, t)
      h2g.gain.value = 0.4
      h2.connect(h2g)
      h2g.connect(lp)
      h2.start(t)
      h2.stop(t + dur + 0.03)
    } else if (timbre === 'celesta' || timbre === 'rhodes') {
      osc.type = 'sine'
      lp.frequency.value = 4200
      const bell = ctx.createOscillator()
      const bg = ctx.createGain()
      bell.type = 'sine'
      bell.frequency.setValueAtTime(timbre === 'celesta' ? freq * 3 : freq * 2, t)
      bg.gain.setValueAtTime(0.28, t)
      bg.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.22, dur * 0.45))
      bell.connect(bg)
      bg.connect(lp)
      bell.start(t)
      bell.stop(t + Math.min(0.24, dur * 0.5))
    } else {
      osc.type = 'triangle'
      lp.frequency.value = Math.min(3200, freq * 3.4)
    }

    osc.connect(lp)
    osc.start(t)
    osc.stop(t + dur + 0.03)
  }

  private playBass(
    ctx: AudioContext,
    freq: number,
    t: number,
    dur: number,
    style: BassStyle,
    peak: number
  ): void {
    const safeFreq = Math.max(32, freq)
    const osc = ctx.createOscillator()
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = style === 'synth' ? 1.4 : 0.6

    if (style === 'sub') {
      osc.type = 'sine'
      lp.frequency.value = 260
    } else if (style === 'acoustic') {
      osc.type = 'triangle'
      lp.frequency.setValueAtTime(520, t)
      lp.frequency.exponentialRampToValueAtTime(180, t + Math.min(0.25, dur * 0.6))
    } else if (style === 'cello') {
      osc.type = 'sawtooth'
      lp.frequency.value = 420
    } else {
      osc.type = 'sawtooth'
      lp.frequency.setValueAtTime(760, t)
      lp.frequency.exponentialRampToValueAtTime(240, t + Math.min(0.2, dur * 0.7))
    }

    osc.frequency.setValueAtTime(safeFreq, t)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peak, t + 0.018)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(lp)
    lp.connect(g)
    audioMixer.connectMusicNode(g, { pan: 0, reverbSend: 0.08 })
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  private playPercussion(
    ctx: AudioContext,
    t: number,
    kind: Exclude<PercussionStyle, 'none'>,
    peak: number,
    pan: number
  ): void {
    if (kind === 'war_drum') {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(108, t)
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.2)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(peak, t + 0.008)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25)
      osc.connect(g)
      audioMixer.connectMusicNode(g, { pan, reverbSend: 0.18 })
      osc.start(t)
      osc.stop(t + 0.27)
    } else if (kind === 'hand_drum') {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(175, t)
      osc.frequency.exponentialRampToValueAtTime(78, t + 0.11)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(peak, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
      osc.connect(g)
      audioMixer.connectMusicNode(g, { pan, reverbSend: 0.15 })
      osc.start(t)
      osc.stop(t + 0.16)
    } else if (kind === 'tick') {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(1250, t)
      osc.frequency.exponentialRampToValueAtTime(620, t + 0.028)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(peak, t + 0.002)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04)
      osc.connect(g)
      audioMixer.connectMusicNode(g, { pan, reverbSend: 0.12 })
      osc.start(t)
      osc.stop(t + 0.05)
    } else {
      // brush / synth soft snare
      const buf = audioMixer.getNoiseBuffer('pink', 0.25)
      if (!buf) return
      const src = ctx.createBufferSource()
      src.buffer = buf
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = kind === 'synth_kit' ? 1850 : 2200
      bp.Q.value = 0.85
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(peak, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.095)
      src.connect(bp)
      bp.connect(g)
      audioMixer.connectMusicNode(g, { pan, reverbSend: 0.2 })
      src.start(t, Math.random() * 0.1)
      src.stop(t + 0.11)
    }
  }

  public stop(): void {
    if (this.streamEl) {
      this.streamEl.pause()
      this.streamEl.src = ''
      this.streamEl = null
      this.streamReady = false
    }
    if (this.schedulerId) {
      clearInterval(this.schedulerId)
      this.schedulerId = null
    }
    if (this.victoryTimeout) {
      clearTimeout(this.victoryTimeout)
      this.victoryTimeout = null
    }
  }
}

export const musicEngine = new MusicEngineManager()
