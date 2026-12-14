/**
 * Phase 1 Verification Suite:
 *  - Procedural Atmosphere & Art-Direction Schema (27 themes + narrative cue inference)
 *  - sanitizeSpec + generateScene round-trip for skyPreset, weather, landmarkVista, focalPoint
 *  - GEMINI_TOOLS_CONFIG change_scene schema coverage
 *  - AtmosphereBuilder pure helpers (resolveSkyPalette, resolveWeatherProfile)
 *  - Headless-safe Web Audio engine (AudioMixer, AmbienceEngine, MusicEngine, SoundFX)
 */
import assert from 'node:assert/strict'
import {
  THEMES,
  SKY_PRESETS,
  WEATHER_TYPES,
  LANDMARK_VISTAS,
  resolveDefaultAtmosphere,
  sanitizeSpec,
  generateScene,
} from '../shared/sceneBuilder'
import { GEMINI_TOOLS_CONFIG } from '../shared/aiGeminiShared'
import { resolveSkyPalette, resolveWeatherProfile } from '../src/engine/AtmosphereBuilder'
import { audioMixer, resolveAcousticProfile } from '../src/audio/AudioMixer'
import { resolveAmbienceProfile, ambienceEngine } from '../src/audio/AmbienceEngine'
import { resolveMusicState, musicEngine } from '../src/audio/MusicEngine'
import { soundFX } from '../src/audio/SoundFX'

console.log('=== [Phase 1] Running Atmosphere & Audio Verification Suite ===')

// 1. All 27 themes resolve valid skyPreset, weather, landmarkVista, and hasGodRays
for (const theme of THEMES) {
  const atmos = resolveDefaultAtmosphere(theme)
  assert.ok(SKY_PRESETS.includes(atmos.skyPreset), `${theme}: invalid skyPreset ${atmos.skyPreset}`)
  assert.ok(WEATHER_TYPES.includes(atmos.weather), `${theme}: invalid weather ${atmos.weather}`)
  assert.ok(LANDMARK_VISTAS.includes(atmos.landmarkVista), `${theme}: invalid landmarkVista ${atmos.landmarkVista}`)
  assert.equal(typeof atmos.hasGodRays, 'boolean')
}
console.log(`✅ All ${THEMES.length} themes resolve valid default atmosphere presets`)

// 2. Narrative keyword inference
const bloodMoonAtmos = resolveDefaultAtmosphere('ruins', 'dark', 'Shattered Spire under a Crimson Blood Moon and raging thunderstorm')
assert.equal(bloodMoonAtmos.skyPreset, 'blood_moon')
assert.equal(bloodMoonAtmos.landmarkVista, 'cathedral_spires')

const stormAtmos = resolveDefaultAtmosphere('forest', 'misty', 'Tempest over the Waterfall Cliff')
assert.equal(stormAtmos.skyPreset, 'storm_tempest')
assert.equal(stormAtmos.weather, 'heavy_storm')
assert.equal(stormAtmos.landmarkVista, 'waterfall_cliff')

const auroraAtmos = resolveDefaultAtmosphere('mountain', 'bright', 'Aurora over the Frozen World Tree')
assert.equal(auroraAtmos.skyPreset, 'aurora_borealis')
assert.equal(auroraAtmos.landmarkVista, 'world_tree')
console.log('✅ Narrative atmosphere cue inference works cleanly')

// 3. sanitizeSpec + generateScene round-trip for art-direction fields
const rawSpec = sanitizeSpec(
  {
    name: 'Moonlit Bastion',
    description: 'Ancient ramparts overlooking a stormy sea.',
    theme: 'castle',
    layout: 'compound',
    size: 'medium',
    mood: 'eerie',
    skyPreset: 'crimson_eclipse',
    weather: 'heavy_storm',
    landmarkVista: 'distant_citadel',
    focalPoint: { x: 10, z: 4 },
  },
  'castle'
)
assert.equal(rawSpec.skyPreset, 'crimson_eclipse')
assert.equal(rawSpec.weather, 'heavy_storm')
assert.equal(rawSpec.landmarkVista, 'distant_citadel')
assert.deepEqual(rawSpec.focalPoint, { x: 10, z: 4 })

