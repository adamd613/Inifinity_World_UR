/**
 * Audio System Verification Suite:
 *  - All 27 map themes map cleanly to valid distinct soundtracks across all 16 presets
 *  - Soundtrack preset override ('auto' vs pinned) and musicDynamicCombat toggle behavior
 *  - AudioConfig validation, defaults, clamping, and invalid-input fallbacks
 *  - AmbienceEngine profiles across all 27 themes + weather layers maintain gentle gain ceilings
 *  - Headless Node safety for MusicEngine, AmbienceEngine, and AudioMixer spatial APIs
 */
import assert from 'node:assert/strict'
import { THEMES, WEATHER_TYPES } from '../shared/sceneBuilder'
import type { Theme } from '../shared/types'
import {
  audioMixer,
  AMBIENCE_INTENSITY_GAIN,
  VALID_AMBIENCE_INTENSITIES,
  VALID_MUSIC_PRESET_IDS,
} from '../src/audio/AudioMixer'
import { ambienceEngine, resolveAmbienceProfile } from '../src/audio/AmbienceEngine'
import {
  MUSIC_PRESETS,
  musicEngine,
  resolveMusicState,
  resolveThemeSoundtrack,
} from '../src/audio/MusicEngine'

console.log('=== Running Audio System Verification Suite ===')

const originalCfg = audioMixer.getConfig()

// 1. Default AudioConfig values & gentler ambience balance
assert.ok(originalCfg.ambienceVolume <= 0.3, `Expected gentler default ambienceVolume <= 0.3, got ${originalCfg.ambienceVolume}`)
assert.equal(originalCfg.ambienceIntensity, 'balanced')
assert.equal(originalCfg.ambienceDetailsEnabled, true)
assert.equal(originalCfg.musicPreset, 'auto')
assert.equal(originalCfg.musicDynamicCombat, true)
assert.equal(VALID_MUSIC_PRESET_IDS.length, 17)
assert.equal(VALID_AMBIENCE_INTENSITIES.length, 3)
assert.ok(AMBIENCE_INTENSITY_GAIN.subtle < AMBIENCE_INTENSITY_GAIN.balanced)
assert.ok(AMBIENCE_INTENSITY_GAIN.balanced < AMBIENCE_INTENSITY_GAIN.immersive)
console.log('✅ Default AudioConfig balance & constants verified')

// 2. All 27 themes map to valid soundtracks and cover all 16 presets
const coveredPresets = new Set<string>()
for (const theme of THEMES) {
  const track = resolveThemeSoundtrack(theme)
  assert.ok(track.id, `${theme}: missing soundtrack id`)
  assert.ok(track.name.length > 0, `${theme}: missing soundtrack name`)
  assert.ok(track.bpm >= 60 && track.bpm <= 140, `${theme}: unexpected BPM ${track.bpm}`)
  coveredPresets.add(track.id)
}
assert.equal(
  coveredPresets.size,
  MUSIC_PRESETS.length,
  `Expected all ${MUSIC_PRESETS.length} presets covered across ${THEMES.length} themes, covered ${coveredPresets.size}`
)

const flagshipThemes: Theme[] = [
  'tavern',
  'forest',
  'crypt',
  'cavern',
  'temple',
  'castle',
  'sanguine',
  'ocean',
  'desert',
  'glacier',
  'volcano',
  'steampunk',
  'cyberpunk',
  'city',
  'space',
  'dessert',
]
const flagshipIds = new Set(flagshipThemes.map((t) => resolveThemeSoundtrack(t).id))
assert.equal(flagshipIds.size, 16, 'All 16 flagship map themes should produce 16 unique soundtracks')
console.log(`✅ All ${THEMES.length} themes map cleanly across ${MUSIC_PRESETS.length} distinct soundtracks`)

// 3. Preset override & auto fallback
assert.equal(resolveThemeSoundtrack('forest', 'auto').id, 'emerald_wilds')
assert.equal(resolveThemeSoundtrack('forest', 'neon_arcology').id, 'neon_arcology')
assert.equal(resolveThemeSoundtrack('desert', 'sugarplum_waltz').id, 'sugarplum_waltz')
console.log('✅ Soundtrack preset auto-matching and manual override verified')

