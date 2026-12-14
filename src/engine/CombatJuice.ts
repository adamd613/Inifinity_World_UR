/**
 * Pure TypeScript tactile combat feel helpers: quadratic camera trauma shake
 * and micro hit-stop impact frames (100% Node-headless testable).
 */

export interface CameraShakeOffset {
  offsetX: number
  offsetY: number
  offsetZ: number
  shakeIntensity: number
}

export class CameraTraumaState {
  public trauma = 0
  private dirX = 0
  private dirZ = 0
  private decayRate: number
  private maxPos: number

  constructor(decayRate = 1.85, maxPos = 0.55) {
    this.decayRate = decayRate
    this.maxPos = maxPos
  }

  public addTrauma(amount: number, dir?: { x: number; z: number }): void {
    const safeAmt = Number.isFinite(amount) ? Math.max(0, amount) : 0
    this.trauma = Math.min(1.0, this.trauma + safeAmt)
    if (dir && Number.isFinite(dir.x) && Number.isFinite(dir.z)) {
      const len = Math.hypot(dir.x, dir.z)
      if (len > 1e-4) {
        this.dirX = (dir.x / len) * Math.min(1.0, safeAmt + 0.35)
        this.dirZ = (dir.z / len) * Math.min(1.0, safeAmt + 0.35)
      }
    }
  }

  public step(delta: number, elapsedSec: number): CameraShakeOffset {
    const dt = Math.max(0, Math.min(0.1, delta))
    if (this.trauma <= 0.0001) {
      this.trauma = 0
      this.dirX = 0
      this.dirZ = 0
      return { offsetX: 0, offsetY: 0, offsetZ: 0, shakeIntensity: 0 }
    }

    const shakeIntensity = this.trauma * this.trauma
    // Multi-harmonic high-frequency organic rumble
    const nx = Math.sin(elapsedSec * 47.3) * 0.65 + Math.cos(elapsedSec * 73.1) * 0.35
    const ny = Math.cos(elapsedSec * 53.7) * 0.65 + Math.sin(elapsedSec * 81.9) * 0.35
    const nz = Math.sin(elapsedSec * 61.1 + 1.3) * 0.65 + Math.cos(elapsedSec * 68.4) * 0.35

    const kickWeight = shakeIntensity * 0.35
    const offsetX = nx * this.maxPos * shakeIntensity + this.dirX * kickWeight
    const offsetY = ny * this.maxPos * 0.55 * shakeIntensity
    const offsetZ = nz * this.maxPos * shakeIntensity + this.dirZ * kickWeight

    this.trauma = Math.max(0, this.trauma - dt * this.decayRate)
    const dirDecay = Math.exp(-8.0 * dt)
    this.dirX *= dirDecay
    this.dirZ *= dirDecay

    return { offsetX, offsetY, offsetZ, shakeIntensity }
  }

  public reset(): void {
    this.trauma = 0
    this.dirX = 0
    this.dirZ = 0
  }
}

export class HitStopState {
  private remainingSec = 0

  public trigger(durationSec = 0.055): void {
    const clamped = Math.max(0.02, Math.min(0.14, Number.isFinite(durationSec) ? durationSec : 0.055))
    this.remainingSec = Math.max(this.remainingSec, clamped)
  }

  public isActive(): boolean {
    return this.remainingSec > 0
  }

  public consumeDelta(rawDelta: number): { simDelta: number; active: boolean } {
    const dt = Math.max(0, rawDelta)
    if (this.remainingSec <= 0) {
      return { simDelta: dt, active: false }
    }
    this.remainingSec -= dt
    if (this.remainingSec > 0) {
      return { simDelta: 0, active: true }
    }
    const overflow = Math.max(0, -this.remainingSec)
    this.remainingSec = 0
    return { simDelta: overflow, active: false }
  }

  public reset(): void {
    this.remainingSec = 0
  }
}
