import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import gsap from 'gsap';
import {
  DamageState,
  ParcelCategory,
  ParcelZone,
  VAN_FLOOR_Y,
  VAN_HALF_W
} from '../core/constants';
import { PhysicsWorld } from '../core/PhysicsWorld';
import { getCardboardBumpMap } from '../utils/ProceduralTextures';

export interface ParcelSpec {
  id: number;
  label: string;
  category: ParcelCategory;
  size: [number, number, number]; // [w, h, d] in meters
  mass: number;
  damageThreshold: number;
}

type FaceKind = 'front' | 'side' | 'top';

const _tempPos = new THREE.Vector3();
const _tempQuat = new THREE.Quaternion();
const _corner = new THREE.Vector3();

const COURIER_COLORS = ['#ea580c', '#2563eb', '#dc2626', '#16a34a', '#7c3aed'];

function drawKraftBase(
  ctx: CanvasRenderingContext2D,
  category: ParcelCategory,
  seed: number
): void {
  const shade = ((seed * 17) % 18) - 9;
  let baseR = 200;
  let baseG = 156;
  let baseB = 104;
  if (category === 'heavy') {
    baseR = 162;
    baseG = 118;
    baseB = 72;
  } else if (category === 'small') {
    baseR = 224;
    baseG = 194;
    baseB = 148;
  } else if (category === 'fragile') {
    baseR = 210;
    baseG = 168;
    baseB = 118;
  }

  const r = Math.min(238, Math.max(128, baseR + shade));
  const g = Math.min(210, Math.max(94, baseG + Math.floor(shade * 0.85)));
  const b = Math.min(168, Math.max(58, baseB + Math.floor(shade * 0.65)));
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);

  // Corrugated paper fiber grain
  ctx.fillStyle = 'rgba(72, 46, 20, 0.055)';
  for (let y = 0; y < 256; y += 5) {
    ctx.fillRect(0, y, 256, 2);
  }
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(60,36,14,0.08)' : 'rgba(255,240,210,0.06)';
    ctx.fillRect((i * 53 + seed * 19) % 256, (i * 97 + seed * 31) % 256, 4, 2);
  }

  // Subtle folded edge ambient shadow
  ctx.strokeStyle = 'rgba(58, 36, 14, 0.34)';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 246);
}