// 4. AudioConfig validation & invalid value fallbacks
const updated = audioMixer.updateConfig({
  musicPreset: 'crimson_nocturne',
  musicDynamicCombat: false,
  ambienceIntensity: 'subtle',
  ambienceDetailsEnabled: false,
  ambienceVolume: 1.8, // should clamp to 1
})
assert.equal(updated.musicPreset, 'crimson_nocturne')
assert.equal(updated.musicDynamicCombat, false)
assert.equal(updated.ambienceIntensity, 'subtle')
assert.equal(updated.ambienceDetailsEnabled, false)
assert.equal(updated.ambienceVolume, 1)

const fallbackTest = audioMixer.updateConfig({
  musicPreset: 'nonexistent_preset' as any,
  ambienceIntensity: 'extreme_loud' as any,
})
assert.equal(fallbackTest.musicPreset, 'crimson_nocturne', 'Invalid musicPreset should fall back cleanly')
assert.equal(fallbackTest.ambienceIntensity, 'subtle', 'Invalid ambienceIntensity should fall back cleanly')
console.log('✅ AudioConfig persistence validation, clamping, and fallbacks verified')

// 5. MusicEngine state, Dynamic Combat toggle, and Live Track Info + Subscriptions
let notifyCount = 0
const unsubMusic = musicEngine.subscribe(() => {
  notifyCount++
})

audioMixer.updateConfig({ musicPreset: 'auto', musicDynamicCombat: false })
musicEngine.setTheme('cyberpunk')
musicEngine.setMood(resolveMusicState(true, true, false)) // 'boss' requested while musicDynamicCombat is false
const trackNoCombat = musicEngine.getActiveTrackInfo()
assert.equal(trackNoCombat.preset.id, 'neon_arcology')
assert.equal(trackNoCombat.mood, 'boss')
assert.equal(trackNoCombat.effectiveMood, 'exploration', 'Dynamic combat OFF must keep effectiveMood in exploration')
assert.equal(trackNoCombat.isOverride, false)

audioMixer.updateConfig({ musicDynamicCombat: true, musicPreset: 'tavern_hearth' })
const trackWithCombat = musicEngine.getActiveTrackInfo()
assert.equal(trackWithCombat.preset.id, 'tavern_hearth')
assert.equal(trackWithCombat.effectiveMood, 'boss', 'Dynamic combat ON must restore boss mood')
assert.equal(trackWithCombat.isOverride, true)

musicEngine.setMood('camp')
assert.equal(musicEngine.getActiveTrackInfo().effectiveMood, 'camp')
assert.ok(notifyCount >= 2, 'Expected MusicEngine subscribers to receive track/mood updates')
unsubMusic()
console.log('✅ MusicEngine Dynamic Combat toggle, overrides, and subscriptions verified')

// 6. Gentle ambience profiles across all 27 themes and weather types
for (const theme of THEMES) {
  for (const weather of WEATHER_TYPES) {
    const profile = resolveAmbienceProfile(theme, weather, false)
    assert.ok(profile.layers.length >= 1, `${theme}/${weather}: expected at least 1 ambience layer`)
    for (const layer of profile.layers) {
      assert.ok(
        layer.gain > 0 && layer.gain <= 0.25,
        `${theme}/${weather}: layer ${layer.kind} gain ${layer.gain} exceeds gentle ceiling 0.25`
      )
    }
  }
}
const campRainProfile = resolveAmbienceProfile('forest', 'rain', true)
assert.ok(campRainProfile.layers.some((l) => l.kind === 'hearth_fire'))
assert.ok(campRainProfile.layers.some((l) => l.kind === 'rain_patter'))
console.log(`✅ Ambience profiles for all ${THEMES.length} themes x ${WEATHER_TYPES.length} weathers remain gentle and valid`)

// 7. Headless Node safety checks
musicEngine.previewSoundtrack('desert_mirage')
musicEngine.playVictorySting()
musicEngine.stop()
ambienceEngine.setScene('tavern', 'none', false)
ambienceEngine.setScene('ocean', 'heavy_storm', false)
ambienceEngine.stop()
audioMixer.updateConfig(originalCfg)
console.log('✅ Headless Node safety verified across MusicEngine, AmbienceEngine, and AudioMixer')
console.log('=== ALL AUDIO SYSTEM CHECKS PASSED! ===')
