import * as THREE from 'three';
import gsap from 'gsap';
import { MAX_LEAN_RAD, MAX_TURN_RAD, VAN_FLOOR_Y } from './constants';

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;

  // Player stands at (0, eyeY, 2.25) facing the open van (-Z)
  // yaw in [-MAX_TURN_RAD, +MAX_TURN_RAD] (~±74°):
  //   0°: straight into van cargo bay
  //   ±30°: subtle lateral lean to peek inside van corners
  //   ±55°~74°: natural turn looking down-forward at left/right fan-shaped parcel wings
  private currentYaw = 0;
  private targetYaw = 0;
  private currentPitch = 0; // radians in [-0.78, 0] (negative = look down at feet)
  private targetPitch = 0;

  private shakeOffset = new THREE.Vector3();
  private shakeIntensity = 0;
  private shakeTween?: gsap.core.Tween;

  private keysPressed = new Set<string>();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.08, 60);
    this.setAspect(aspect);
    this.updateTransform();
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.8 ? 58 : aspect < 1.1 ? 52 : 48;
    this.camera.updateProjectionMatrix();
  }

  public setKeyState(code: string, down: boolean): void {
    if (down) {
      this.keysPressed.add(code);
    } else {
      this.keysPressed.delete(code);
    }
  }

  /**
   * Adds delta yaw from drag or scroll wheel.
   * When clampToLean is true (holding a box), restricts turn to ±30° so aiming stays focused on the van.
   */
  public addTargetYaw(deltaRad: number, clampToLean = false): void {
    const limit = clampToLean ? MAX_LEAN_RAD : MAX_TURN_RAD;
    this.targetYaw = Math.max(-limit, Math.min(limit, this.targetYaw + deltaRad));
  }

  public addTargetPitch(deltaRad: number): void {
    this.targetPitch = Math.max(-0.78, Math.min(0.08, this.targetPitch + deltaRad));
  }

  public faceVan(): void {
    this.targetYaw = 0;
    this.targetPitch = 0;
  }

  public isFacingVan(): boolean {
    return Math.abs(this.currentYaw) <= MAX_LEAN_RAD + 0.12;
  }

  public shake(strength = 0.08, duration = 0.32): void {
    if (this.shakeTween) this.shakeTween.kill();
    this.shakeIntensity = strength;
    const obj = { s: strength };
    this.shakeTween = gsap.to(obj, {
      s: 0,
      duration,
      ease: 'power2.out',
      onUpdate: () => {
        this.shakeIntensity = obj.s;
      },
      onComplete: () => {
        this.shakeIntensity = 0;
        this.shakeOffset.set(0, 0, 0);
      }
    });
  }

  /**
   * Launch origin P_hand when throwing into the van, synced with lean angle (±30° clamped)
   */
  public getThrowOrigin(out = new THREE.Vector3()): THREE.Vector3 {
    const lean = Math.max(-MAX_LEAN_RAD, Math.min(MAX_LEAN_RAD, this.currentYaw));
    out.set(Math.sin(lean) * 0.95, VAN_FLOOR_Y + 0.56, 1.15);
    return out;
  }

  /**
   * Held box preview position — kept lower so it never obstructs aiming into the van
   */
  public getHeldPreviewOrigin(out = new THREE.Vector3()): THREE.Vector3 {
    const lean = Math.max(-MAX_LEAN_RAD, Math.min(MAX_LEAN_RAD, this.currentYaw));
    out.set(Math.sin(lean) * 0.72, VAN_FLOOR_Y + 0.24, 1.18);
    return out;
  }

  public update(dt: number): void {
    const turnSpeed = 2.2;
    let dir = 0;
    if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) dir -= 1;
    if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) dir += 1;
    if (dir !== 0) {
      this.targetYaw = Math.max(
        -MAX_TURN_RAD,
        Math.min(MAX_TURN_RAD, this.targetYaw + dir * turnSpeed * dt)
      );
    }

    const lerpAlpha = 1 - Math.exp(-12 * dt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * lerpAlpha;
    this.currentPitch += (this.targetPitch - this.currentPitch) * lerpAlpha;

    if (this.shakeIntensity > 0.0005) {
      this.shakeOffset.set(
        (Math.random() - 0.5) * 2 * this.shakeIntensity,
        (Math.random() - 0.5) * 2 * this.shakeIntensity,
        (Math.random() - 0.5) * 0.6 * this.shakeIntensity
      );
    } else {
      this.shakeOffset.set(0, 0, 0);
    }

    this.updateTransform();
  }

  private updateTransform(): void {
    const absYaw = Math.abs(this.currentYaw);

    // 0 when facing van, smoothly ramps to 1 when turning toward the left/right fan wings
    const wingBlend = Math.max(
      0,
      Math.min(1, (absYaw - MAX_LEAN_RAD * 0.6) / (MAX_TURN_RAD - MAX_LEAN_RAD * 0.6))
    );
    const smoothWing = wingBlend * wingBlend * (3 - 2 * wingBlend);

    // Subtle lateral lean when looking into the van
    const leanRad = Math.max(-MAX_LEAN_RAD, Math.min(MAX_LEAN_RAD, this.currentYaw));
    const leanX = Math.sin(leanRad) * 0.8 * (1 - smoothWing * 0.8);

    // Eye stays right at the player's standing station (0, 1.40~1.62, 2.25)
    const eyeX = leanX;
    const eyeY = 1.4 + 0.24 * smoothWing;
    const eyeZ = 2.25;

    // Look along the player's natural yaw ray from (eyeX, eyeY, eyeZ)
    const lookDist = 2.25;
    const lookX = eyeX + Math.sin(this.currentYaw) * lookDist;
    const lookZ = eyeZ - Math.cos(this.currentYaw) * lookDist;
    // Gently pitch downward when looking at the fan wings, plus user vertical look-down pitch
    const baseLookY = THREE.MathUtils.lerp(VAN_FLOOR_Y + 0.52, 0.34, smoothWing);
    const lookY = baseLookY + Math.tan(this.currentPitch) * 1.45;

    this.camera.position.set(
      eyeX + this.shakeOffset.x,
      eyeY + this.shakeOffset.y,
      eyeZ + this.shakeOffset.z
    );
    this.camera.lookAt(
      lookX + this.shakeOffset.x * 0.35,
      lookY + this.shakeOffset.y * 0.35,
      lookZ
    );
  }

  public reset(): void {
    this.targetYaw = 0;
    this.currentYaw = 0;
    this.targetPitch = 0;
    this.currentPitch = 0;
    this.keysPressed.clear();
  }
}
