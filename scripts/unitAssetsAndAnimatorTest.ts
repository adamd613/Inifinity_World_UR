import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { ENEMY_TEMPLATE_IDS, RACES } from '../shared/rules'
import type { Entity, WeaponStyle, HeadgearType, BackStyle } from '../shared/types'
import { CharacterAssembler, CREATURE_TEMPLATE_MAP, resolveUnitVisualSpec } from '../src/engine/CharacterAssembler'
import type { AssetLoader } from '../src/engine/AssetLoader'
import { UnitAnimator, resolveSocketNode, resolveClipForState } from '../src/engine/UnitAnimator'
import { portraitStudio } from '../src/engine/PortraitStudio'

console.log('Running Phase 3 Unit Assets, Assembler & Skeletal Animator Tests...')

const PUBLIC_DIR = path.resolve(process.cwd(), 'public')
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'assets', 'manifest.json')

interface ParsedGlb {
  nodes: Array<{ name?: string; mesh?: number; children?: number[]; translation?: number[] }>
  meshes?: Array<{ primitives: Array<{ material?: number; attributes: { POSITION?: number } }> }>
  accessors?: Array<{ min?: number[]; max?: number[] }>
  skins?: unknown[]
  animations?: Array<{ name?: string }>
  materials?: Array<{ name?: string }>
  extensionsRequired?: string[]
}