function drawDamageOverlay(
  ctx: CanvasRenderingContext2D,
  state: DamageState,
  face: FaceKind
): void {
  if (state === 'intact') return;

  // Crease wrinkles
  ctx.strokeStyle = state === 'broken' ? 'rgba(48, 20, 10, 0.85)' : 'rgba(78, 46, 20, 0.52)';
  ctx.lineWidth = state === 'broken' ? 6 : 3;
  ctx.beginPath();
  ctx.moveTo(14, 178);
  ctx.lineTo(86, 204);
  ctx.lineTo(158, 170);
  ctx.lineTo(242, 208);
  ctx.stroke();

  if (state === 'broken') {
    ctx.fillStyle = 'rgba(175, 28, 22, 0.14)';
    ctx.fillRect(0, 0, 256, 256);

    if (face === 'top') {
      // Torn open cardboard flaps revealing dark interior + white bubble-wrap peek
      ctx.fillStyle = '#332214';
      ctx.beginPath();
      ctx.moveTo(78, 114);
      ctx.lineTo(174, 106);
      ctx.lineTo(188, 148);
      ctx.lineTo(70, 144);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(240, 246, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(118, 128, 10, 0, Math.PI * 2);
      ctx.arc(138, 130, 9, 0, Math.PI * 2);
      ctx.arc(154, 126, 8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Heavy diagonal crush dent lines
      ctx.strokeStyle = 'rgba(42, 18, 8, 0.82)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(32, 138);
      ctx.lineTo(126, 232);
      ctx.moveTo(222, 142);
      ctx.lineTo(132, 226);
      ctx.stroke();
    }
  }
}

function createFaceTexture(
  face: FaceKind,
  label: string,
  category: ParcelCategory,
  state: DamageState,
  seed: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  drawKraftBase(ctx, category, seed);

  if (face === 'top') {
    // Center flap fold seam
    ctx.strokeStyle = 'rgba(55, 34, 14, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();

    // Glossy packing tape strip along flap seam
    ctx.fillStyle =
      category === 'fragile'
        ? 'rgba(220, 38, 38, 0.72)'
        : 'rgba(236, 206, 146, 0.78)';
    ctx.fillRect(0, 108, 256, 40);
    // Subtle tape highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(0, 112, 256, 8);

    // Corner strap for heavy boxes
    if (category === 'heavy') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(58, 0, 12, 256);
      ctx.fillRect(186, 0, 12, 256);
    }

    // Small top number badge so you can read numbers from above!
    ctx.fillStyle = '#f8f6f0';
    ctx.fillRect(18, 18, 72, 46);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, 72, 46);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, 34, 52);
  } else if (face === 'front') {
    // Wrap-around tape ends at top/bottom center
    ctx.fillStyle =
      category === 'fragile'
        ? 'rgba(220, 38, 38, 0.65)'
        : 'rgba(232, 202, 142, 0.74)';
    ctx.fillRect(108, 0, 40, 36);

    // Authentic express shipping waybill sticker
    const accent = COURIER_COLORS[seed % COURIER_COLORS.length];
    ctx.fillStyle = '#fbfaf6';
    ctx.fillRect(20, 26, 144, 118);
    ctx.fillStyle = accent;
    ctx.fillRect(20, 26, 144, 22);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 26, 144, 118);

    // Courier header text
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(`极速达 · B-${(seed % 9) + 1}区`, 28, 42);

    // Big bold parcel number
    ctx.fillStyle = '#111827';
    ctx.font = '900 44px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, 28, 92);

    // Mini QR code matrix on right of waybill
    ctx.fillStyle = '#18181b';
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if ((gx * 7 + gy * 13 + seed) % 2 === 0) {
          ctx.fillRect(114 + gx * 8, 56 + gy * 8, 6, 6);
        }
      }
    }

    // Barcode stripes
    ctx.fillStyle = '#18181b';
    for (let x = 28; x < 154; x += 5) {
      const w = (x + seed) % 3 === 0 ? 3 : 1.5;
      ctx.fillRect(x, 108, w, 26);
    }

    // Fragile or Heavy badge
    if (category === 'fragile') {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(172, 28, 66, 86);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeRect(176, 32, 58, 78);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.fillText('易碎', 181, 66);
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillText('轻拿轻放', 181, 96);
    } else if (category === 'heavy') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(172, 28, 66, 40);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText('重件', 187, 54);
      // Black strapping bands
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(0, 198, 256, 12);
    }

    // Handling mark bottom-right
    ctx.fillStyle = '#3d2817';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('↑↑ 向上', 174, 232);
  } else {
    // Side face: clean kraft with handling icons (umbrella, arrows, recycle)
    ctx.fillStyle =
      category === 'fragile'
        ? 'rgba(220, 38, 38, 0.65)'
        : 'rgba(232, 202, 142, 0.72)';
    ctx.fillRect(108, 0, 40, 36);

    if (category === 'heavy') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(0, 198, 256, 12);
    }

    // Handling icon box
    ctx.strokeStyle = 'rgba(58, 36, 16, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 178, 126, 52);
    ctx.fillStyle = 'rgba(58, 36, 16, 0.8)';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('↑↑  ☂  ♻', 34, 212);

    if (category === 'fragile') {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(166, 178, 68, 52);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText('易碎', 178, 212);
    }
  }

  drawDamageOverlay(ctx, state, face);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface FaceTextureSet {
  front: THREE.CanvasTexture;
  side: THREE.CanvasTexture;
  top: THREE.CanvasTexture;
}

export class ParcelBox {
  public readonly id: number;
  public readonly label: string;
  public readonly category: ParcelCategory;
  public readonly baseSize: THREE.Vector3;
  public readonly currentSize: THREE.Vector3;
  public readonly mass: number;
  public readonly damageThreshold: number;

