import * as THREE from 'three'

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
] as const

/**
 * Marks a Three.js resource (geometry, material, texture, or Object3D) as shared/cached
 * so dynamic scene transitions preserve it cleanly instead of freeing it mid-session.
 */
export function markSharedAsset<T extends { userData?: Record<string, unknown> }>(resource: T): T {
  if (!resource.userData) resource.userData = {}
  resource.userData.sharedAsset = true
  return resource
}

function isProtected(resource: unknown, protectedSet?: ReadonlySet<unknown>): boolean {
  if (!resource) return true
  if (protectedSet?.has(resource)) return true
  const maybeUserData = (resource as { userData?: Record<string, unknown> }).userData
  return Boolean(maybeUserData?.sharedAsset)
}

function disposeMaterial(mat: THREE.Material, protectedSet?: ReadonlySet<unknown>) {
  if (isProtected(mat, protectedSet)) return
  const record = mat as unknown as Record<string, unknown>
  for (const key of MATERIAL_TEXTURE_KEYS) {
    const tex = record[key]
    if (tex && tex instanceof THREE.Texture && !isProtected(tex, protectedSet)) {
      tex.dispose()
    }
  }
  mat.dispose()
}

/**
 * Recursively disposes geometries, materials, and non-shared textures under `root`
 * and detaches all children from `root`.
 */
export function disposeObject3D(
  root: THREE.Object3D,
  protectedSet?: ReadonlySet<unknown>,
  removeFromParent = false
): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry && !isProtected(mesh.geometry, protectedSet)) {
      mesh.geometry.dispose()
    }
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (m) disposeMaterial(m, protectedSet)
      }
    } else if (mat) {
      disposeMaterial(mat, protectedSet)
    }
  })

  if (removeFromParent && root.parent) {
    root.parent.remove(root)
  }
}

/**
 * Disposes and removes every child from a container Group cleanly.
 */
export function clearGroupAndDispose(
  group: THREE.Group,
  protectedSet?: ReadonlySet<unknown>
): void {
  while (group.children.length > 0) {
    const child = group.children[0]
    group.remove(child)
    disposeObject3D(child, protectedSet, false)
  }
}