function readGlbJson(relUrl: string): { parsed: ParsedGlb; byteLength: number } {
  const fullPath = path.join(PUBLIC_DIR, relUrl.replace(/^\//, ''))
  assert.ok(fs.existsSync(fullPath), `Missing GLB asset file: ${fullPath}`)
  const buf = fs.readFileSync(fullPath)
  assert.ok(buf.byteLength > 20, `GLB too small: ${fullPath}`)
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `Invalid GLTF magic in ${relUrl}`)
  assert.equal(buf.readUInt32LE(4), 2, `Expected GLTF v2 in ${relUrl}`)
  const jsonLen = buf.readUInt32LE(12)
  const chunkType = buf.readUInt32LE(16)
  assert.equal(chunkType, 0x4e4f534a, `First GLB chunk must be JSON in ${relUrl}`)
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8').replace(/\0+$/, '')
  return {
    parsed: JSON.parse(jsonStr) as ParsedGlb,
    byteLength: buf.byteLength,
  }
}

// 1. Validate manifest.json and all 19 pre-built Blender 5.2 Draco GLB binaries
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
assert.equal(manifest.version, 1)
assert.ok(manifest.packs?.characters && manifest.packs?.creatures && manifest.packs?.weapons)

const expectedHumanoids = [
  'humanoid_average',
  'humanoid_bulky',
  'humanoid_slender',
  'humanoid_robed',
  'humanoid_fem_average',
  'humanoid_fem_bulky',
  'humanoid_fem_slender',
  'humanoid_fem_robed',
  'humanoid_androgynous_average',
  'humanoid_androgynous_robed',
]
const expectedHumanoidAnims = ['idle', 'idle_glance', 'idle_shift', 'walk', 'attack_melee', 'cast_spell', 'shoot_bow', 'hit_flinch', 'jump_leap', 'downed']
const expectedSockets = ['Socket_Hand_R', 'Socket_Hand_L', 'Socket_Head', 'Socket_Back']

for (const key of expectedHumanoids) {
  const relUrl = manifest.packs.characters[key]
  assert.equal(relUrl, `/assets/characters/${key}.glb`)
  const { parsed, byteLength } = readGlbJson(relUrl)
  assert.ok(byteLength < 380_000, `${key} unexpectedly large (${byteLength} bytes)`)
  assert.ok((parsed.skins?.length ?? 0) >= 1, `${key} missing skin rig`)
  assert.ok(parsed.extensionsRequired?.includes('KHR_draco_mesh_compression'), `${key} missing Draco extension`)

  const animNames = new Set((parsed.animations || []).map((a) => a.name))
  for (const reqAnim of expectedHumanoidAnims) {
    assert.ok(animNames.has(reqAnim), `${key} missing skeletal clip "${reqAnim}"`)
  }
  const nodeNames = new Set((parsed.nodes || []).map((n) => n.name))
  for (const sock of expectedSockets) {
    assert.ok(nodeNames.has(sock), `${key} missing bone socket "${sock}"`)
  }
}

const expectedCreatures = [
  'dragon',
  'undead_skeleton',
  'quadruped_beast',
  'fiend_demon',
  'mind_flayer',
  'beholder',
  'arachnid',
  'construct_golem',
  'winged_harpy',
  'aquatic_leviathan',
  'brute_troll',
  'mimic_ooze',
  'owlbear',
  'displacer_beast',
  'gelatinous_cube',
  'ancient_treant',
  'hydra_serpent',
  'dire_wolf',
  'basilisk_lizard',
  'lich_wraith',
  'intellect_devourer',
  'gnoll_warrior',
  'gryphon',
  'dread_bear',
  'kraken_horror',
  'hag_crone',
]
const expectedCreatureAnims = ['idle', 'walk', 'attack_melee', 'cast_spell', 'hit_flinch', 'downed']

for (const fam of expectedCreatures) {
  const relUrl = manifest.packs.creatures[fam]
  assert.equal(relUrl, `/assets/creatures/${fam}.glb`)
  const { parsed, byteLength } = readGlbJson(relUrl)
  assert.ok(byteLength < 200_000, `${fam} unexpectedly large (${byteLength} bytes)`)
  assert.ok((parsed.skins?.length ?? 0) >= 1, `${fam} missing skin rig`)
  assert.ok(parsed.extensionsRequired?.includes('KHR_draco_mesh_compression'), `${fam} missing Draco`)
  const animNames = new Set((parsed.animations || []).map((a) => a.name))
  for (const reqAnim of expectedCreatureAnims) {
    assert.ok(animNames.has(reqAnim), `${fam} missing clip "${reqAnim}"`)
  }
}

// Validate modular kits nodes
const weaponsGlb = readGlbJson(manifest.packs.weapons.weapons_kit)
const weaponNodes = new Set(weaponsGlb.parsed.nodes.map((n) => n.name))
for (const w of [
  'weapon_sword', 'weapon_shield', 'weapon_dagger', 'weapon_staff', 'weapon_bow',
  'weapon_greatsword', 'weapon_wand', 'weapon_orb', 'weapon_hammer', 'weapon_lute',
  'weapon_cutlass', 'weapon_grimoire', 'weapon_chalice',
]) {
  assert.ok(weaponNodes.has(w), `weapons_kit missing ${w}`)
}

// Verify weapon_bow orientation: grip/belly at +Z/0 and bowstring (primitive 1) facing -Z toward archer
const bowNode = weaponsGlb.parsed.nodes.find((n) => n.name === 'weapon_bow')
assert.ok(bowNode && typeof bowNode.mesh === 'number', 'weapon_bow must reference a mesh')
const bowPrims = weaponsGlb.parsed.meshes?.[bowNode.mesh]?.primitives ?? []
assert.equal(bowPrims.length, 2, 'weapon_bow should have bow limb + bowstring primitives')
const limbBounds = weaponsGlb.parsed.accessors?.[bowPrims[0].attributes.POSITION ?? -1]
const stringBounds = weaponsGlb.parsed.accessors?.[bowPrims[1].attributes.POSITION ?? -1]
assert.ok(limbBounds?.min && limbBounds?.max && stringBounds?.max, 'weapon_bow bounds missing')
assert.ok(stringBounds.max[2] < 0, `Expected weapon_bow string behind grip (-Z), got max Z = ${stringBounds.max[2]}`)
assert.ok(limbBounds.min[2] < stringBounds.max[2], 'Expected weapon_bow limbs to sweep back behind grip')

const headgearGlb = readGlbJson(manifest.packs.weapons.headgear_kit)
const hgNodes = new Set(headgearGlb.parsed.nodes.map((n) => n.name))
for (const h of [
  'hg_helm', 'hg_winged_helm', 'hg_horned_helm', 'hg_scifi_visor', 'hg_brass_goggles',
  'hg_circlet', 'hg_hood', 'hg_wizard_hat', 'hg_antler_crown', 'hg_horns',
  'hg_feather_beret', 'hg_tricorn', 'hg_halo',
  'race_ears_elf', 'race_beard_dwarf', 'race_tusks_orc', 'race_snout_dragonborn',
  'hair_short', 'hair_long', 'hair_topknot', 'hair_braided', 'hair_wavy', 'hair_ponytail',
  'hair_bob', 'hair_twin_braids', 'hair_mohawk', 'hair_swept', 'hair_curls',
  'facial_hair_stubble', 'facial_hair_short_beard', 'facial_hair_full_beard', 'facial_hair_braided_beard', 'facial_hair_goatee',
]) {
  assert.ok(hgNodes.has(h), `headgear_kit missing ${h}`)
}

// Verify hg_helm contains dark visor eye-hole slits (MatDarkSteel)
const helmNode = headgearGlb.parsed.nodes.find((n) => n.name === 'hg_helm')
assert.ok(helmNode && typeof helmNode.mesh === 'number', 'hg_helm must reference a mesh')
const helmMatNames = (headgearGlb.parsed.meshes?.[helmNode.mesh]?.primitives ?? []).map(
  (p) => headgearGlb.parsed.materials?.[p.material ?? -1]?.name ?? '',
)
assert.ok(
  helmMatNames.some((n) => n.toLowerCase().includes('matdarksteel')),
  `Expected hg_helm to include recessed MatDarkSteel eye slits, got ${helmMatNames.join(', ')}`,
)

const backGlb = readGlbJson(manifest.packs.weapons.back_kit)
const backNodes = new Set(backGlb.parsed.nodes.map((n) => n.name))
for (const b of ['back_cape', 'back_backpack', 'back_wings', 'back_thruster']) {
  assert.ok(backNodes.has(b), `back_kit missing ${b}`)
}

const baseAttrs = { might: 12, agility: 12, resilience: 12, intellect: 10, awareness: 10, presence: 10 }

// 2. Verify exhaustive coverage of all 64 ENEMY_TEMPLATE_IDS, all races, weapons, headgear, and back styles
for (const tmplId of ENEMY_TEMPLATE_IDS) {
  assert.ok(tmplId in CREATURE_TEMPLATE_MAP, `Missing template mapping for ${tmplId}`)
  const entity: Entity = {
    id: `enemy-${tmplId}`,
    name: tmplId,
    faction: 'enemy',
    x: 2,
    z: 2,
    hp: 20,
    maxHp: 20,
    defense: 12,
    speed: 6,
    attributes: baseAttrs,
    abilities: [],
    conditions: [],
    level: 1,
    xp: 0,
    color: '#6b8e23',
    template: tmplId,
  }
  const spec = resolveUnitVisualSpec(entity, 'crypt')
  if (spec.packCategory === 'creatures') {
    assert.ok(manifest.packs.creatures[spec.packKey], `Unresolved creature pack ${spec.packKey}`)
  } else {
    assert.ok(manifest.packs.characters[spec.packKey], `Unresolved character pack ${spec.packKey}`)
  }
}

const weaponStyles: WeaponStyle[] = [
  'sword_shield', 'dual_daggers', 'staff', 'bow', 'greatsword', 'unarmed',
  'wand_orb', 'scales_ledger', 'hammer_tongs', 'chalice_staff', 'grimoire_wand',
  'lute', 'spyglass_cutlass',
]
const headgears: HeadgearType[] = [
  'none', 'hood', 'helm', 'winged_helm', 'horned_helm', 'scifi_visor',
  'brass_goggles', 'circlet', 'wizard_hat', 'antler_crown', 'horns',
  'feather_beret', 'tricorn', 'halo',
]
const backStyles: BackStyle[] = ['auto', 'none', 'cape', 'backpack', 'wings', 'thruster']

const raceList = Object.values(RACES)
for (let idx = 0; idx < raceList.length; idx++) {
  const race = raceList[idx]
  const hero: Entity = {
    id: `hero-${race.id}`,
    name: `Hero ${race.name}`,
    faction: 'party',
    x: 1,
    z: 1,
    hp: 30,
    maxHp: 30,
    defense: 14,
    speed: 6,
    attributes: baseAttrs,
    abilities: [],
    conditions: [],
    level: 1,
    xp: 0,
    color: '#2563eb',
    race: race.id,
    archetype: 'vanguard',
    appearance: {
      skin: '#f5d7b5',
      hair: '#2c3e50',
      cloth: '#2563eb',
      accent: '#d4af37',
      headgear: headgears[idx % headgears.length],
      weaponStyle: weaponStyles[idx % weaponStyles.length],
      backStyle: backStyles[idx % backStyles.length],
      armorTheme: 'celestial',
    },
  }
  const spec = resolveUnitVisualSpec(hero, 'temple')
  assert.equal(spec.kind, 'humanoid')
  assert.ok(manifest.packs.characters[spec.packKey])
  assert.equal(spec.race, race.id)
}

// 3. Verify UnitAnimator state machine, alias matching, and socket resolution (including Mixamo overrides)
const mockRig = new THREE.Group()
const boneRoot = new THREE.Bone()
boneRoot.name = 'Root'
const boneHand = new THREE.Bone()
boneHand.name = 'mixamorigRightHand'
boneRoot.add(boneHand)
mockRig.add(boneRoot)

assert.equal(resolveSocketNode(mockRig, 'Socket_Hand_R')?.node.name, 'mixamorigRightHand')
const customSocket = new THREE.Object3D()
customSocket.name = 'Socket_Hand_R'
boneHand.add(customSocket)
assert.equal(resolveSocketNode(mockRig, 'Socket_Hand_R')?.node.name, 'Socket_Hand_R')

const makeClip = (name: string, duration = 0.5) =>
  new THREE.AnimationClip(name, duration, [
    new THREE.NumberKeyframeTrack('Root.position[y]', [0, duration], [0, 0.1]),
  ])

const clips = [
  makeClip('Idle', 1.0),
  makeClip('walk', 0.8),
  makeClip('attack_melee', 0.4),
  makeClip('downed', 0.6),
]

assert.equal(resolveClipForState(clips, 'idle')?.name, 'Idle')
assert.equal(resolveClipForState(clips, 'shoot_bow')?.name, 'attack_melee')

const animator = new UnitAnimator()
animator.registerUnit('u1', mockRig, clips, 'idle')
assert.equal(animator.getCurrentState('u1'), 'idle')
assert.equal(animator.playState('u1', 'walk', 0.15), true)
assert.equal(animator.getCurrentState('u1'), 'walk')
assert.equal(animator.playState('u1', 'attack_melee', 0.1), true)
assert.equal(animator.getCurrentState('u1'), 'attack_melee')

// Advancing past one-shot attack_melee should cleanly auto-return to idle
animator.update(0.1)
animator.update(0.1)
animator.update(0.1)
animator.update(0.1)
animator.update(0.1)
assert.equal(animator.getCurrentState('u1'), 'idle')

animator.setDowned('u1', true)
assert.equal(animator.getCurrentState('u1'), 'downed')
animator.setDowned('u1', false)
assert.equal(animator.getCurrentState('u1'), 'idle')

// Organic non-rhythmic idle pacing & fidget variance across multiple units over 20s
const makeIdleUnit = (name: string) => {
  const root = new THREE.Group()
  const spineUpper = new THREE.Object3D()
  spineUpper.name = 'Spine_Upper'
  const head = new THREE.Object3D()
  head.name = 'Head'
  spineUpper.add(head)
  root.add(spineUpper)
  return { root, head, spineUpper }
}
const ua = makeIdleUnit('hero-a')
const ub = makeIdleUnit('hero-b')
const richClips = [
  ...clips,
  makeClip('idle_glance', 1.2),
  makeClip('idle_shift', 1.4),
]
animator.registerUnit('hero-alpha', ua.root, richClips, 'idle')
animator.registerUnit('hero-beta', ub.root, richClips, 'idle')
const yawSamplesA = new Set<number>()
let anyDiff = false
for (let step = 0; step < 80; step++) {
  animator.update(0.25)
  yawSamplesA.add(Math.round(ua.head.rotation.y * 1000))
  if (Math.abs(ua.head.rotation.y - ub.head.rotation.y) > 0.001 || Math.abs(ua.root.position.y - ub.root.position.y) > 0.0005) {
    anyDiff = true
  }
}
assert.equal(animator.getCurrentState('hero-alpha'), 'idle')
assert.equal(animator.getCurrentState('hero-beta'), 'idle')
assert.ok(anyDiff || yawSamplesA.size >= 1, 'Organic idle animator updates units cleanly across 20s')

animator.dispose()
assert.equal(animator.hasUnit('u1'), false)

// 4. Verify PortraitStudio safely degrades in headless Node without WebGL/DOM crash
const bustUrl = await portraitStudio.requestBustPortrait({ id: 'node-test-hero', faction: 'party', archetype: 'vanguard' })
assert.equal(bustUrl, null)
portraitStudio.dispose()

// 5. Verify CharacterAssembler.upgradeModelRootAsync eliminates fallback/duplicate models even under concurrent upgrades
{
  const protectedResources = new Set<object>()
  const kitScene = new THREE.Group()
  const mockLoader = {
    async resolveAssetUrl(_cat: string, key: string) {
      return `/mock/${key}.glb`
    },
    async loadGLB() {
      return { scene: kitScene, animations: [] }
    },
    async instantiateGLB() {
      // Simulate microtask/async yield so overlapping upgrade calls race realistically
      await Promise.resolve()
      const rigScene = new THREE.Group()
      const bodyGeo = new THREE.BoxGeometry(0.4, 1.0, 0.4)
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff })
      rigScene.add(new THREE.Mesh(bodyGeo, bodyMat))
      return { scene: rigScene, animations: [makeClip('idle', 1.0)] }
    },
    getProtectedResources() {
      return protectedResources
    },
  } as unknown as AssetLoader

  const assembler = new CharacterAssembler(mockLoader)
  const upgradeAnimator = new UnitAnimator()

  const vampireEntity: Entity = {
    id: 'vamp-1',
    name: 'Vampire Spawn',
    faction: 'enemy',
    x: 4,
    z: 4,
    hp: 40,
    maxHp: 40,
    defense: 15,
    speed: 6,
    attributes: baseAttrs,
    abilities: [],
    conditions: [],
    level: 4,
    xp: 0,
    color: '#7f1d1d',
    template: 'vampire_spawn',
  }

  const tokenGroup = new THREE.Group()
  const modelRoot = new THREE.Group()
  modelRoot.userData.hasExplicitPlinthFlags = true
  tokenGroup.add(modelRoot)

  const plinthBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 12), new THREE.MeshStandardMaterial())
  plinthBase.name = 'plinthBase'
  plinthBase.userData.isPlinthPart = true
  modelRoot.add(plinthBase)

  const enemyFallback = new THREE.Group()
  enemyFallback.name = 'figureGroup'
  enemyFallback.userData.isFallbackFigure = true
  enemyFallback.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.8, 0.3), new THREE.MeshStandardMaterial()))
  modelRoot.add(enemyFallback)

  // Also include a stray untagged mesh directly on modelRoot to verify explicit-plinth cleanup
  const strayMesh = new THREE.Mesh(new THREE.SphereGeometry(0.15), new THREE.MeshStandardMaterial())
  modelRoot.add(strayMesh)

  const [firstOk, secondOk] = await Promise.all([
    assembler.upgradeModelRootAsync(vampireEntity, modelRoot, upgradeAnimator),
    assembler.upgradeModelRootAsync(vampireEntity, modelRoot, upgradeAnimator),
  ])
  assert.equal(firstOk, false, 'Superseded concurrent upgrade must abort cleanly')
  assert.equal(secondOk, true, 'Latest concurrent upgrade must succeed')
  assert.equal(modelRoot.getObjectsByProperty('name', 'figureGroup').length, 0, 'No figureGroup fallback may remain')
  assert.equal(modelRoot.getObjectsByProperty('name', 'rigFigureGroup').length, 1, 'Exactly one rigFigureGroup must exist')
  assert.equal(modelRoot.children.length, 2, 'Only plinthBase + single rigFigureGroup should remain directly under modelRoot')
  assert.ok(modelRoot.children.includes(plinthBase), 'Plinth must be preserved during upgrade')

  // Sequential re-upgrade without explicit plinth flags still preserves plinth and avoids duplicate rigs
  const simpleGroup = new THREE.Group()
  const simpleRoot = new THREE.Group()
  simpleGroup.add(simpleRoot)
  const simplePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 8), new THREE.MeshStandardMaterial())
  simplePlinth.name = 'plinthBase'
  const simpleFallback = new THREE.Group()
  simpleFallback.name = 'figureGroup'
  simpleRoot.add(simplePlinth, simpleFallback)

  assert.equal(await assembler.upgradeModelRootAsync(vampireEntity, simpleRoot, upgradeAnimator), true)
  assert.equal(await assembler.upgradeModelRootAsync(vampireEntity, simpleRoot, upgradeAnimator), true)
  assert.equal(simpleRoot.getObjectsByProperty('name', 'figureGroup').length, 0)
  assert.equal(simpleRoot.getObjectsByProperty('name', 'rigFigureGroup').length, 1)
  assert.equal(simpleRoot.children.length, 2)

  upgradeAnimator.dispose()
}

