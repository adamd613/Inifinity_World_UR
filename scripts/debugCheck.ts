import * as THREE from 'three'
import { generateScene } from '../shared/sceneBuilder'
import { createStarterGameState } from '../shared/state'

console.log('Testing Three.js RingGeometry with radius 0:')
try {
  const g = new THREE.RingGeometry(-0.15, 0, 36)
  console.log('Success (no crash), index count:', g.getIndex()?.count)
} catch (e: any) {
  console.error('RingGeometry crash:', e.message)
}

console.log('Testing all starter themes generateScene:')
const themes = ['crypt', 'temple', 'tavern', 'cavern', 'forest', 'village', 'swamp', 'ruins', 'volcano', 'glacier', 'astral', 'sky', 'abyssal', 'space'] as const
for (const t of themes) {
  const state = createStarterGameState({
    premisePreset: { title: `Test ${t}`, text: `Entering ${t}`, theme: t }
  })
  if (!state.scene) throw new Error(`Scene missing for ${t}`)
  if (!state.scene.ambient) throw new Error(`Ambient missing for ${t}`)
  if (!state.scene.heights) throw new Error(`Heights missing for ${t}`)
}
console.log('All 14 themes generated scene blueprints with ambient and heights successfully!')

