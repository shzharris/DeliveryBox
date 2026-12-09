import * as THREE from 'three';
import {
  GRAVITY,
  VAN_DEPTH,
  VAN_FLOOR_Y,
  VAN_HALF_W,
  VAN_ROOF_Y
} from '../core/constants';
import { CameraRig } from '../core/CameraRig';
import { PhysicsWorld } from '../core/PhysicsWorld';
import { DeliveryVan } from '../entities/DeliveryVan';
import { ParcelBox } from '../entities/ParcelBox';

export interface ThrowCallbacks {
  onPickup: (box: ParcelBox) => void;
  onRotate: (box: ParcelBox) => void;
  onThrow: (box: ParcelBox) => void;
  onCancel: (box: ParcelBox) => void;
}

export class ThrowController {
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();

  private heldBox: ParcelBox | null = null;
  private hoveredBox: ParcelBox | null = null;

  // Target rotation quaternion (90 deg steps)
  private targetQuat = new THREE.Quaternion();
  private currentQuat = new THREE.Quaternion();

  // Aim state
  private hasValidTarget = false;
  private targetPos = new THREE.Vector3(0, VAN_FLOOR_Y + 0.3, -0.8);
  private aimReticle: THREE.Group;

  // Pointer drag tracking
  private pointerDownPos = new THREE.Vector2();
  private lastPointerX = 0;
  private lastPointerY = 0;
  private isPointerDown = false;
  private isDraggingCamera = false;
  private isTouch = false;
  private draggedDuringPick = false;
  private pickedOnThisPress = false;

  private readonly scene: THREE.Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly cameraRig: CameraRig;
  private van: DeliveryVan;
  private readonly physics: PhysicsWorld;
  private readonly callbacks: ThrowCallbacks;
  private getParcels: () => ParcelBox[];
  private isEnabled: () => boolean;

  constructor(
    scene: THREE.Scene,
    canvas: HTMLCanvasElement,
    cameraRig: CameraRig,
    van: DeliveryVan,
    physics: PhysicsWorld,
    getParcels: () => ParcelBox[],
    isEnabled: () => boolean,
    callbacks: ThrowCallbacks
  ) {
    this.scene = scene;
    this.canvas = canvas;
    this.cameraRig = cameraRig;
    this.van = van;
    this.physics = physics;
    this.getParcels = getParcels;
    this.isEnabled = isEnabled;
    this.callbacks = callbacks;

    this.aimReticle = this.createReticle();
    this.aimReticle.visible = false;
    this.scene.add(this.aimReticle);

    this.bindEvents();
  }

  private createReticle(): THREE.Group {
    // Minimalist aim reticle (pure naked-eye aiming, NO obstacle warning!)
    const g = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.055, 0.08, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthTest: false
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    g.add(ring);

    const dotGeo = new THREE.CircleGeometry(0.018, 12);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthTest: false
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    g.add(dot);
    g.renderOrder = 999;
    return g;
  }

  public setVan(van: DeliveryVan): void {
    this.van = van;
  }

  public getHeldBox(): ParcelBox | null {
    return this.heldBox;
  }

  public rotateYaw90(): void {
    if (!this.heldBox || !this.isEnabled()) return;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    this.targetQuat.premultiply(q).normalize();
    this.callbacks.onRotate(this.heldBox);
  }

  public rotateFlip90(): void {
    if (!this.heldBox || !this.isEnabled()) return;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    this.targetQuat.premultiply(q).normalize();
    this.callbacks.onRotate(this.heldBox);
  }

  public pickNextGroundBox(): boolean {
    if (!this.isEnabled() || this.heldBox) return false;
    const ground = this.getParcels().filter((p) => !p.isHeld && p.getZone() === 'ground');
    if (ground.length === 0) return false;
    // Pick the one closest to the player's feet / front
    ground.sort((a, b) => b.body.translation().z - a.body.translation().z);
    this.pickupBox(ground[0]);
    return true;
  }

  public cancelHeld(): void {
    if (!this.heldBox) return;
    const box = this.heldBox;
    this.heldBox = null;
    this.aimReticle.visible = false;
    box.isHeld = false;
    box.setHighlight(false);

    // Gently drop box back onto ground
    const RAPIER = this.physics.rapier;
    box.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    box.collider.setSensor(false);
    box.body.enableCcd(false);
    box.body.setLinvel({ x: 0, y: -0.4, z: 0.25 }, true);
    box.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.callbacks.onCancel(box);
  }

