import { spawn } from 'child_process'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import type { SceneBlueprint } from '../shared/types.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const BLENDER_CANDIDATES = [
  process.env.BLENDER_PATH || '',
  '/opt/homebrew/bin/blender',
  '/Applications/Blender.app/Contents/MacOS/Blender',
  '/usr/local/bin/blender',
  'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe',
  'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe',
].filter(Boolean)

const BLENDER_PATH =
  BLENDER_CANDIDATES.find((p) => fs.existsSync(p)) ||
  BLENDER_CANDIDATES[0] ||
  'blender'

const SCRIPT_PATH = path.resolve(__dirname, '..', 'blender_pipeline', 'scene_compiler.py')
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'generated')

export function isBlenderAvailable(): boolean {
  return fs.existsSync(BLENDER_PATH)
}

export interface BakeResult {
  ok: boolean
  url?: string
  error?: string
  seconds?: number
  tris?: number
}

export async function bakeSceneGlb(blueprint: SceneBlueprint): Promise<BakeResult> {
  const t0 = Date.now()
  if (!isBlenderAvailable()) {
    return { ok: false, error: `Blender executable not found at ${BLENDER_PATH}` }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const tmpJsonPath = path.join(OUT_DIR, `${blueprint.id}.json`)
  const outGlbPath = path.join(OUT_DIR, `${blueprint.id}.glb`)
  const publicUrl = `/generated/${blueprint.id}.glb`

  fs.writeFileSync(tmpJsonPath, JSON.stringify(blueprint, null, 2), 'utf-8')

  return new Promise((resolve) => {
    const args = [
      '-b',
      '--factory-startup',
      '-P',
      SCRIPT_PATH,
      '--',
      tmpJsonPath,
      outGlbPath,
    ]

    console.log(`[Baker] Invoking Blender: ${BLENDER_PATH} ${args.join(' ')}`)
    const proc = spawn(BLENDER_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] })

    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (d) => { stdout += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      const elapsed = (Date.now() - t0) / 1000
      if (code === 0 && fs.existsSync(outGlbPath)) {
        console.log(`[Baker] Success: ${publicUrl} (${elapsed.toFixed(2)}s)`)
        resolve({ ok: true, url: publicUrl, seconds: elapsed })
      } else {
        console.error(`[Baker Error] Code ${code}:`, stderr || stdout)
        resolve({ ok: false, error: stderr || stdout || `Process exited with code ${code}`, seconds: elapsed })
      }
    })

    proc.on('error', (err) => {
      resolve({ ok: false, error: err.message })
    })
  })
}
