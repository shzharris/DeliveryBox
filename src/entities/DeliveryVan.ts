import * as THREE from 'three';
import gsap from 'gsap';
import {
  ARCH_CENTER_Z,
  ARCH_HEIGHT,
  ARCH_LENGTH,
  ARCH_WIDTH,
  PICKUP_BOUND_X,
  PICKUP_BOUND_Z_MAX,
  VAN_DEPTH,
  VAN_FLOOR_Y,
  VAN_HALF_W,
  VAN_HEIGHT,
  VAN_ROOF_Y,
  VAN_WIDTH
} from '../core/constants';
import { PhysicsWorld } from '../core/PhysicsWorld';
import {
  createLicensePlateTexture,
  createWarehouseSignTexture,
  getDiamondPlateTextures,
  getEpoxyFloorTexture,
  getHazardTapeTexture
} from '../utils/ProceduralTextures';

export class DeliveryVan {
  public readonly group = new THREE.Group();
  public readonly raycastTargets: THREE.Object3D[] = [];
  public readonly metalColliderHandles = new Set<number>();
  public floorColliderHandle = -1;

  private doorPivot = new THREE.Group();
  private doorOpenAngle = -1.78; // tilted upward open (~102 deg)

  constructor(scene: THREE.Scene, physics: PhysicsWorld) {
    this.buildWarehouseVisuals(scene);
    this.buildVanVisuals();
    this.rebuildPhysics(physics);
    scene.add(this.group);
  }

  public rebuildPhysics(physics: PhysicsWorld): void {
    this.metalColliderHandles.clear();
    this.buildWarehousePhysics(physics);
    this.buildVanPhysics(physics);
  }