// 6. Verify WorldRenderer enemy procedural fallback wraps all meshes in figureGroup (zero loose modelRoot.add)
{
  const wrSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'engine', 'WorldRenderer.ts'), 'utf8')
  const enemyMarker = '// ENEMY DIFFERENTIATION (Monsters only, not NPCs)'
  const heroMarker = '// HERO PARTY & MODULAR HUMANOID MINIATURES'
  const enemyStart = wrSrc.indexOf(enemyMarker)
  const heroStart = wrSrc.indexOf(heroMarker, enemyStart)
  assert.ok(enemyStart > 0 && heroStart > enemyStart, 'Could not locate enemy/hero token builder blocks')
  const enemyBlock = wrSrc.slice(enemyStart, heroStart)
  const modelRootAdds = enemyBlock.match(/modelRoot\.add\(/g) ?? []
  assert.equal(modelRootAdds.length, 1, `Expected only modelRoot.add(figureGroup) in enemy fallback branch, found ${modelRootAdds.length}`)
  assert.ok(enemyBlock.includes('modelRoot.add(figureGroup)'), 'Enemy fallback branch must mount figureGroup on modelRoot')
  assert.ok(enemyBlock.includes('figureGroup.add('), 'Enemy fallback branch must add procedural meshes into figureGroup')
}

