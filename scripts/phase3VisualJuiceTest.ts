import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import type { Entity, SceneBlueprint } from '../shared/types'
import { resolveUnitVisualSpec, CREATURE_TEMPLATE_MAP } from '../src/engine/CharacterAssembler'
import { resolveBiomePropSpec } from '../src/engine/PropInstancer'
import { StatusVfxManager } from '../src/engine/StatusVfxManager'
import { CameraTraumaState, HitStopState } from '../src/engine/CombatJuice'
import { buildSceneStoryDecals, CombatDecalPool } from '../src/engine/DecalBuilder'

console.log('Running Phase 3 Visual Assets, Status VFX, Combat Juice & Decals Tests...')

const PUBLIC_DIR = path.resolve(process.cwd(), 'public')
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'assets', 'manifest.json')

interface ParsedGlb {
  nodes: Array<{ name?: string; mesh?: number }>
  meshes?: Array<{ primitives: Array<{ attributes: Record<string, number> }> }>
  skins?: unknown[]
  animations?: Array<{ name?: string }>
  extensionsRequired?: string[]
}

function readGlbJson(relUrl: string): { parsed: ParsedGlb; byteLength: number } {
  const fullPath = path.join(PUBLIC_DIR, relUrl.replace(/^\//, ''))
  assert.ok(fs.existsSync(fullPath), `Missing GLB file: ${fullPath}`)
  const buf = fs.readFileSync(fullPath)
  assert.ok(buf.byteLength > 20, `GLB too small: ${fullPath}`)
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `Invalid GLTF magic in ${relUrl}`)
  assert.equal(buf.readUInt32LE(4), 2, `Expected GLTF v2 in ${relUrl}`)
  const jsonLen = buf.readUInt32LE(12)
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, `First GLB chunk must be JSON in ${relUrl}`)
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8').replace(/\0+$/, '')
  return {
    parsed: JSON.parse(jsonStr) as ParsedGlb,
    byteLength: buf.byteLength,
  }
}

function hasVertexColorAttr(parsed: ParsedGlb): boolean {
  return (parsed.meshes || []).some((m) =>
    (m.primitives || []).some((p) => typeof p.attributes?.COLOR_0 === 'number')
  )
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))

// 1. Validate 8 new bespoke creature families (Draco, skinned, 6 clips, COLOR_0 vertex AO)
const newCreatureFamilies = [
  'owlbear',
  'displacer_beast',
  'gelatinous_cube',
  'ancient_treant',
  'hydra_serpent',
  'dire_wolf',
  'basilisk_lizard',
  'lich_wraith',
] as const
const reqCreatureAnims = ['idle', 'walk', 'attack_melee', 'cast_spell', 'hit_flinch', 'downed']

for (const fam of newCreatureFamilies) {
  const relUrl = manifest.packs?.creatures?.[fam]
  assert.equal(relUrl, `/assets/creatures/${fam}.glb`, `Missing manifest entry for creature ${fam}`)
  const { parsed, byteLength } = readGlbJson(relUrl)
  assert.ok(byteLength > 5_000 && byteLength < 200_000, `${fam} size out of range: ${byteLength}`)
  assert.ok(parsed.extensionsRequired?.includes('KHR_draco_mesh_compression'), `${fam} missing Draco compression`)
  assert.ok((parsed.skins?.length ?? 0) >= 1, `${fam} missing skin rig`)
  assert.ok(hasVertexColorAttr(parsed), `${fam} missing COLOR_0 baked vertex-AO attribute`)
  const clipNames = new Set((parsed.animations || []).map((a) => a.name))
  for (const req of reqCreatureAnims) {
    assert.ok(clipNames.has(req), `${fam} missing NLA clip "${req}"`)
  }
}

// Verify iconic template routing to the new bespoke rigs
const templateToFamily: Record<string, string> = {
  owlbear: 'owlbear',
  dread_bear: 'dread_bear',
  displacer_beast: 'displacer_beast',
  gelatinous_cube: 'gelatinous_cube',
  ancient_treant: 'ancient_treant',
  swamp_hydra: 'hydra_serpent',
  shadow_direwolf: 'dire_wolf',
  gnoll_hunter: 'gnoll_warrior',
  basilisk: 'basilisk_lizard',
  sepulcher_lich: 'lich_wraith',
  void_archon: 'lich_wraith',
}
for (const [tmpl, expectedFam] of Object.entries(templateToFamily)) {
  assert.equal(
    CREATURE_TEMPLATE_MAP[tmpl as keyof typeof CREATURE_TEMPLATE_MAP].packKey,
    expectedFam,
    `Template ${tmpl} should route to ${expectedFam}`
  )
  const spec = resolveUnitVisualSpec({ faction: 'enemy', template: tmpl } as Partial<Entity>, 'crypt')
  assert.equal(spec.packKey, expectedFam)
}