  private buildWarehouseVisuals(scene: THREE.Scene): void {
    // 1. Industrial epoxy warehouse floor
    const floorTex = getEpoxyFloorTexture();
    const floorGeo = new THREE.PlaneGeometry(26, 26);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.08
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Yellow parking bay lines
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.65
    });
    const leftLine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.004, 5.2), stripeMat);
    leftLine.position.set(-1.22, 0.002, -1.1);
    scene.add(leftLine);

    const rightLine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.004, 5.2), stripeMat);
    rightLine.position.set(1.22, 0.002, -1.1);
    scene.add(rightLine);

    // Left & Right fan-shaped parcel sorting arcs painted on warehouse floor around player (0, 2.25)
    const matMaterial = new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      roughness: 0.85,
      side: THREE.DoubleSide
    });
    const fanOutlineMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.6,
      side: THREE.DoubleSide
    });

    const addFanWingFloor = (side: -1 | 1) => {
      const startDeg = side === 1 ? 90 - 86 : 90 + 32;
      const sweepDeg = 54;
      const ringGeo = new THREE.RingGeometry(
        1.22,
        2.78,
        28,
        1,
        (startDeg * Math.PI) / 180,
        (sweepDeg * Math.PI) / 180
      );
      ringGeo.rotateX(-Math.PI / 2);
      const pad = new THREE.Mesh(ringGeo, matMaterial);
      pad.position.set(0, 0.0025, 2.25);
      pad.receiveShadow = true;
      scene.add(pad);

      const arcGeo = new THREE.RingGeometry(
        1.19,
        1.24,
        28,
        1,
        (startDeg * Math.PI) / 180,
        (sweepDeg * Math.PI) / 180
      );
      arcGeo.rotateX(-Math.PI / 2);
      const arc = new THREE.Mesh(arcGeo, fanOutlineMat);
      arc.position.set(0, 0.0035, 2.25);
      scene.add(arc);
    };
    addFanWingFloor(-1);
    addFanWingFloor(1);

    // 2. Warehouse walls & structural columns
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x38414d, roughness: 0.9 });
    const wainscotMat = new THREE.MeshStandardMaterial({ color: 0x2b333e, roughness: 0.85 });

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(22, 6.5, 0.3), wallMat);
    backWall.position.set(0, 3.25, -6.5);
    scene.add(backWall);

    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(22, 1.3, 0.34), wainscotMat);
    backTrim.position.set(0, 0.65, -6.48);
    scene.add(backTrim);

    const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6.5, 18), wallMat);
    sideWallL.position.set(-7.5, 3.25, -1);
    scene.add(sideWallL);

    const sideWallR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6.5, 18), wallMat);
    sideWallR.position.set(7.5, 3.25, -1);
    scene.add(sideWallR);

    // Warehouse banner sign on back wall
    const signTex = createWarehouseSignTexture('极速分拣仓 · 03号装车位', 'FAST PARCEL HUB — 文明装车 严禁脚踹(才怪)');
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.1, 0.08),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 })
    );
    signBoard.position.set(0, 3.65, -6.3);
    scene.add(signBoard);

    // Overhead industrial hanging bay lamps
    const lampShadeMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.5, roughness: 0.5 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e7,
      emissive: 0xffefc2,
      emissiveIntensity: 1.6
    });
    for (const x of [-2.8, 0, 2.8]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6), lampShadeMat);
      cord.position.set(x, 5.2, -1.5);
      scene.add(cord);

      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.24, 14), lampShadeMat);
      shade.position.set(x, 4.45, -1.5);
      scene.add(shade);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), bulbMat);
      bulb.position.set(x, 4.35, -1.5);
      scene.add(bulb);
    }

    // 3. Stocked warehouse shelving racks on left & right background
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x24476e, roughness: 0.55, metalness: 0.35 });
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0xe07a24, roughness: 0.65 });
    const decoBoxMat1 = new THREE.MeshStandardMaterial({ color: 0xc29563, roughness: 0.88 });
    const decoBoxMat2 = new THREE.MeshStandardMaterial({ color: 0xb3824e, roughness: 0.88 });
    const crateBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.55 });

    for (const side of [-1, 1]) {
      const rack = new THREE.Group();
      for (const dz of [-4.2, -2.0, 0.2]) {
        const postFront = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.6, 0.08), rackMat);
        postFront.position.set(side * 4.5, 1.8, dz);
        rack.add(postFront);
        const postBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.6, 0.08), rackMat);
        postBack.position.set(side * 5.3, 1.8, dz);
        rack.add(postBack);
      }
      for (const y of [0.95, 2.05, 3.15]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 4.5), shelfMat);
        beam.position.set(side * 4.9, y, -2.0);
        rack.add(beam);

        // Decorative stocked boxes & blue turnover crates on shelves
        for (let i = 0; i < 6; i++) {
          const z = -3.8 + i * 0.72;
          const isCrate = (i + Math.round(y)) % 3 === 0;
          const h = isCrate ? 0.36 : 0.42 + ((i * 7) % 3) * 0.09;
          const prop = new THREE.Mesh(
            new THREE.BoxGeometry(0.56, h, 0.52),
            isCrate ? crateBlueMat : i % 2 === 0 ? decoBoxMat1 : decoBoxMat2
          );
          prop.position.set(side * 4.9, y + 0.04 + h / 2, z);
          rack.add(prop);
        }
      }
      scene.add(rack);
    }
  }

  private buildWarehousePhysics(physics: PhysicsWorld): void {
    const RAPIER = physics.rapier;

    // Physics floor collider
    const floorBody = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const floorCol = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(12, 0.5, 12)
        .setTranslation(0, -0.5, 0)
        .setFriction(0.75)
        .setRestitution(0.08),
      floorBody
    );
    this.floorColliderHandle = floorCol.handle;

    // 3-sided invisible air walls around pickup zone
    const airWallBody = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.25, 2.0, 3.0)
        .setTranslation(-PICKUP_BOUND_X - 0.25, 2.0, 1.3)
        .setFriction(0.2)
        .setRestitution(0.25),
      airWallBody
    );
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.25, 2.0, 3.0)
        .setTranslation(PICKUP_BOUND_X + 0.25, 2.0, 1.3)
        .setFriction(0.2)
        .setRestitution(0.25),
      airWallBody
    );
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(3.4, 2.0, 0.25)
        .setTranslation(0, 2.0, PICKUP_BOUND_Z_MAX + 0.25)
        .setFriction(0.2)
        .setRestitution(0.25),
      airWallBody
    );
  }

  private buildVanVisuals(): void {
    const diamond = getDiamondPlateTextures();
    const hazardTex = getHazardTapeTexture();
    const plateTex = createLicensePlateTexture('沪A·暴装666');

    const exteriorPaint = new THREE.MeshStandardMaterial({
      color: 0xeef2f6,
      roughness: 0.3,
      metalness: 0.18
    });
    const interiorMetal = new THREE.MeshStandardMaterial({
      color: 0xc2cbd4,
      roughness: 0.6,
      metalness: 0.25
    });
    const ribMetalMat = new THREE.MeshStandardMaterial({
      color: 0x9aa5b1,
      roughness: 0.5,
      metalness: 0.35
    });
    const cargoFloorMat = new THREE.MeshStandardMaterial({
      map: diamond.map,
      bumpMap: diamond.bump,
      bumpScale: 0.012,
      roughness: 0.62,
      metalness: 0.42
    });
    const wheelArchMat = new THREE.MeshStandardMaterial({
      color: 0xd0d7df,
      roughness: 0.55,
      metalness: 0.14
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1e2228,
      roughness: 0.82
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.2,
      metalness: 0.85
    });
    const tailLightMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x6b0b0b,
      roughness: 0.22
    });
    const amberLightMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x5c3400,
      roughness: 0.28
    });
    const reverseLightMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x475569,
      roughness: 0.2
    });
    const hazardTapeMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.38,
      metalness: 0.1
    });

    const wallThick = 0.08;

    // 1. Anti-slip diamond-plate cargo floor (raycast target)
    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH, 0.06, VAN_DEPTH),
      cargoFloorMat
    );
    floorMesh.position.set(0, VAN_FLOOR_Y - 0.03, -VAN_DEPTH / 2);
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);
    this.raycastTargets.push(floorMesh);

    // Rear threshold red-white reflective safety strip at z = 0
    const threshold = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + 0.04, 0.035, 0.055),
      hazardTapeMat
    );
    threshold.position.set(0, VAN_FLOOR_Y - 0.014, 0.015);
    this.group.add(threshold);

    // 2. Left & right interior walls + structural reinforcement ribs & tie-down bars
    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, VAN_HEIGHT, VAN_DEPTH),
      interiorMetal
    );
    leftWall.position.set(-VAN_HALF_W - wallThick / 2, VAN_FLOOR_Y + VAN_HEIGHT / 2, -VAN_DEPTH / 2);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    this.group.add(leftWall);
    this.raycastTargets.push(leftWall);

    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, VAN_HEIGHT, VAN_DEPTH),
      interiorMetal
    );
    rightWall.position.set(VAN_HALF_W + wallThick / 2, VAN_FLOOR_Y + VAN_HEIGHT / 2, -VAN_DEPTH / 2);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    this.group.add(rightWall);
    this.raycastTargets.push(rightWall);

    // Interior wall horizontal scuff rails & vertical ribs
    for (const side of [-1, 1]) {
      const innerX = side * (VAN_HALF_W - 0.008);
      for (const yOff of [0.48, 0.92]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(0.016, 0.045, VAN_DEPTH - 0.14),
          ribMetalMat
        );
        rail.position.set(innerX, VAN_FLOOR_Y + yOff, -VAN_DEPTH / 2);
        this.group.add(rail);
      }
      for (const zRib of [-0.45, -1.05, -1.6]) {
        const vRib = new THREE.Mesh(
          new THREE.BoxGeometry(0.014, VAN_HEIGHT - 0.12, 0.05),
          ribMetalMat
        );
        vRib.position.set(innerX, VAN_FLOOR_Y + VAN_HEIGHT / 2, zRib);
        this.group.add(vRib);
      }
    }

    // 3. Front bulkhead + cab divider protective steel grille window
    const bulkhead = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + wallThick * 2, VAN_HEIGHT, wallThick),
      interiorMetal
    );
    bulkhead.position.set(0, VAN_FLOOR_Y + VAN_HEIGHT / 2, -VAN_DEPTH - wallThick / 2);
    bulkhead.receiveShadow = true;
    this.group.add(bulkhead);
    this.raycastTargets.push(bulkhead);

    // Cab divider dark window recess + protective vertical bars
    const cabWindowBg = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.36, 0.02),
      darkTrimMat
    );
    cabWindowBg.position.set(0, VAN_FLOOR_Y + 0.92, -VAN_DEPTH + 0.008);
    this.group.add(cabWindowBg);

    for (let bx = -0.38; bx <= 0.38; bx += 0.125) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 6), ribMetalMat);
      bar.position.set(bx, VAN_FLOOR_Y + 0.92, -VAN_DEPTH + 0.02);
      this.group.add(bar);
    }

    // 4. Roof + interior LED dome strip housing
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + wallThick * 2 + 0.08, 0.1, VAN_DEPTH + 0.1),
      exteriorPaint
    );
    roof.position.set(0, VAN_ROOF_Y + 0.05, -VAN_DEPTH / 2);
    roof.castShadow = true;
    roof.receiveShadow = true;
    this.group.add(roof);

    const ledBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.022, 0.12),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xfff3d6,
        emissiveIntensity: 1.5
      })
    );
    ledBar.position.set(0, VAN_ROOF_Y - 0.012, -VAN_DEPTH * 0.45);
    this.group.add(ledBar);

    const interiorLight = new THREE.PointLight(0xfff4e0, 2.5, 4.2, 1.35);
    interiorLight.position.set(0, VAN_ROOF_Y - 0.08, -VAN_DEPTH * 0.48);
    this.group.add(interiorLight);

    // 5. Left & right wheel arches (rounded-trapezoid silhouette)
    const createArchVisual = (side: -1 | 1) => {
      const shape = new THREE.Shape();
      const halfL = ARCH_LENGTH / 2;
      const topHalfL = ARCH_LENGTH * 0.34;
      shape.moveTo(-halfL, 0);
      shape.lineTo(-topHalfL, ARCH_HEIGHT);
      shape.lineTo(topHalfL, ARCH_HEIGHT);
      shape.lineTo(halfL, 0);
      shape.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: ARCH_WIDTH,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 2
      });
      extrudeGeo.rotateY(Math.PI / 2);
      const mesh = new THREE.Mesh(extrudeGeo, wheelArchMat);
      const xPos = side === -1 ? -VAN_HALF_W : VAN_HALF_W - ARCH_WIDTH;
      mesh.position.set(xPos, VAN_FLOOR_Y, ARCH_CENTER_Z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.raycastTargets.push(mesh);
    };
    createArchVisual(-1);
    createArchVisual(1);

    // 6. Black rubber weatherstrip seal around rear doorway opening
    const sealL = new THREE.Mesh(new THREE.BoxGeometry(0.03, VAN_HEIGHT + 0.04, 0.03), darkTrimMat);
    sealL.position.set(-VAN_HALF_W - 0.01, VAN_FLOOR_Y + VAN_HEIGHT / 2, 0.015);
    this.group.add(sealL);
    const sealR = sealL.clone();
    sealR.position.x = VAN_HALF_W + 0.01;
    this.group.add(sealR);
    const sealTop = new THREE.Mesh(new THREE.BoxGeometry(VAN_WIDTH + 0.04, 0.03, 0.03), darkTrimMat);
    sealTop.position.set(0, VAN_ROOF_Y + 0.01, 0.015);
    this.group.add(sealTop);

    // 7. Exterior body shell, bumper, license plate, tail lights & wheels
    const outerSideL = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, VAN_HEIGHT + 0.18, VAN_DEPTH + 0.14),
      exteriorPaint
    );
    outerSideL.position.set(-VAN_HALF_W - wallThick - 0.03, VAN_FLOOR_Y + VAN_HEIGHT / 2 - 0.02, -VAN_DEPTH / 2);
    outerSideL.castShadow = true;
    this.group.add(outerSideL);

    const outerSideR = outerSideL.clone();
    outerSideR.position.x = VAN_HALF_W + wallThick + 0.03;
    this.group.add(outerSideR);

    // Rear bumper + reflective hazard strip + license plate
    const bumper = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + 0.28, 0.2, 0.14),
      darkTrimMat
    );
    bumper.position.set(0, VAN_FLOOR_Y - 0.14, 0.03);
    bumper.castShadow = true;
    this.group.add(bumper);

    for (const side of [-1, 1]) {
      const refl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.015), hazardTapeMat);
      refl.position.set(side * 0.56, VAN_FLOOR_Y - 0.14, 0.105);
      this.group.add(refl);
    }

    const plateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.13, 0.015),
      new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35 })
    );
    plateMesh.position.set(0, VAN_FLOOR_Y - 0.14, 0.105);
    this.group.add(plateMesh);

    const underbody = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + 0.1, 0.22, VAN_DEPTH + 1.1),
      darkTrimMat
    );
    underbody.position.set(0, VAN_FLOOR_Y - 0.2, -VAN_DEPTH / 2 - 0.45);
    this.group.add(underbody);

    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + 0.22, VAN_HEIGHT + 0.12, 1.35),
      exteriorPaint
    );
    cab.position.set(0, VAN_FLOOR_Y + VAN_HEIGHT / 2, -VAN_DEPTH - 0.72);
    cab.castShadow = true;
    this.group.add(cab);

    // Rear pillars & multi-segment tail lights (brake + turn + reverse)
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, VAN_HEIGHT + 0.12, 0.09),
        exteriorPaint
      );
      pillar.position.set(side * (VAN_HALF_W + 0.075), VAN_FLOOR_Y + VAN_HEIGHT / 2 + 0.02, 0.02);
      this.group.add(pillar);

      const tLight = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.22, 0.045), tailLightMat);
      tLight.position.set(side * (VAN_HALF_W + 0.075), VAN_FLOOR_Y + 0.18, 0.065);
      this.group.add(tLight);

      const revLight = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.07, 0.045), reverseLightMat);
      revLight.position.set(side * (VAN_HALF_W + 0.075), VAN_FLOOR_Y + 0.33, 0.065);
      this.group.add(revLight);

      const turnLight = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.09, 0.045), amberLightMat);
      turnLight.position.set(side * (VAN_HALF_W + 0.075), VAN_FLOOR_Y + 0.42, 0.065);
      this.group.add(turnLight);

      // Decorative hydraulic strut mounted along upper doorway corner
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8), chromeMat);
      strut.position.set(side * (VAN_HALF_W - 0.02), VAN_ROOF_Y - 0.14, 0.08);
      strut.rotation.x = 0.62;
      this.group.add(strut);
    }

    // Rear wheels
    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 20);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.21, 14);
    hubGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const z of [ARCH_CENTER_Z, -VAN_DEPTH - 0.75]) {
        const tire = new THREE.Mesh(wheelGeo, darkTrimMat);
        tire.position.set(side * (VAN_HALF_W + 0.08), 0.32, z);
        tire.castShadow = true;
        this.group.add(tire);
        const hub = new THREE.Mesh(hubGeo, chromeMat);
        hub.position.copy(tire.position);
        this.group.add(hub);
      }
    }

    // 8. Animated rear tailgate door
    this.doorPivot.position.set(0, VAN_ROOF_Y + 0.02, 0.04);
    const doorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(VAN_WIDTH + 0.16, VAN_HEIGHT + 0.06, 0.06),
      exteriorPaint
    );
    doorPanel.position.set(0, -(VAN_HEIGHT + 0.06) / 2, 0);
    doorPanel.castShadow = true;
    this.doorPivot.add(doorPanel);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x222e3a,
      roughness: 0.12,
      metalness: 0.45
    });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(VAN_WIDTH - 0.14, 0.5, 0.07), glassMat);
    glass.position.set(0, -0.38, 0);
    this.doorPivot.add(glass);

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.09), darkTrimMat);
    handle.position.set(0, -0.82, 0.02);
    this.doorPivot.add(handle);

    const doorPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.12, 0.015),
      new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35 })
    );
    doorPlate.position.set(0, -0.98, 0.036);
    this.doorPivot.add(doorPlate);

    this.doorPivot.rotation.x = this.doorOpenAngle;
    this.group.add(this.doorPivot);
  }

  private buildVanPhysics(physics: PhysicsWorld): void {
    const RAPIER = physics.rapier;
    const vanBody = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    const T = 0.45;
    const addMetalBox = (
      hx: number,
      hy: number,
      hz: number,
      x: number,
      y: number,
      z: number,
      friction = 0.65
    ) => {
      const col = physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz)
          .setTranslation(x, y, z)
          .setFriction(friction)
          .setRestitution(0.08),
        vanBody
      );
      this.metalColliderHandles.add(col.handle);
    };

    addMetalBox(
      VAN_HALF_W + T,
      T / 2,
      VAN_DEPTH / 2 + 0.05,
      0,
      VAN_FLOOR_Y - T / 2,
      -VAN_DEPTH / 2 - 0.05,
      0.72
    );

    addMetalBox(
      VAN_HALF_W + 0.12,
      (VAN_FLOOR_Y - 0.02) / 2,
      0.2,
      0,
      (VAN_FLOOR_Y - 0.02) / 2,
      -0.2,
      0.5
    );

    addMetalBox(
      T / 2,
      VAN_HEIGHT / 2 + T / 2,
      VAN_DEPTH / 2 + T / 2,
      -VAN_HALF_W - T / 2,
      VAN_FLOOR_Y + VAN_HEIGHT / 2,
      -VAN_DEPTH / 2 - T / 4,
      0.16
    );

    addMetalBox(
      T / 2,
      VAN_HEIGHT / 2 + T / 2,
      VAN_DEPTH / 2 + T / 2,
      VAN_HALF_W + T / 2,
      VAN_FLOOR_Y + VAN_HEIGHT / 2,
      -VAN_DEPTH / 2 - T / 4,
      0.16
    );

    addMetalBox(
      VAN_HALF_W + T,
      T / 2,
      VAN_DEPTH / 2 + T / 2,
      0,
      VAN_ROOF_Y + T / 2,
      -VAN_DEPTH / 2 - T / 4,
      0.16
    );

    addMetalBox(
      VAN_HALF_W + T,
      VAN_HEIGHT / 2 + T / 2,
      T / 2,
      0,
      VAN_FLOOR_Y + VAN_HEIGHT / 2,
      -VAN_DEPTH - T / 2,
      0.18
    );

    const addArchCollider = (side: -1 | 1) => {
      const halfL = ARCH_LENGTH / 2;
      const topHalfL = ARCH_LENGTH * 0.34;
      const xOuter = side * VAN_HALF_W;
      const xInner = side * (VAN_HALF_W - ARCH_WIDTH);
      const y0 = VAN_FLOOR_Y;
      const y1 = VAN_FLOOR_Y + ARCH_HEIGHT;
      const z0 = ARCH_CENTER_Z - halfL;
      const z1 = ARCH_CENTER_Z - topHalfL;
      const z2 = ARCH_CENTER_Z + topHalfL;
      const z3 = ARCH_CENTER_Z + halfL;

      const pts = new Float32Array([
        xOuter, y0, z0,
        xOuter, y1, z1,
        xOuter, y1, z2,
        xOuter, y0, z3,
        xInner, y0, z0,
        xInner, y1, z1,
        xInner, y1, z2,
        xInner, y0, z3
      ]);
      const desc = RAPIER.ColliderDesc.convexHull(pts);
      if (desc) {
        const col = physics.world.createCollider(
          desc.setFriction(0.5).setRestitution(0.1),
          vanBody
        );
        this.metalColliderHandles.add(col.handle);
      }
    };
    addArchCollider(-1);
    addArchCollider(1);
  }

  public animateDoorClose(onSlamImpact: () => void, onComplete: () => void): void {
    gsap.killTweensOf(this.doorPivot.rotation);
    gsap.to(this.doorPivot.rotation, {
      x: 0.02,
      duration: 0.38,
      ease: 'power3.in',
      onComplete: () => {
        onSlamImpact();
        gsap.to(this.doorPivot.rotation, {
          x: 0,
          duration: 0.14,
          ease: 'bounce.out',
          onComplete
        });
      }
    });
  }

  public resetDoor(): void {
    gsap.killTweensOf(this.doorPivot.rotation);
    this.doorPivot.rotation.x = this.doorOpenAngle;
  }
}