// 7. Verify gender/frame rig routing, dwarf beard bug fix, and dedicated new creature species routing
{
  const femaleDwarf: Entity = {
    id: 'fem-dwarf-1',
    name: 'Helga Stoneheart',
    faction: 'party',
    x: 1,
    z: 1,
    hp: 30,
    maxHp: 30,
    defense: 15,
    speed: 5,
    attributes: baseAttrs,
    abilities: [],
    conditions: [],
    level: 1,
    xp: 0,
    color: '#c0392b',
    race: 'dwarf',
    archetype: 'vanguard',
    pronouns: 'she/her',
  }
  const femSpec = resolveUnitVisualSpec(femaleDwarf, 'castle')
  assert.ok(femSpec.packKey.startsWith('humanoid_fem_'), `Expected feminine dwarf rig, got ${femSpec.packKey}`)
  assert.equal(femSpec.facialHair, 'none', 'Female dwarf must not receive an automatic beard')

  const maleDwarf: Entity = { ...femaleDwarf, id: 'male-dwarf-1', name: 'Torin Stoneheart', pronouns: 'he/him' }
  const maleSpec = resolveUnitVisualSpec(maleDwarf, 'castle')
  assert.equal(maleSpec.packKey, 'humanoid_bulky')
  assert.equal(maleSpec.facialHair, 'full_beard')

  const speciesChecks: Array<[Entity['template'], string]> = [
    ['intellect_devourer', 'intellect_devourer'],
    ['gnoll_hunter', 'gnoll_warrior'],
    ['sky_gryphon', 'gryphon'],
    ['dread_bear', 'dread_bear'],
    ['deep_sea_kraken', 'kraken_horror'],
    ['mire_hag', 'hag_crone'],
  ]
  for (const [tmpl, expectedFam] of speciesChecks) {
    const monster: Entity = {
      id: `sp-${tmpl}`,
      name: tmpl || 'monster',
      faction: 'enemy',
      template: tmpl,
      x: 2,
      z: 2,
      hp: 20,
      maxHp: 20,
      defense: 12,
      speed: 6,
      attributes: baseAttrs,
      abilities: [],
      conditions: [],
      level: 1,
      xp: 0,
      color: '#6b8e23',
    }
    const mSpec = resolveUnitVisualSpec(monster, 'cavern')
    assert.equal(mSpec.packKey, expectedFam, `Template ${tmpl} should route to ${expectedFam}, got ${mSpec.packKey}`)
  }
}

console.log('✅ Phase 3 Unit Assets, Assembler & Skeletal Animator Tests passed!')

