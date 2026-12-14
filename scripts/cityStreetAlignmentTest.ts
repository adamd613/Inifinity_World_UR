import {
  cityTileU,
  defaultSpec,
  generateScene,
  isCityCrosswalkZ,
  isCityRoadLaneX,
  isCitySidewalkX,
  sanitizeSpec,
} from '../shared/sceneBuilder'
import type { SceneLayout } from '../shared/types'

const layouts: SceneLayout[] = [
  'boulevard',
  'courtyard',
  'open',
  'crossroads',
  'compound',
  'bridge_crossing',
  'alleyway',
  't_junction',
  'l_shape',
]

const sidewalkPropTypes = new Set([
  'street_light',
  'traffic_light',
  'fire_hydrant',
  'newsstand',
  'phone_booth',
  'bus_stop',
  'neon_kiosk',
  'metro_entrance',
  'market_stall',
  'dumpster',
  'pillar',
  'statue',
  'obelisk',
])

let checked = 0
let totalStreetLightsChecked = 0
let totalCarsChecked = 0

for (const size of ['small', 'medium', 'large'] as const) {
  for (const layout of layouts) {
    for (let i = 0; i < 3; i++) {
      const spec = sanitizeSpec({
        ...defaultSpec('city', `City ${layout} ${size} ${i}`, 'Urban downtown patrol district.', 'medium', 2, `city_${layout}_${size}_${i}`),
        layout,
        size,
        interactables: i === 0 ? [{ type: 'well', name: 'Old Stone Well', placement: 'center' }] : [],
      })
      const bp = generateScene(spec, `test_city_${layout}_${size}_${i}`)
      const w = bp.width
      const d = bp.depth
      const heights = bp.heights ?? []
      const overrides = new Set((bp.floorOverrides ?? []).map((f) => `${f.x},${f.z}`))

      const wells = bp.interactables.filter((it) => it.type === 'well')
      if (wells.length > 0) {
        throw new Error(`Expected no medieval 'well' interactables in city/${layout}/${size}/${i}, found: ${JSON.stringify(wells)}`)
      }

      for (const obs of bp.obstacles) {
        const key = `${obs.x},${obs.z}`
        const h = heights[obs.z * w + obs.x] ?? 0
        const hasOverride = overrides.has(key)
        if (h === 0 && !hasOverride) {
          if (sidewalkPropTypes.has(obs.type) && isCityRoadLaneX(obs.x, w)) {
            throw new Error(
              `Sidewalk/column prop '${obs.type}' spawned in middle of city road lane at (${obs.x},${obs.z}) in ${layout}/${size} seed=${i} (w=${w})`
            )
          }
          if (obs.type === 'street_light') {
            totalStreetLightsChecked++
            if (isCitySidewalkX(obs.x, w)) {
              const expectedRot = cityTileU(obs.x, w) <= 76 / 512 ? 0 : 180
              if ((obs.rot ?? 0) !== expectedRot) {
                throw new Error(
                  `Street light at (${obs.x},${obs.z}) has rot=${obs.rot ?? 0}, expected ${expectedRot} to shine over road in ${layout}/${size}`
                )
              }
            }
          }
          if (obs.type === 'city_car') {
            totalCarsChecked++
            if (isCitySidewalkX(obs.x, w)) {
              throw new Error(`Vehicle '${obs.type}' spawned on sidewalk at (${obs.x},${obs.z}) in ${layout}/${size} seed=${i}`)
            }
            if (isCityCrosswalkZ(obs.z, d)) {
              throw new Error(`Vehicle '${obs.type}' spawned on crosswalk at (${obs.x},${obs.z}) in ${layout}/${size} seed=${i}`)
            }
          }
        }
      }
      checked++
    }
  }
}

console.log(
  `✓ Verified ${checked} city blueprints across 9 layouts × 3 sizes: ${totalStreetLightsChecked} sidewalk streetlights properly oriented, ${totalCarsChecked} lane cars clear of sidewalks/crosswalks, 0 columns/sidewalk props in asphalt lanes, and 0 medieval wells!`
)
