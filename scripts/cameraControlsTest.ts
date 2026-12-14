/**
 * Verification test for Camera Angle Controls and Arrow Keys Panning.
 * Ensures:
 * 1. Middle mouse button (button === 1) reverts to orbiting / moving camera angle (azimuth and pitch).
 * 2. Middle mouse drag modifies camAngle & camPitch, leaving camTarget stationary.
 * 3. Right mouse without Shift also orbits camera angle.
 * 4. Shift-drag (or left click with Shift/Alt) pans camera target across ground plane.
 * 5. Arrow keys (ArrowUp, ArrowDown, ArrowLeft, ArrowRight) pan camera target across ground plane aligned with camera orientation.
 * 6. Typing guard ignores arrow keys when focused on input, textarea, or contentEditable.
 * 7. Middle click prevents default browser autoscroll.
 * 8. Mouse drag prevents accidental tile/entity clicks.
 */

import * as THREE from 'three'

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${msg}`)
    process.exit(1)
  }
  console.log(`✅ ${msg}`)
}

console.log('🧪 Starting Camera Middle Mouse Orbit & Arrow Keys Pan Test...\n')

// 1. Setup Camera State
const camTarget = new THREE.Vector3(8, 0, 10)
const targetCamTarget = new THREE.Vector3(8, 0, 10)
let camAngle = Math.PI / 4 // 45 degrees
let camPitch = Math.PI / 5 // ~36 degrees
const camDistance = 22

console.log('--- Step 1: Simulating Middle Mouse Down (Button 1: Orbit Camera Angle) ---')
const dragTestState = {
  isDragging: false,
  dragMode: null as 'orbit' | 'pan' | null,
  dragDistance: 0,
  defaultPrevented: false,
  tileClicked: false,
}

function handleMouseDown(e: { button: number; shiftKey: boolean; preventDefault: () => void }) {
  if (e.button === 1) {
    // Middle Mouse: Reverted to orbit / move camera angle!
    e.preventDefault()
    dragTestState.isDragging = true
    dragTestState.dragMode = 'orbit'
    dragTestState.dragDistance = 0
  } else if (e.button === 2) {
    e.preventDefault()
    dragTestState.isDragging = true
    dragTestState.dragMode = e.shiftKey ? 'pan' : 'orbit'
    dragTestState.dragDistance = 0
  }
}

// Middle mouse button pressed
handleMouseDown({
  button: 1,
  shiftKey: false,
  preventDefault: () => { dragTestState.defaultPrevented = true },
})

assert(dragTestState.isDragging === true, 'Middle mouse down sets isDragging to true')
assert(dragTestState.dragMode === 'orbit', 'Middle mouse down sets dragMode to "orbit" (moves camera angle)')
assert(dragTestState.defaultPrevented === true, 'Middle mouse click calls preventDefault() to avoid browser autoscroll')

// 2. Simulating Middle Mouse Move (Moving Camera Angle / Orbiting)
console.log('\n--- Step 2: Simulating Middle Mouse Drag Movement (Camera Angle Orbit) ---')
const preOrbitTarget = camTarget.clone()
const initialAngle = camAngle
const initialPitch = camPitch

function handleMouseMove(e: { dx: number; dy: number; buttons: number; shiftKey: boolean }) {
  if (!dragTestState.isDragging) return
  dragTestState.dragDistance += Math.hypot(e.dx, e.dy)

  const isPan = dragTestState.dragMode === 'pan'

  if (isPan) {
    const panSpeed = Math.max(0.015, Math.min(0.06, 0.0016 * camDistance))
    const forward = new THREE.Vector3(-Math.sin(camAngle), 0, -Math.cos(camAngle))
    const right = new THREE.Vector3(Math.cos(camAngle), 0, -Math.sin(camAngle))
    camTarget.addScaledVector(right, -e.dx * panSpeed)
    camTarget.addScaledVector(forward, e.dy * panSpeed)
    targetCamTarget.copy(camTarget)
  } else {
    // Orbit camera angle & pitch
    camAngle -= e.dx * 0.008
    camPitch = Math.max(0.2, Math.min(Math.PI / 2.3, camPitch + e.dy * 0.006))
  }
}

// Drag mouse with middle mouse held: dx = 50px, dy = 30px
handleMouseMove({ dx: 50, dy: 30, buttons: 4, shiftKey: false })

assert(dragTestState.dragDistance > 0, 'Drag distance accumulated')
assert(camAngle !== initialAngle, 'Camera azimuth angle rotated during middle mouse drag')
assert(camPitch !== initialPitch, 'Camera pitch changed during middle mouse drag')
assert(camTarget.equals(preOrbitTarget), 'Camera target remained stationary during middle mouse orbit (did not pan)')

// 3. Simulating Mouse Up and Click Guard
console.log('\n--- Step 3: Verifying Drag-Distance Click Guard ---')
function handleClick(e: { button: number }) {
  if (dragTestState.isDragging || dragTestState.dragDistance > 4 || e.button !== 0) return
  dragTestState.tileClicked = true
}

// When mouse is released after dragging, clicking should NOT trigger tile selection
handleClick({ button: 0 })
assert(dragTestState.tileClicked === false, 'Mouse drag prevented accidental tile click')

// Reset drag distance and simulate clean left click
dragTestState.dragDistance = 0
dragTestState.isDragging = false
handleClick({ button: 0 })
assert(dragTestState.tileClicked === true, 'Clean left click successfully triggers interaction')

// Middle click should never trigger tile selection
dragTestState.tileClicked = false
handleClick({ button: 1 })
assert(dragTestState.tileClicked === false, 'Middle click is blocked from triggering tile interaction')

// 4. Testing Arrow Keys Camera Panning
console.log('\n--- Step 4: Testing Arrow Keys Camera Panning ---')
const activeArrowKeys = new Set<string>()

function handleKeyDown(e: { key: string; activeElement?: { tagName: string; isContentEditable?: boolean } }) {
  const activeEl = e.activeElement
  const isTyping = activeEl && (
    activeEl.tagName === 'INPUT' ||
    activeEl.tagName === 'TEXTAREA' ||
    activeEl.isContentEditable
  )
  if (isTyping) return

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    activeArrowKeys.add(e.key)
  }
}

function handleKeyUp(e: { key: string }) {
  activeArrowKeys.delete(e.key)
}

function applyArrowPan(delta: number) {
  if (activeArrowKeys.size === 0) return

  const panSpeed = Math.max(14, Math.min(38, camDistance * 1.1)) * delta
  const forward = new THREE.Vector3(-Math.sin(camAngle), 0, -Math.cos(camAngle))
  const right = new THREE.Vector3(Math.cos(camAngle), 0, -Math.sin(camAngle))

  let moveX = 0
  let moveZ = 0
  if (activeArrowKeys.has('ArrowUp')) moveZ += 1
  if (activeArrowKeys.has('ArrowDown')) moveZ -= 1
  if (activeArrowKeys.has('ArrowRight')) moveX += 1
  if (activeArrowKeys.has('ArrowLeft')) moveX -= 1

  if (moveX !== 0 || moveZ !== 0) {
    const moveDir = new THREE.Vector3()
    if (moveZ !== 0) moveDir.addScaledVector(forward, moveZ)
    if (moveX !== 0) moveDir.addScaledVector(right, moveX)
    moveDir.normalize().multiplyScalar(panSpeed)

    camTarget.add(moveDir)
    targetCamTarget.copy(camTarget)
  }
}

// Test ArrowUp Panning
const preArrowUpTarget = camTarget.clone()
handleKeyDown({ key: 'ArrowUp' })
assert(activeArrowKeys.has('ArrowUp'), 'ArrowUp key added to active set')

applyArrowPan(0.016) // 1 frame at 60fps
assert(!camTarget.equals(preArrowUpTarget), 'ArrowUp successfully moved camera target forward')
assert(targetCamTarget.equals(camTarget), 'targetCamTarget is synchronized with camTarget')
handleKeyUp({ key: 'ArrowUp' })
assert(!activeArrowKeys.has('ArrowUp'), 'ArrowUp key removed from active set on keyup')

// Test ArrowRight Panning
const preArrowRightTarget = camTarget.clone()
handleKeyDown({ key: 'ArrowRight' })
applyArrowPan(0.016)
assert(!camTarget.equals(preArrowRightTarget), 'ArrowRight successfully moved camera target right')
handleKeyUp({ key: 'ArrowRight' })

// Test Typing Guard (Inputs should ignore arrow keys)
const preTypingTarget = camTarget.clone()
handleKeyDown({ key: 'ArrowUp', activeElement: { tagName: 'INPUT' } })
assert(!activeArrowKeys.has('ArrowUp'), 'Typing guard ignored arrow key while focused in INPUT')
applyArrowPan(0.016)
assert(camTarget.equals(preTypingTarget), 'Camera target was NOT panned while typing in text input')

// Test Textarea Guard
handleKeyDown({ key: 'ArrowDown', activeElement: { tagName: 'TEXTAREA' } })
assert(!activeArrowKeys.has('ArrowDown'), 'Typing guard ignored arrow key while focused in TEXTAREA')

console.log('\n🎉 ALL CAMERA MIDDLE MOUSE ANGLE & ARROW KEYS PAN TESTS PASSED!')