// Verify vertex colors are also baked onto humanoid & existing prop GLBs
for (const hum of ['humanoid_average', 'humanoid_bulky', 'humanoid_slender', 'humanoid_robed']) {
  const { parsed } = readGlbJson(manifest.packs.characters[hum])
  assert.ok(hasVertexColorAttr(parsed), `${hum} missing COLOR_0 vertex-AO attribute`)
}

// 2. Validate 4 new biome/tactical prop packs + PropInstancer resolution
const newPropPacks: Record<string, string[]> = {
  biome_tactical: [
    'prop_oil_barrel',
    'prop_water_barrel',
    'prop_siege_catapult',
    'prop_ballista_turret',
    'prop_merchant_wagon',
    'prop_wooden_watchtower',
    'prop_banner_war_standard',
    'prop_camp_tent_pavilion',
    'prop_gibbet_cage',
    'it_hanging_chandelier',
    'it_siege_ballista',
    'it_bear_trap',
    'it_tripwire',
    'it_arcane_mine',
  ],
  biome_urban_cyber: [
    'prop_street_light',
    'prop_cyber_street_light',
    'prop_city_car',
    'prop_hover_car',
    'prop_market_stall',
    'prop_cyber_kiosk',
    'prop_concrete_barrier',
    'prop_energy_barrier',
    'prop_gas_lamp',
  ],
  biome_gothic_castle: [
    'prop_coffin_gothic',
    'prop_blood_fountain',
    'prop_iron_maiden',
    'prop_soul_cage',
    'prop_holy_font',
    'prop_incense_burner',
    'prop_celestial_orrery',
    'prop_wing_reliquary',
  ],
  biome_wilderness_extra: [
    'prop_windmill',
    'prop_scarecrow',
    'prop_split_rail_fence',
    'prop_totem_pole',
    'prop_ancient_menhir',
    'prop_witch_cauldron',
    'prop_desert_tent',
    'prop_tiki_torch',
  ],
}

for (const [packKey, expectedNodes] of Object.entries(newPropPacks)) {
  const relUrl = manifest.packs?.props?.[packKey]
  assert.equal(relUrl, `/assets/props/${packKey}.glb`, `Missing manifest entry for prop pack ${packKey}`)
  const { parsed, byteLength } = readGlbJson(relUrl)
  assert.ok(byteLength > 5_000 && byteLength < 200_000, `${packKey} size out of range: ${byteLength}`)
  assert.ok(parsed.extensionsRequired?.includes('KHR_draco_mesh_compression'), `${packKey} missing Draco`)
  assert.ok(hasVertexColorAttr(parsed), `${packKey} missing COLOR_0 baked vertex-AO attribute`)
  const nodeNames = new Set((parsed.nodes || []).map((n) => n.name))
  for (const node of expectedNodes) {
    assert.ok(nodeNames.has(node), `${packKey}.glb missing node "${node}"`)
  }
}

assert.equal(resolveBiomePropSpec({ type: 'oil_barrel', x: 1, z: 1 }, 'crypt')?.nodeName, 'prop_oil_barrel')
assert.equal(resolveBiomePropSpec({ type: 'water_barrel', x: 1, z: 1 }, 'tavern')?.nodeName, 'prop_water_barrel')
assert.equal(resolveBiomePropSpec({ type: 'cyber_kiosk', x: 1, z: 1 }, 'cyberpunk')?.nodeName, 'prop_cyber_kiosk')
assert.equal(resolveBiomePropSpec({ type: 'blood_fountain', x: 1, z: 1 }, 'sanguine')?.nodeName, 'prop_blood_fountain')
assert.equal(resolveBiomePropSpec({ type: 'windmill', x: 1, z: 1 }, 'plains')?.nodeName, 'prop_windmill')
assert.equal(resolveBiomePropSpec({ type: 'coffin', x: 1, z: 1 }, 'sanguine')?.packKey, 'biome_gothic_castle')