const bp = generateScene(rawSpec, 'phase1_test_scene')
assert.equal(bp.ambient.skyPreset, 'crimson_eclipse')
assert.equal(bp.ambient.weather, 'heavy_storm')
assert.equal(bp.ambient.landmarkVista, 'distant_citadel')
assert.deepEqual(bp.focalPoint, { x: 10, z: 4 })
console.log('✅ sanitizeSpec + generateScene preserve skyPreset, weather, landmarkVista, and focalPoint')

// 4. GEMINI_TOOLS_CONFIG change_scene schema exposes new art-direction parameters
const changeSceneTool = GEMINI_TOOLS_CONFIG[0].functionDeclarations.find((f) => f.name === 'change_scene')
assert.ok(changeSceneTool, 'change_scene tool must exist')
const props = (changeSceneTool.parametersJsonSchema as any).properties
assert.ok(props.skyPreset?.enum?.includes('blood_moon'), 'change_scene missing skyPreset enum')
assert.ok(props.weather?.enum?.includes('heavy_storm'), 'change_scene missing weather enum')
assert.ok(props.landmarkVista?.enum?.includes('waterfall_cliff'), 'change_scene missing landmarkVista enum')
console.log('✅ GEMINI_TOOLS_CONFIG change_scene exposes skyPreset, weather, and landmarkVista')

// 5. AtmosphereBuilder pure helpers
const skyPal = resolveSkyPalette('aurora_borealis', bp)
assert.equal(skyPal.celestialMode, 4)
assert.equal(skyPal.isInterior, false)
const interiorPal = resolveSkyPalette('auto', generateScene(sanitizeSpec({ name: 'Deep Crypt', description: 'Dark tomb', theme: 'crypt', layout: 'room', size: 'small', mood: 'dark' })))
assert.equal(interiorPal.isInterior, true)

const stormProf = resolveWeatherProfile('heavy_storm', 'ocean')
assert.equal(stormProf.hasLightning, true)
assert.equal(stormProf.hasRainStreaks, true)
console.log('✅ AtmosphereBuilder sky palette & weather profile helpers verified')

// 6. Headless Node safety & pure state resolution for Audio system
const acousticCavern = resolveAcousticProfile('crypt')
assert.equal(acousticCavern.profile, 'cavern')
assert.ok(acousticCavern.reverbWet > 0.25)

const ambCamp = resolveAmbienceProfile('forest', 'rain', true)
assert.ok(ambCamp.layers.some((l) => l.kind === 'hearth_fire'))
assert.ok(ambCamp.layers.some((l) => l.kind === 'rain_patter'))

assert.equal(resolveMusicState(false, false, true), 'camp')
assert.equal(resolveMusicState(true, false, false), 'combat')
assert.equal(resolveMusicState(true, true, false), 'boss')
assert.equal(resolveMusicState(false, false, false), 'exploration')

// Confirm headless Web Audio calls do not throw in Node
const prevCfg = audioMixer.getConfig()
audioMixer.updateConfig({ masterVolume: 0.75 })
assert.equal(audioMixer.getConfig().masterVolume, 0.75)
audioMixer.updateConfig(prevCfg)
audioMixer.setNarratorDucking(true)
audioMixer.setNarratorDucking(false)
ambienceEngine.setScene('forest', 'rain', false)
ambienceEngine.stop()
musicEngine.setTheme('volcano')
musicEngine.setMood('boss')
musicEngine.stop()
soundFX.playClick()
soundFX.playFootstep('water')
soundFX.playLightningSpell()
soundFX.playRadiantSpell()
soundFX.playNecroticSpell()
soundFX.playEldritchSpell()
soundFX.playPsychicSpell()
soundFX.playExplosion()
soundFX.playThunder()
soundFX.playStoneGrind()
soundFX.playPressurePlate()
soundFX.playChimeBell(2)
soundFX.playLeverClank()
soundFX.playDoorOpen()
soundFX.playLockpick()
soundFX.playPerceptionChime()
soundFX.playPuzzleSolved()
soundFX.playWaterDrain()
console.log('✅ Headless audio mixer, ambience, music, and all Foley SFX methods verified safe')
console.log('=== [Phase 1] ALL CHECKS PASSED! ===')