  public forceClear(): void {
    if (this.heldBox) {
      this.heldBox.isHeld = false;
      this.heldBox.setHighlight(false);
      this.heldBox = null;
    }
    if (this.hoveredBox) {
      this.hoveredBox.setHighlight(false);
      this.hoveredBox = null;
    }
    this.aimReticle.visible = false;
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.heldBox && this.isEnabled()) {
        this.rotateFlip90();
      }
    });
  }

  private onWheel = (e: WheelEvent): void => {
    if (!this.isEnabled()) return;
    e.preventDefault();
    // Support both vertical mouse wheel and horizontal trackpad swipe
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    this.cameraRig.addTargetYaw(delta * 0.0018, this.heldBox !== null);
  };

  private updateNdc(clientX: number, clientY: number, touchOffsetPx = 0): void {
    const rect = this.canvas.getBoundingClientRect();
    const yAdjusted = clientY - touchOffsetPx;
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((yAdjusted - rect.top) / rect.height) * 2 + 1;
  }

  private pickGroundBoxAt(clientX: number, clientY: number): ParcelBox | null {
    this.updateNdc(clientX, clientY, 0);
    this.raycaster.setFromCamera(this.ndc, this.cameraRig.camera);

    const groundMeshes: THREE.Object3D[] = [];
    const map = new Map<number, ParcelBox>();
    for (const p of this.getParcels()) {
      if (!p.isHeld && p.getZone() === 'ground') {
        groundMeshes.push(p.mesh);
        map.set(p.id, p);
      }
    }

    const hits = this.raycaster.intersectObjects(groundMeshes, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData.parcelId as number;
      return map.get(id) ?? null;
    }
    return null;
  }

  private updateAimTarget(clientX: number, clientY: number): void {
    if (!this.heldBox) return;
    // Only apply slight finger offset while actively dragging, never on a direct tap
    const touchOffset = this.isTouch && this.draggedDuringPick ? 20 : 0;
    this.updateNdc(clientX, clientY, touchOffset);
    this.raycaster.setFromCamera(this.ndc, this.cameraRig.camera);

    const targets: THREE.Object3D[] = [...this.van.raycastTargets];
    for (const p of this.getParcels()) {
      if (p !== this.heldBox && p.getZone() !== 'ground') {
        targets.push(p.mesh);
      }
    }

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const normal = hit.face
        ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
        : new THREE.Vector3(0, 0, 1);

      const halfExtent = Math.min(
        this.heldBox.currentSize.x,
        this.heldBox.currentSize.y,
        this.heldBox.currentSize.z
      ) * 0.48;

      const pTarget = hit.point.clone().addScaledVector(normal, halfExtent);

      // Clamp target softly inside van cargo envelope
      const hEff = this.heldBox.getEffectiveHalfHeight(this.targetQuat);
      pTarget.x = Math.max(-VAN_HALF_W + 0.1, Math.min(VAN_HALF_W - 0.1, pTarget.x));
      pTarget.y = Math.max(
        VAN_FLOOR_Y + hEff,
        Math.min(VAN_ROOF_Y - hEff - 0.06, pTarget.y)
      );
      pTarget.z = Math.max(-VAN_DEPTH + 0.12, Math.min(0.05, pTarget.z));

      this.targetPos.copy(pTarget);
      this.hasValidTarget = true;

      this.aimReticle.visible = true;
      this.aimReticle.position.copy(hit.point).addScaledVector(normal, 0.015);
      this.aimReticle.lookAt(hit.point.clone().add(normal));
    } else {
      this.hasValidTarget = false;
      this.aimReticle.visible = false;
    }
  }

  private pickupBox(box: ParcelBox): void {
    this.isDraggingCamera = false;
    this.heldBox = box;
    box.isHeld = true;
    box.isThrown = false;
    box.enteredVanAfterThrow = false;
    box.setHighlight(true);

    const RAPIER = this.physics.rapier;
    box.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    box.collider.setSensor(true);

    // Snap initial rotation to nearest clean upright orientation aligned with van
    this.targetQuat.identity();
    this.currentQuat.copy(box.mesh.quaternion);
    this.hasValidTarget = false;
    this.callbacks.onPickup(box);
  }

  /**
   * Height-clamped parabolic throw velocity solver (GDD 10.1)
   */
  private throwHeldBox(): void {
    if (!this.heldBox || !this.hasValidTarget) return;
    const box = this.heldBox;
    this.heldBox = null;
    this.aimReticle.visible = false;
    box.isHeld = false;
    box.isThrown = true;
    box.thrownAtTime = performance.now() / 1000;
    box.enteredVanAfterThrow = false;
    box.setHighlight(false);

    const start = this.cameraRig.getThrowOrigin();
    const hEff = box.getEffectiveHalfHeight(this.targetQuat);
    const margin = 0.04;
    const roofCap = VAN_ROOF_Y - hEff - margin;

    // Clamp target Y first so roof cap and peak lower bound never conflict
    const target = this.targetPos.clone();
    target.y = Math.min(target.y, roofCap - 0.02);

    const maxStartTargetY = Math.max(start.y, target.y);
    const arcBoost = 0.15;
    let yPeak = Math.min(maxStartTargetY + arcBoost, roofCap);
    yPeak = Math.max(yPeak, maxStartTargetY + 0.02);

    const t1 = Math.sqrt((2 * (yPeak - start.y)) / GRAVITY);
    const t2 = Math.sqrt((2 * (yPeak - target.y)) / GRAVITY);
    const totalT = Math.max(0.12, t1 + t2);

    const v0y = Math.sqrt(2 * GRAVITY * (yPeak - start.y));
    const v0x = (target.x - start.x) / totalT;
    const v0z = (target.z - start.z) / totalT;

    const RAPIER = this.physics.rapier;
    box.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    box.collider.setSensor(false);
    box.body.enableCcd(true);
    box.body.setTranslation({ x: start.x, y: start.y, z: start.z }, true);
    box.body.setRotation(
      {
        x: this.targetQuat.x,
        y: this.targetQuat.y,
        z: this.targetQuat.z,
        w: this.targetQuat.w
      },
      true
    );
    box.body.setLinvel({ x: v0x, y: v0y, z: v0z }, true);
    // Slight natural tumbling torque for authentic imperfect stacking
    box.body.setAngvel(
      {
        x: (Math.random() - 0.5) * 0.45,
        y: (Math.random() - 0.5) * 0.35,
        z: (Math.random() - 0.5) * 0.35
      },
      true
    );

    this.callbacks.onThrow(box);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.isEnabled()) return;
    if (e.button === 2) return; // right click handled by contextmenu
    this.isTouch = e.pointerType === 'touch';
    this.isPointerDown = true;
    this.isDraggingCamera = false;
    this.pointerDownPos.set(e.clientX, e.clientY);
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.draggedDuringPick = false;
    this.pickedOnThisPress = false;

    if (!this.heldBox) {
      const box = this.pickGroundBoxAt(e.clientX, e.clientY);
      if (box) {
        this.pickedOnThisPress = true;
        this.pickupBox(box);
      } else {
        // Dragging on empty space smoothly turns the player's view (Scheme A)
        this.isDraggingCamera = true;
        this.canvas.style.cursor = 'grabbing';
      }
    } else {
      // Already holding a box: update aim immediately
      this.updateAimTarget(e.clientX, e.clientY);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.isEnabled()) return;

    if (this.isDraggingCamera) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      // Natural drag-to-look: horizontal turns left/right, vertical tilts down to inspect floor
      this.cameraRig.addTargetYaw(-dx * 0.0042, false);
      this.cameraRig.addTargetPitch(-dy * 0.0038);
      return;
    }

    if (this.isPointerDown) {
      const dist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (dist > 14) {
        this.draggedDuringPick = true;
      }
    }

    if (this.heldBox) {
      this.updateAimTarget(e.clientX, e.clientY);
    } else if (!this.isTouch) {
      // Hover highlight on desktop for pickable ground boxes
      const hovered = this.pickGroundBoxAt(e.clientX, e.clientY);
      if (hovered !== this.hoveredBox) {
        this.hoveredBox?.setHighlight(false);
        this.hoveredBox = hovered;
        this.hoveredBox?.setHighlight(true);
        this.canvas.style.cursor = hovered ? 'pointer' : 'grab';
      }
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    if (this.isDraggingCamera) {
      this.isDraggingCamera = false;
      this.canvas.style.cursor = 'grab';
      return;
    }
    if (!this.isEnabled() || !this.heldBox) return;

    // Touch cancel zone: bottom 14% of screen
    const rect = this.canvas.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / rect.height;
    if (this.isTouch && relY > 0.86) {
      this.cancelHeld();
      return;
    }

    if (this.hasValidTarget) {
      // Throw if user dragged to aim OR tapped/clicked after already holding a box
      if (this.draggedDuringPick || !this.pickedOnThisPress) {
        this.throwHeldBox();
      }
    }
  };

  private onPointerCancel = (): void => {
    this.isPointerDown = false;
    this.isDraggingCamera = false;
    this.canvas.style.cursor = 'grab';
  };

  public update(dt: number): void {
    if (!this.heldBox) return;

    // Smoothly position held box slightly lower in front of the player so it never blocks van aiming
    const handPos = this.cameraRig.getHeldPreviewOrigin();
    const alpha = 1 - Math.exp(-16 * dt);
    this.currentQuat.slerp(this.targetQuat, alpha);

    const cur = this.heldBox.body.translation();
    const nx = cur.x + (handPos.x - cur.x) * alpha;
    const ny = cur.y + (handPos.y - cur.y) * alpha;
    const nz = cur.z + (handPos.z - cur.z) * alpha;

    this.heldBox.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    this.heldBox.body.setNextKinematicRotation({
      x: this.currentQuat.x,
      y: this.currentQuat.y,
      z: this.currentQuat.z,
      w: this.currentQuat.w
    });
  }
}
