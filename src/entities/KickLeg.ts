import * as THREE from 'three';
import gsap from 'gsap';
import { VAN_FLOOR_Y, VAN_HALF_W } from '../core/constants';
import { ParcelBox } from './ParcelBox';
import { createComicPopTexture } from '../utils/ProceduralTextures';

interface DustParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class KickLeg {
  private readonly group = new THREE.Group();
  private readonly particles: DustParticle[] = [];
  private readonly particleGeo = new THREE.BoxGeometry(0.035, 0.035, 0.01);
  private readonly particleMats = [
    new THREE.MeshStandardMaterial({ color: 0xc99c68, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xe2c79a, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.95 })
  ];
  private scene: THREE.Scene;
  private bangTexture: THREE.CanvasTexture;
  private crunchTexture: THREE.CanvasTexture;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.bangTexture = createComicPopTexture('砰！', '#f97316');
    this.crunchTexture = createComicPopTexture('咔嚓！', '#ef4444');
    this.buildLegVisual();
    this.group.visible = false;
    scene.add(this.group);
  }

  private buildLegVisual(): void {
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x263f63, roughness: 0.85 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.7 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.95 });
    const toeCapMat = new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.55 });

    // Cargo pants leg (horizontal cylinder extending toward +Z)
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.05, 12), pantsMat);
    leg.rotation.x = Math.PI / 2;
    leg.position.set(0, 0, 0.58);
    leg.castShadow = true;
    this.group.add(leg);

    // Work boot ankle
    const ankle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.16), bootMat);
    ankle.position.set(0, 0.02, 0.06);
    this.group.add(ankle);

    // Boot foot pointing upward (sole facing -Z toward the cargo)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.34, 0.12), bootMat);
    foot.position.set(0, 0.07, 0.0);
    this.group.add(foot);

    // Heavy rubber sole facing -Z
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.035), soleMat);
    sole.position.set(0, 0.07, -0.075);
    this.group.add(sole);

    // Reinforced safety toe cap
    const toeCap = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.11, 0.13), toeCapMat);
    toeCap.position.set(0, 0.2, -0.005);
    this.group.add(toeCap);
  }

  /**
   * Executes the fixed-target flying kick with Squash-First + Damped Fan Impulse (GDD 10.2)
   */
  public triggerKick(
    parcels: ParcelBox[],
    callbacks: {
      onWhoosh: () => void;
      onImpact: (crushedBoxes: ParcelBox[]) => void;
      onComplete: () => void;
    }
  ): void {
    this.group.visible = true;
    this.group.position.set(0.18, VAN_FLOOR_Y + 0.22, 1.55);
    this.group.rotation.set(-0.22, -0.1, 0.08);

    callbacks.onWhoosh();

    const tl = gsap.timeline({
      onComplete: () => {
        this.group.visible = false;
        callbacks.onComplete();
      }
    });

    // 1. Brief wind-up
    tl.to(this.group.position, {
      x: 0.12,
      y: VAN_FLOOR_Y + 0.18,
      z: 1.75,
      duration: 0.1,
      ease: 'power2.out'
    });

    // 2. Explosive kick to rear door center-lower zone
    tl.to(this.group.position, {
      x: 0,
      y: VAN_FLOOR_Y + 0.36,
      z: -0.04,
      duration: 0.1,
      ease: 'power4.in',
      onComplete: () => {
        const crushed = this.applySquashAndFanImpulse(parcels);
        const impactPos = new THREE.Vector3(0, VAN_FLOOR_Y + 0.44, -0.02);
        this.spawnBurst(impactPos, 20);
        this.spawnComicPop(impactPos, crushed.length > 0);
        callbacks.onImpact(crushed);
      }
    });
    tl.to(
      this.group.rotation,
      { x: 0.06, y: 0, z: 0, duration: 0.1, ease: 'power4.in' },
      '<'
    );

    // 3. Brief impact hold + recoil
    tl.to(this.group.position, {
      z: 0.08,
      duration: 0.08,
      ease: 'power1.out'
    });

    // 4. Retract leg
    tl.to(this.group.position, {
      x: 0.22,
      y: VAN_FLOOR_Y - 0.15,
      z: 1.8,
      duration: 0.26,
      ease: 'power2.inOut'
    });
  }

  /**
   * GDD 10.2: Squash-first on over-threshold boxes in the kick chain, then apply damped fan impulse
   */
  private applySquashAndFanImpulse(parcels: ParcelBox[]): ParcelBox[] {
    const crushed: ParcelBox[] = [];

    // Select boxes in doorway or cargo bay
    const cargoBoxes = parcels.filter((p) => {
      if (p.isHeld) return false;
      const pos = p.body.translation();
      return pos.y >= VAN_FLOOR_Y - 0.1 && pos.z <= 0.42 && Math.abs(pos.x) <= VAN_HALF_W + 0.2;
    });

    // Sort front-to-back (closest to door z=0 first)
    cargoBoxes.sort((a, b) => b.body.translation().z - a.body.translation().z);

    // Count density to scale crush pressure realistically
    const densityFactor = Math.min(1.6, 0.75 + cargoBoxes.length / 26);

    // Step A: Squash-first on boxes that exceed damage threshold in the compression chain
    for (const p of cargoBoxes) {
      const pos = p.body.translation();
      // Front & rear-wall-sandwiched boxes take strongest compression
      const nearDoor = pos.z > -0.75 ? 1.0 : pos.z > -1.35 ? 0.65 : 0.45;
      const centerAlign = Math.max(0.35, 1 - Math.abs(pos.x) / (VAN_HALF_W + 0.25));
      const crushForce = 62 * nearDoor * centerAlign * densityFactor;

      if (crushForce > p.damageThreshold * 0.55) {
        const dmg = ((crushForce - p.damageThreshold * 0.45) / p.damageThreshold) * 68;
        const transition = p.applyDamage(Math.max(18, dmg), 'z');
        if (transition === 'broken') {
          crushed.push(p);
          this.spawnBurst(new THREE.Vector3(pos.x, pos.y, pos.z), 8);
        }
      }
    }

    // Step B: Apply damped fan-shaped inward (-Z) impulse with velocity cap to prevent explosion
    for (const p of cargoBoxes) {
      const pos = p.body.translation();
      const distFromDoor = Math.max(0, 0.35 - pos.z); // 0 at door, ~2.2 at front wall
      const falloff = Math.max(0.18, 1 - distFromDoor / 2.25);

      const speedZ = -Math.min(4.2, 3.6 * falloff);
      const fanX = pos.x * 0.45 * falloff;
      const liftY = 0.55 * falloff;

      p.body.wakeUp();
      p.body.setLinearDamping(1.8);
      p.body.setAngularDamping(1.6);

      const cur = p.body.linvel();
      p.body.setLinvel(
        {
          x: Math.max(-2.2, Math.min(2.2, cur.x * 0.3 + fanX)),
          y: Math.max(-1.5, Math.min(2.0, cur.y * 0.3 + liftY)),
          z: Math.max(-4.4, Math.min(0.5, cur.z * 0.2 + speedZ))
        },
        true
      );

      // Restore normal damping after kick settles
      setTimeout(() => {
        try {
          p.body.setLinearDamping(0.14);
          p.body.setAngularDamping(0.22);
          p.body.wakeUp();
        } catch {
          // world might have been reset
        }
      }, 360);
    }

    return crushed;
  }

  private spawnComicPop(origin: THREE.Vector3, hasCrushed: boolean): void {
    // 1. Expanding white shockwave ring
    const ringGeo = new THREE.RingGeometry(0.08, 0.14, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffedd5,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(origin).add(new THREE.Vector3(0, 0, 0.08));
    this.scene.add(ring);

    gsap.to(ring.scale, { x: 4.2, y: 4.2, z: 1, duration: 0.28, ease: 'power2.out' });
    gsap.to(ringMat, {
      opacity: 0,
      duration: 0.28,
      ease: 'power2.out',
      onComplete: () => {
        this.scene.remove(ring);
        ringGeo.dispose();
        ringMat.dispose();
      }
    });

    // 2. Comic "砰！" / "咔嚓！" pop sprite
    const spriteMat = new THREE.SpriteMaterial({
      map: hasCrushed ? this.crunchTexture : this.bangTexture,
      transparent: true,
      depthTest: false
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.22, 0.15));
    sprite.scale.set(0.1, 0.06, 1);
    sprite.renderOrder = 1000;
    this.scene.add(sprite);

    const tl = gsap.timeline({
      onComplete: () => {
        this.scene.remove(sprite);
        spriteMat.dispose();
      }
    });
    tl.to(sprite.scale, { x: 0.72, y: 0.45, duration: 0.14, ease: 'back.out(2.2)' });
    tl.to(sprite.position, { y: sprite.position.y + 0.18, duration: 0.42, ease: 'power1.out' }, '<');
    tl.to(spriteMat, { opacity: 0, duration: 0.22, ease: 'power2.in' }, '+=0.14');
  }

  public spawnBurst(origin: THREE.Vector3, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = this.particleMats[i % this.particleMats.length];
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(origin).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 0.35,
          (Math.random() - 0.5) * 0.2
        )
      );
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.2,
          0.9 + Math.random() * 1.8,
          0.3 + Math.random() * 1.6
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.35
      });
    }
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 9.81 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const scale = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.01, scale));
    }
  }
}