  public integrity = 100;
  public damageState: DamageState = 'intact';
  public isHeld = false;
  public isThrown = false;
  public thrownAtTime = 0;
  public enteredVanAfterThrow = false;
  public squashed = false;

  public readonly mesh: THREE.Mesh;
  public readonly materials: THREE.MeshStandardMaterial[];
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;

  private textureSets: Partial<Record<DamageState, FaceTextureSet>> = {};

  constructor(
    spec: ParcelSpec,
    position: THREE.Vector3,
    yaw: number,
    scene: THREE.Scene,
    physics: PhysicsWorld
  ) {
    this.id = spec.id;
    this.label = spec.label;
    this.category = spec.category;
    this.baseSize = new THREE.Vector3(...spec.size);
    this.currentSize = this.baseSize.clone();
    this.mass = spec.mass;
    this.damageThreshold = spec.damageThreshold;

    const RAPIER = physics.rapier;
    const bumpMap = getCardboardBumpMap();
    const set = this.getOrCreateTextureSet('intact');

    // BoxGeometry material order: [+x, -x, +y, -y, +z, -z]
    const makeMat = (map: THREE.CanvasTexture, roughness: number) =>
      new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: 0.008,
        roughness,
        metalness: 0.03
      });

    const sideMat = makeMat(set.side, 0.88);
    const topMat = makeMat(set.top, 0.74);
    const frontMat = makeMat(set.front, 0.82);

    this.materials = [sideMat, sideMat, topMat, topMat, frontMat, frontMat];

    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mesh = new THREE.Mesh(geo, this.materials);
    this.mesh.scale.copy(this.baseSize);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.userData.parcelId = this.id;
    scene.add(this.mesh);

    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setLinearDamping(0.14)
      .setAngularDamping(0.22);
    this.body = physics.world.createRigidBody(bodyDesc);

    const colDesc = RAPIER.ColliderDesc.cuboid(
      this.baseSize.x / 2,
      this.baseSize.y / 2,
      this.baseSize.z / 2
    )
      .setMass(this.mass)
      .setFriction(0.68)
      .setRestitution(0.1)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(12);
    this.collider = physics.world.createCollider(colDesc, this.body);

    this.syncVisual();
  }

  private getOrCreateTextureSet(state: DamageState): FaceTextureSet {
    let set = this.textureSets[state];
    if (!set) {
      set = {
        front: createFaceTexture('front', this.label, this.category, state, this.id),
        side: createFaceTexture('side', this.label, this.category, state, this.id),
        top: createFaceTexture('top', this.label, this.category, state, this.id)
      };
      this.textureSets[state] = set;
    }
    return set;
  }

  private applyTextureSet(state: DamageState): void {
    const set = this.getOrCreateTextureSet(state);
    this.materials[0].map = set.side; // +x, -x shared
    this.materials[2].map = set.top; // +y, -y shared
    this.materials[4].map = set.front; // +z, -z shared
    this.materials[0].needsUpdate = true;
    this.materials[2].needsUpdate = true;
    this.materials[4].needsUpdate = true;
  }

  public get colliderHandle(): number {
    return this.collider.handle;
  }

  public setHighlight(active: boolean): void {
    const unique = [this.materials[0], this.materials[2], this.materials[4]];
    for (const m of unique) {
      m.emissive.setHex(active ? 0x453414 : 0x000000);
      m.emissiveIntensity = active ? 0.65 : 0;
    }
  }

  public syncVisual(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.mesh.position.set(t.x, t.y, t.z);
    this.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }

  public getZone(): ParcelZone {
    const t = this.body.translation();
    const r = this.body.rotation();
    _tempPos.set(t.x, t.y, t.z);
    _tempQuat.set(r.x, r.y, r.z, r.w);

    const hx = this.currentSize.x / 2;
    const hy = this.currentSize.y / 2;
    const hz = this.currentSize.z / 2;

    let minY = Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;

    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          _corner.set(sx * hx, sy * hy, sz * hz).applyQuaternion(_tempQuat).add(_tempPos);
          if (_corner.y < minY) minY = _corner.y;
          if (_corner.z < minZ) minZ = _corner.z;
          if (_corner.z > maxZ) maxZ = _corner.z;
          if (_corner.x < minX) minX = _corner.x;
          if (_corner.x > maxX) maxX = _corner.x;
        }
      }
    }

    const inWidth = minX >= -VAN_HALF_W - 0.12 && maxX <= VAN_HALF_W + 0.12;
    const onCargoLevel = minY >= VAN_FLOOR_Y - 0.1;

    if (onCargoLevel && inWidth && maxZ <= 0.025) {
      return 'inside';
    }
    if (onCargoLevel && inWidth && minZ < -0.01 && maxZ > 0.025) {
      return 'doorway';
    }
    return 'ground';
  }

  public getEffectiveHalfHeight(quat?: THREE.Quaternion): number {
    const q = quat ?? this.mesh.quaternion;
    const hx = this.currentSize.x / 2;
    const hy = this.currentSize.y / 2;
    const hz = this.currentSize.z / 2;
    let maxY = 0;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          _corner.set(sx * hx, sy * hy, sz * hz).applyQuaternion(q);
          if (Math.abs(_corner.y) > maxY) maxY = Math.abs(_corner.y);
        }
      }
    }
    return maxY;
  }

  public applyDamage(amount: number, squashAxis: 'y' | 'z' = 'z'): 'creased' | 'broken' | null {
    if (this.damageState === 'broken') return null;
    this.integrity = Math.max(0, this.integrity - amount);

    let nextState: DamageState = this.damageState;
    if (this.integrity <= 0) {
      nextState = 'broken';
    } else if (this.integrity < 60) {
      nextState = 'creased';
    }

    if (nextState !== this.damageState && nextState !== 'intact') {
      this.damageState = nextState;
      this.applyTextureSet(nextState);

      if (nextState === 'broken') {
        this.squash(squashAxis);
      } else if (nextState === 'creased') {
        gsap.fromTo(
          this.mesh.scale,
          {
            x: this.currentSize.x * 1.05,
            y: this.currentSize.y * 0.94,
            z: this.currentSize.z * 1.05
          },
          {
            x: this.currentSize.x,
            y: this.currentSize.y,
            z: this.currentSize.z,
            duration: 0.18,
            ease: 'elastic.out(1, 0.5)'
          }
        );
      }
      return nextState;
    }
    return null;
  }

  public squash(axis: 'y' | 'z' = 'z'): void {
    if (this.squashed) return;
    this.squashed = true;

    const factor = 0.77 + Math.random() * 0.05;
    const bulge = 1.04;
    if (axis === 'z') {
      this.currentSize.z *= factor;
      this.currentSize.x *= bulge;
      this.currentSize.y *= 0.94;
    } else {
      this.currentSize.y *= factor;
      this.currentSize.x *= bulge;
      this.currentSize.z *= bulge;
    }

    this.collider.setHalfExtents({
      x: this.currentSize.x / 2,
      y: this.currentSize.y / 2,
      z: this.currentSize.z / 2
    });
    this.body.wakeUp();

    gsap.to(this.mesh.scale, {
      x: this.currentSize.x,
      y: this.currentSize.y,
      z: this.currentSize.z,
      duration: 0.16,
      ease: 'back.out(1.7)'
    });
  }

  public forceBreakByDoor(): void {
    if (this.damageState === 'broken') return;
    this.integrity = 0;
    this.damageState = 'broken';
    this.applyTextureSet('broken');
    this.squash('z');
  }

  public dispose(scene: THREE.Scene): void {
    gsap.killTweensOf(this.mesh.scale);
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    const uniqueMats = new Set(this.materials);
    uniqueMats.forEach((m) => m.dispose());
    Object.values(this.textureSets).forEach((set) => {
      if (!set) return;
      set.front.dispose();
      set.side.dispose();
      set.top.dispose();
    });
    this.textureSets = {};
  }
}
