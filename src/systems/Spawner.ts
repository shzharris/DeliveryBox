import * as THREE from 'three';
import { ParcelCategory, TARGET_CARGO_VOLUME } from '../core/constants';
import { PhysicsWorld } from '../core/PhysicsWorld';
import { ParcelBox, ParcelSpec } from '../entities/ParcelBox';

interface CategoryTemplate {
  category: ParcelCategory;
  weight: number;
  sizeRange: [[number, number], [number, number], [number, number]];
  massRange: [number, number];
  damageThreshold: number;
}

const TEMPLATES: CategoryTemplate[] = [
  {
    // 迷你小件（鞋盒/小包裹）：更小巧灵活，专门填缝
    category: 'small',
    weight: 0.28,
    sizeRange: [
      [0.18, 0.24],
      [0.13, 0.17],
      [0.15, 0.2]
    ],
    massRange: [0.7, 1.4],
    damageThreshold: 34
  },
  {
    // 标准纸箱（整体缩小的灵巧主力尺寸）
    category: 'standard',
    weight: 0.5,
    sizeRange: [
      [0.31, 0.38],
      [0.24, 0.31],
      [0.25, 0.32]
    ],
    massRange: [2.6, 4.6],
    damageThreshold: 56
  },
  {
    // 大号重件（每局仅 2~3 件，比之前更适中）
    category: 'heavy',
    weight: 0.07,
    sizeRange: [
      [0.42, 0.48],
      [0.33, 0.38],
      [0.34, 0.4]
    ],
    massRange: [8.5, 12.0],
    damageThreshold: 88
  },
  {
    // 易碎件（红标小中箱）
    category: 'fragile',
    weight: 0.15,
    sizeRange: [
      [0.24, 0.31],
      [0.2, 0.26],
      [0.21, 0.27]
    ],
    massRange: [1.6, 3.2],
    damageThreshold: 20
  }
];

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickTemplate(): CategoryTemplate {
  const r = Math.random();
  let acc = 0;
  for (const t of TEMPLATES) {
    acc += t.weight;
    if (r <= acc) return t;
  }
  return TEMPLATES[1];
}

export class Spawner {
  /**
   * Generates parcels whose total volume equals ~85% of the van's net cargo volume (~2.645 m^3)
   */
  public static generateSpecs(): ParcelSpec[] {
    const specs: ParcelSpec[] = [];
    let totalVol = 0;
    let id = 1;

    const seedOrder: ParcelCategory[] = [
      'heavy',
      'heavy',
      'fragile',
      'fragile',
      'fragile',
      'standard',
      'standard',
      'standard',
      'small',
      'small',
      'small',
      'small'
    ];

    let heavyCount = 0;
    const maxHeavy = 3;

    while (totalVol < TARGET_CARGO_VOLUME - 0.035 && specs.length < 58) {
      const cat = seedOrder[specs.length];
      let tpl = cat
        ? TEMPLATES.find((t) => t.category === cat) ?? TEMPLATES[1]
        : pickTemplate();
      if (tpl.category === 'heavy' && heavyCount >= maxHeavy) {
        tpl = TEMPLATES[1]; // fallback to standard
      }
      if (tpl.category === 'heavy') heavyCount++;

      let w = rand(tpl.sizeRange[0][0], tpl.sizeRange[0][1]);
      let h = rand(tpl.sizeRange[1][0], tpl.sizeRange[1][1]);
      let d = rand(tpl.sizeRange[2][0], tpl.sizeRange[2][1]);
      let vol = w * h * d;

      const remaining = TARGET_CARGO_VOLUME - totalVol;
      if (vol > remaining * 1.25 && remaining > 0.012) {
        const scale = Math.cbrt(remaining / vol);
        w = Math.max(0.2, w * scale);
        h = Math.max(0.14, h * scale);
        d = Math.max(0.16, d * scale);
        vol = w * h * d;
      }

      const mass = rand(tpl.massRange[0], tpl.massRange[1]);
      specs.push({
        id,
        label: String(id).padStart(2, '0'),
        category: tpl.category,
        size: [Number(w.toFixed(3)), Number(h.toFixed(3)), Number(d.toFixed(3))],
        mass: Number(mass.toFixed(2)),
        damageThreshold: tpl.damageThreshold
      });
      totalVol += vol;
      id++;
    }

    return specs;
  }

  /**
   * Arranges parcels in an ergonomic FRONT-DIAGONAL FAN (two semicircular wings)
   * centered around the player's standing position (0, 0, 2.25):
   * - Front corridor [-28°, +28°] stays 100% clear for the van cargo bay
   * - Left wing [-82°, -33°] & Right wing [+33°, +82°] hold concentric arcs
   *   with smaller boxes on the inner arc and larger/longer boxes on the outer arc.
   */
  public static spawnOnGround(
    specs: ParcelSpec[],
    scene: THREE.Scene,
    physics: PhysicsWorld
  ): ParcelBox[] {
    const parcels: ParcelBox[] = [];

    const originZ = 2.25;
    const leftSpecs: ParcelSpec[] = [];
    const rightSpecs: ParcelSpec[] = [];

    // Sort ascending by height so small boxes fill inner arc and tall/long boxes sit on outer arc
    const sortedAll = [...specs].sort((a, b) => {
      const keyA = a.category === 'flat' ? 0.55 : a.size[1];
      const keyB = b.category === 'flat' ? 0.55 : b.size[1];
      return keyA - keyB;
    });

    sortedAll.forEach((s, i) => {
      if (i % 2 === 0) leftSpecs.push(s);
      else rightSpecs.push(s);
    });

    const layoutFanWing = (wingSpecs: ParcelSpec[], side: -1 | 1) => {
      const rings = [
        { r: 1.48, startDeg: 36, endDeg: 80 },
        { r: 1.98, startDeg: 35, endDeg: 82 },
        { r: 2.48, startDeg: 34, endDeg: 84 }
      ];

      let ringIdx = 0;
      let layer = 0;
      let angleDeg = rings[0].startDeg;
      const gapMeters = 0.09;

      for (const spec of wingSpecs) {
        let ring = rings[ringIdx];
        // Width along the arc tangent (flat boxes lie tangentially along the arc!)
        const tangentSpan = spec.size[0];
        const angularStepDeg = ((tangentSpan + gapMeters) / ring.r) * (180 / Math.PI);

        if (angleDeg + angularStepDeg * 0.5 > ring.endDeg) {
          ringIdx++;
          if (ringIdx >= rings.length) {
            ringIdx = 0;
            layer++;
          }
          ring = rings[ringIdx];
          angleDeg = ring.startDeg + (layer % 2) * 4;
        }

        const placeDeg = angleDeg + angularStepDeg * 0.45;
        const theta = (side * placeDeg * Math.PI) / 180;

        const worldX = Math.sin(theta) * ring.r;
        const worldZ = originZ - Math.cos(theta) * ring.r;
        const worldY = spec.size[1] / 2 + 0.02 + layer * 0.48;

        // Orient box neatly tangent to the fan arc facing the player!
        const yaw = -theta + (Math.random() - 0.5) * 0.14;

        const box = new ParcelBox(spec, new THREE.Vector3(worldX, worldY, worldZ), yaw, scene, physics);
        parcels.push(box);

        angleDeg += angularStepDeg;
      }
    };

    layoutFanWing(leftSpecs, -1);
    layoutFanWing(rightSpecs, 1);

    // Pre-step physics silently so every box rests cleanly on the floor
    for (let i = 0; i < 90; i++) {
      physics.stepOnce(false);
    }
    for (const p of parcels) {
      p.syncVisual();
    }

    return parcels;
  }
}
