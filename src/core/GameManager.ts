import * as THREE from 'three';
import {
  FRAGILE_HIT_VEL_MIN,
  GameState,
  KICK_WINDOW_SEC,
  NORMAL_HIT_VEL_MIN,
  SPAWN_GRACE_SEC,
  VAN_FLOOR_Y,
  VAN_HALF_W
} from './constants';
import { AudioManager } from './AudioManager';
import { CameraRig } from './CameraRig';
import { PhysicsWorld } from './PhysicsWorld';
import { DeliveryVan } from '../entities/DeliveryVan';
import { KickLeg } from '../entities/KickLeg';
import { ParcelBox } from '../entities/ParcelBox';
import { ScoreSystem } from '../systems/ScoreSystem';
import { Spawner } from '../systems/Spawner';
import { ThrowController } from '../systems/ThrowController';
import { HUD } from '../ui/HUD';

export class GameManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly physics: PhysicsWorld;
  private readonly audio: AudioManager;
  private readonly hud: HUD;

  private van!: DeliveryVan;
  private kickLeg!: KickLeg;
  private throwController!: ThrowController;

  private parcels: ParcelBox[] = [];
  private handleToParcel = new Map<number, ParcelBox>();

  private state: GameState = 'playing';
  private roundStartTime = 0;
  private kickWindowEnd = 0;
  private kicksUsed = 0;
  private consecutiveFallouts = 0;
  private kickUnlockedByOverflow = false;

  private lastFrameTime = 0;
  private hudSyncAccum = 0;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2a303a);
    this.scene.fog = new THREE.Fog(0x2a303a, 9, 22);

    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.physics = new PhysicsWorld();
    this.audio = new AudioManager();

    this.hud = new HUD(hudRoot, {
      onKick: () => this.handleKick(),
      onCloseDoor: () => this.handleCloseDoor(),
      onRestart: () => this.restartRound(),
      onToggleMute: () => {
        this.audio.unlock();
        const next = !this.audio.isMuted();
        this.audio.setMuted(next);
        return next;
      },
      onRotateYaw: () => {
        this.audio.unlock();
        this.throwController.rotateYaw90();
      },
      onRotateFlip: () => {
        this.audio.unlock();
        this.throwController.rotateFlip90();
      },
      onCancelHeld: () => this.throwController.cancelHeld()
    });

    this.setupLighting();
    this.bindGlobalInputs();
  }

  public async start(): Promise<void> {
    await this.physics.init();
    this.physics.setCallbacks(
      (h1, h2, started) => this.onCollision(h1, h2, started),
      (h1, h2, totalForce) => this.onContactForce(h1, h2, totalForce)
    );

    this.van = new DeliveryVan(this.scene, this.physics);
    this.kickLeg = new KickLeg(this.scene);
    this.throwController = new ThrowController(
      this.scene,
      this.canvas,
      this.cameraRig,
      this.van,
      this.physics,
      () => this.parcels,
      () => this.state === 'playing',
      {
        onPickup: (box) => {
          this.audio.unlock();
          this.audio.playPickup();
          // Automatically swing camera back to face the van when picking from left/right zones!
          if (!this.cameraRig.isFacingVan()) {
            this.cameraRig.faceVan();
          }
          this.hud.setHeldParcel(box.label, box.category);
        },
        onRotate: () => {
          this.audio.unlock();
          this.audio.playRotate();
        },
        onThrow: () => {
          this.audio.unlock();
          this.audio.playThrow();
          this.hud.setHeldParcel(null);
        },
        onCancel: () => {
          this.hud.setHeldParcel(null);
        }
      }
    );

    this.spawnNewRound();
    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xf3f6fa, 0x3b3f48, 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7eb, 1.45);
    keyLight.position.set(3.2, 6.2, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xb8d0f0, 0.45);
    fillLight.position.set(-4.0, 3.5, 2.5);
    this.scene.add(fillLight);
  }

  private bindGlobalInputs(): void {
    window.addEventListener('resize', () => {
      this.cameraRig.setAspect(window.innerWidth / window.innerHeight);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('pointerdown', () => {
      this.audio.unlock();
    });

    window.addEventListener('keydown', (e) => {
      this.audio.unlock();
      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyD' || e.code === 'ArrowRight') {
        this.cameraRig.setKeyState(e.code, true);
      }
      if (this.state !== 'playing') return;
      if (e.code === 'KeyQ') {
        this.throwController.rotateYaw90();
      } else if (e.code === 'KeyE') {
        this.throwController.rotateFlip90();
      } else if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') {
        e.preventDefault();
        this.cameraRig.faceVan();
      } else if (e.code === 'Escape') {
        this.throwController.cancelHeld();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyD' || e.code === 'ArrowRight') {
        this.cameraRig.setKeyState(e.code, false);
      }
    });
  }

  private spawnNewRound(): void {
    this.state = 'playing';
    this.kicksUsed = 0;
    this.consecutiveFallouts = 0;
    this.kickUnlockedByOverflow = false;
    this.roundStartTime = performance.now() / 1000;
    this.audio.suppressFor(SPAWN_GRACE_SEC);

    this.handleToParcel.clear();
    const specs = Spawner.generateSpecs();
    this.parcels = Spawner.spawnOnGround(specs, this.scene, this.physics);
    for (const p of this.parcels) {
      this.handleToParcel.set(p.colliderHandle, p);
    }

    this.hud.hideSettlement();
    this.hud.setHeldParcel(null);
    this.hud.setActionsDisabled(false);
    this.syncHudStats();
    this.hud.showToast(`本局 ${this.parcels.length} 件（80% 货量）— 拖拽空白处或滚轮转头挑箱！`, 2800);
  }

  private restartRound(): void {
    this.throwController.forceClear();
    for (const p of this.parcels) {
      p.dispose(this.scene);
    }
    this.parcels = [];
    this.handleToParcel.clear();

    // Rebuild clean physics world & van colliders
    this.physics.createWorld();
    this.van.rebuildPhysics(this.physics);
    this.van.resetDoor();

    this.cameraRig.reset();
    this.spawnNewRound();
  }

  private handleKick(): void {
    if (this.state !== 'playing') return;
    this.audio.unlock();
    this.throwController.cancelHeld();

    this.state = 'kicking';
    this.cameraRig.faceVan();
    this.kicksUsed++;
    this.consecutiveFallouts = 0;
    this.hud.setActionsDisabled(true);

    this.kickLeg.triggerKick(this.parcels, {
      onWhoosh: () => {
        this.audio.playKickWhoosh();
      },
      onImpact: (crushedBoxes) => {
        this.kickWindowEnd = performance.now() / 1000 + KICK_WINDOW_SEC;
        this.audio.playKickImpact();
        this.cameraRig.shake(0.11, 0.34);

        for (const box of crushedBoxes) {
          this.audio.playBoxDamage('broken', box.category === 'fragile', box.body.translation().x);
        }
        if (crushedBoxes.length > 0) {
          this.hud.showToast(`💥 一脚踹实！压坏了 ${crushedBoxes.length} 个箱子`, 1800);
        } else {
          this.hud.showToast('🦵 结结实实踹进去了！快继续塞！', 1600);
        }
      },
      onComplete: () => {
        this.state = 'playing';
        this.hud.setActionsDisabled(false);
        this.syncHudStats();
      }
    });
  }

  private handleCloseDoor(): void {
    if (this.state !== 'playing') return;
    this.audio.unlock();
    this.throwController.cancelHeld();

    this.state = 'closing';
    this.cameraRig.faceVan();
    this.hud.setActionsDisabled(true);

    const hasPinched = this.parcels.some((p) => p.getZone() === 'doorway');

    this.van.animateDoorClose(
      () => {
        this.audio.playDoorSlam(hasPinched);
        this.cameraRig.shake(hasPinched ? 0.09 : 0.05, 0.25);
        if (hasPinched) {
          this.kickLeg.spawnBurst(new THREE.Vector3(0, VAN_FLOOR_Y + 0.5, 0.05), 14);
        }
      },
      () => {
        this.state = 'settled';
        const report = ScoreSystem.settle(this.parcels);
        this.syncHudStats();
        this.audio.playGradeJingle(report.grade);
        this.hud.showSettlement(report);
      }
    );
  }

  private onCollision(h1: number, h2: number, started: boolean): void {
    if (!started) return;
    const nowSec = performance.now() / 1000;
    if (nowSec - this.roundStartTime < SPAWN_GRACE_SEC) return;

    const p1 = this.handleToParcel.get(h1);
    const p2 = this.handleToParcel.get(h2);
    if (!p1 && !p2) return;

    const v1 = p1 ? p1.body.linvel() : { x: 0, y: 0, z: 0 };
    const v2 = p2 ? p2.body.linvel() : { x: 0, y: 0, z: 0 };
    const relSpeed = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);

    if (relSpeed < 0.45) return;

    const surface: 'cardboard' | 'metal' | 'floor' =
      p1 && p2
        ? 'cardboard'
        : this.van.metalColliderHandles.has(h1) || this.van.metalColliderHandles.has(h2)
        ? 'metal'
        : 'floor';

    const primary = p1 ?? p2!;
    const pos = primary.body.translation();
    this.audio.playBoxImpact(primary.id, relSpeed * (primary.mass * 0.25 + 0.6), primary.mass, surface, pos.x);

    // Wake up cargo boxes on interior impacts so no box ever stays frozen/floating in sleep state
    if (pos.z < 0.25 && relSpeed > 0.7) {
      for (const p of this.parcels) {
        if (!p.isHeld && p.body.translation().z < 0.25 && p.body.isSleeping()) {
          p.body.wakeUp();
        }
      }
    }
    // Per user design: throwing boxes into the van NEVER causes damage;
    // only kicking (KickLeg + KickWindow) and doorway pinching cause damage.
  }

  private onContactForce(h1: number, h2: number, totalForce: number): void {
    const nowSec = performance.now() / 1000;
    if (nowSec > this.kickWindowEnd) return; // Only evaluate high-pressure crush forces inside KickWindow

    const p1 = this.handleToParcel.get(h1);
    const p2 = this.handleToParcel.get(h2);
    for (const p of [p1, p2]) {
      if (!p || p.damageState === 'broken') continue;
      if (totalForce > p.damageThreshold * 6.5) {
        const dmg = (totalForce / (p.damageThreshold * 6.5)) * 22;
        const transition = p.applyDamage(dmg, 'z');
        if (transition) {
          this.audio.playBoxDamage(transition, p.category === 'fragile', p.body.translation().x);
        }
      }
    }
  }

  private updateThrownTrackingAndFriction(): void {
    const nowSec = performance.now() / 1000;
    let maxSlideSpeed = 0;

    for (const p of this.parcels) {
      if (p.isHeld) continue;

      const vel = p.body.linvel();
      const speed = Math.hypot(vel.x, vel.y, vel.z);
      const horizSpeed = Math.hypot(vel.x, vel.z);
      if (Math.abs(vel.y) < 0.35 && horizSpeed > maxSlideSpeed && horizSpeed < 3.0) {
        maxSlideSpeed = horizSpeed;
      }

      // Track fallout frustration: thrown box enters van/doorway then rolls back to ground within 3s
      if (p.isThrown) {
        const zone = p.getZone();
        if (zone === 'inside' || zone === 'doorway') {
          p.enteredVanAfterThrow = true;
        }
        const elapsed = nowSec - p.thrownAtTime;
        if (elapsed > 0.5 && elapsed < 3.2 && zone === 'ground' && speed < 0.8) {
          p.isThrown = false;
          p.body.enableCcd(false);
          this.consecutiveFallouts++;
          if (this.consecutiveFallouts >= 2) {
            this.hud.showToast('塞不进去了？试试下方【踹一脚】！', 2200);
          }
        } else if (elapsed >= 3.2) {
          p.isThrown = false;
          p.body.enableCcd(false);
          if (zone === 'inside') {
            this.consecutiveFallouts = 0;
          }
        }
      }
    }

    this.audio.updateFriction(maxSlideSpeed);
  }

  private syncHudStats(): void {
    let remaining = 0;
    let loaded = 0;
    let broken = 0;
    let doorwayCount = 0;
    let nearDoorCount = 0;

    for (const p of this.parcels) {
      const zone = p.getZone();
      if (p.damageState === 'broken') broken++;

      if (zone === 'ground') {
        remaining++;
      } else {
        loaded++;
        if (zone === 'doorway') doorwayCount++;
        const pos = p.body.translation();
        if (pos.z >= -0.38 && pos.z <= 0.18 && pos.y >= VAN_FLOOR_Y - 0.05 && Math.abs(pos.x) <= VAN_HALF_W + 0.1) {
          nearDoorCount++;
        }
      }
    }

    // Trigger kick button when doorway trigger zone is congested, boxes protrude, or 2+ roll-outs happen
    if (nearDoorCount >= 4 || doorwayCount >= 1 || this.consecutiveFallouts >= 2) {
      this.kickUnlockedByOverflow = true;
    }

    this.hud.updateStats({
      remaining,
      loaded,
      broken,
      doorwayCount,
      kicksUsed: this.kicksUsed,
      kickRecommended:
        this.state === 'playing' &&
        loaded >= 2 &&
        (this.kickUnlockedByOverflow || nearDoorCount >= 3 || doorwayCount >= 1)
    });
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.cameraRig.update(dt);
    this.throwController.update(dt);
    this.physics.step(dt);

    for (const p of this.parcels) {
      p.syncVisual();
    }

    this.kickLeg.update(dt);
    this.updateThrownTrackingAndFriction();

    this.hudSyncAccum += dt;
    if (this.hudSyncAccum >= 0.15) {
      this.hudSyncAccum = 0;
      this.syncHudStats();
    }

    this.renderer.render(this.scene, this.cameraRig.camera);
  };
}