// 3. Headless StatusVfxManager test
{
  const vfx = new StatusVfxManager()
  const unitRoot = new THREE.Group()
  const condList = ['burning', 'poisoned', 'frozen', 'stunned', 'blessed', 'warded', 'raged', 'hasted', 'hexed']
  vfx.syncUnit('u1', unitRoot, condList)
  assert.equal(vfx.getActiveEffectKeys('u1').length, 9, 'Should spawn all 9 distinct status VFX overlays')

  // Verify G-buffer exclusion flag on container and every mesh
  const container = unitRoot.children[0]
  assert.equal(container.userData.skipPostGbufferSubtree, true)
  let meshCount = 0
  container.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount++
      assert.equal(obj.userData.excludeFromPostGbuffer, true, 'Status VFX mesh must exclude from post G-buffer')
    }
  })
  assert.ok(meshCount > 15, `Expected status VFX meshes, got ${meshCount}`)

  vfx.update(0.016, 1.5)
  vfx.syncUnit('u1', unitRoot, ['burning', 'stunned'])
  assert.deepEqual(vfx.getActiveEffectKeys('u1'), ['burning', 'stunned'])

  vfx.removeUnit('u1')
  assert.equal(vfx.getActiveEffectKeys('u1').length, 0)
  assert.equal(unitRoot.children.length, 0)
  vfx.dispose()
}

// 4. Headless DecalBuilder test
{
  const bp: SceneBlueprint = {
    id: 'phase3_decal_test',
    name: 'Test Crypt',
    description: 'Crypt test arena',
    theme: 'crypt',
    width: 14,
    depth: 14,
    floorColor: '#2a2d34',
    ambient: {
      skyColor: '#111827',
      groundColor: '#0f172a',
      fogColor: '#1e293b',
      fogDensity: 0.02,
      sunColor: '#e2e8f0',
      sunIntensity: 0.7,
      timeOfDay: 'night',
    },
    obstacles: [{ type: 'pillar', x: 3, z: 3 }],
    interactables: [],
    lights: [],
    partySpawns: [{ x: 2, z: 2 }],
    enemies: [],
    npcs: [],
    exits: [],
    heights: Array.from({ length: 14 * 14 }, (_, i) => (i === 0 ? -2 : 0)),
  }

  const storyHigh = buildSceneStoryDecals(bp, () => 0, { maxCount: 36 })
  assert.equal(storyHigh.userData.skipPostGbufferSubtree, true)
  assert.ok(storyHigh.children.length > 0 && storyHigh.children.length <= 36)
  for (const ch of storyHigh.children) {
    assert.equal(ch.userData.excludeFromPostGbuffer, true)
  }

  const storyPerf = buildSceneStoryDecals(bp, () => 0, { maxCount: 18 })
  assert.ok(storyPerf.children.length <= 18)

  const pool = new CombatDecalPool(40)
  for (let i = 0; i < 55; i++) {
    pool.stamp(i % 10, Math.floor(i / 10), 0, i % 2 === 0 ? 'blood' : 'scorch', 1.1)
  }
  assert.equal(pool.count, 40, 'CombatDecalPool must cap ring buffer at 40 decals')
  assert.equal(pool.group.children.length, 40)
  pool.clear()
  assert.equal(pool.count, 0)
  pool.dispose()
}

// 5. Headless CombatJuice test (CameraTraumaState + HitStopState)
{
  const trauma = new CameraTraumaState()
  trauma.addTrauma(0.65, { x: 1, z: 0 })
  const firstStep = trauma.step(0.016, 0.5)
  assert.ok(firstStep.shakeIntensity > 0.3, 'Trauma should trigger strong shake')
  assert.ok(Math.abs(firstStep.offsetX) + Math.abs(firstStep.offsetY) + Math.abs(firstStep.offsetZ) > 0)

  let settled = firstStep
  for (let i = 0; i < 30; i++) {
    settled = trauma.step(0.05, 1.0 + i * 0.05)
  }
  assert.equal(settled.shakeIntensity, 0, 'Trauma must decay cleanly to 0')
  assert.equal(settled.offsetX, 0)

  const hitStop = new HitStopState()
  hitStop.trigger(0.06)
  const freeze1 = hitStop.consumeDelta(0.016)
  assert.equal(freeze1.active, true)
  assert.equal(freeze1.simDelta, 0, 'During hit-stop window simDelta must be frozen at 0')
  const freeze2 = hitStop.consumeDelta(0.016)
  assert.equal(freeze2.active, true)
  const resume = hitStop.consumeDelta(0.04)
  assert.equal(resume.active, false)
  assert.ok(resume.simDelta > 0, 'After hit-stop expires simDelta resumes cleanly')
}

console.log('✅ All Phase 3 Visual Assets, Status VFX, Combat Juice & Decal Tests PASSED!')
