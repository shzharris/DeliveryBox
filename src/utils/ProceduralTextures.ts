import * as THREE from 'three';

let cachedCardboardBump: THREE.CanvasTexture | null = null;
let cachedDiamondPlate: { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null = null;
let cachedEpoxyFloor: THREE.CanvasTexture | null = null;
let cachedHazardTape: THREE.CanvasTexture | null = null;

/**
 * Shared corrugated cardboard bump map (flute lines + paper grain)
 */
export function getCardboardBumpMap(): THREE.CanvasTexture {
  if (cachedCardboardBump) return cachedCardboardBump;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal corrugation ribs
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? '#969696' : '#6c6c6c';
    ctx.fillRect(0, y, 256, 2);
  }
  // Fine kraft fiber speckles
  for (let i = 0; i < 2400; i++) {
    const v = 105 + Math.floor(Math.random() * 50);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cachedCardboardBump = tex;
  return tex;
}

/**
 * Van cargo floor anti-slip diamond-plate metal texture + bump map
 */
export function getDiamondPlateTextures(): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  if (cachedDiamondPlate) return cachedDiamondPlate;

  const mapC = document.createElement('canvas');
  mapC.width = 256;
  mapC.height = 256;
  const mctx = mapC.getContext('2d')!;

  const bumpC = document.createElement('canvas');
  bumpC.width = 256;
  bumpC.height = 256;
  const bctx = bumpC.getContext('2d')!;

  mctx.fillStyle = '#363c45';
  mctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#606060';
  bctx.fillRect(0, 0, 256, 256);

  // Brushed metal streaks & subtle scuffing
  for (let i = 0; i < 600; i++) {
    const v = 46 + Math.floor(Math.random() * 22);
    mctx.fillStyle = `rgba(${v},${v + 4},${v + 9},0.35)`;
    mctx.fillRect(Math.random() * 256, Math.random() * 256, 18, 2);
  }

  // Diamond-plate lugs
  const step = 32;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const diag = ((x / step + y / step) % 2) === 0;
      const drawLug = (ctx: CanvasRenderingContext2D, color: string) => {
        ctx.save();
        ctx.translate(x + step / 2, y + step / 2);
        ctx.rotate(diag ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      drawLug(mctx, '#4f5763');
      drawLug(bctx, '#e0e0e0');
    }
  }

  const map = new THREE.CanvasTexture(mapC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 4);
  map.colorSpace = THREE.SRGBColorSpace;

  const bump = new THREE.CanvasTexture(bumpC);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 4);

  cachedDiamondPlate = { map, bump };
  return cachedDiamondPlate;
}

/**
 * Industrial warehouse epoxy floor texture with expansion joints & subtle wear
 */
export function getEpoxyFloorTexture(): THREE.CanvasTexture {
  if (cachedEpoxyFloor) return cachedEpoxyFloor;

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Cool industrial slate-teal epoxy tone
  ctx.fillStyle = '#4e5861';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle epoxy mottled sheen & dust
  for (let i = 0; i < 2600; i++) {
    const shade = 68 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgba(${shade},${shade + 8},${shade + 14},0.22)`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
  }

  // Concrete tile expansion joint lines
  ctx.strokeStyle = 'rgba(28, 34, 40, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 509, 509);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  ctx.strokeRect(4, 4, 504, 504);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedEpoxyFloor = tex;
  return tex;
}

/**
 * Red-and-white reflective safety hazard tape for van bumper & doorway
 */
export function getHazardTapeTexture(): THREE.CanvasTexture {
  if (cachedHazardTape) return cachedHazardTape;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = '#dc2626';
  for (let x = -64; x < 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 32, 64);
    ctx.lineTo(x + 60, 0);
    ctx.lineTo(x + 28, 0);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedHazardTape = tex;
  return tex;
}

/**
 * Chinese blue license plate texture
 */
export function createLicensePlateTexture(text = '沪A·暴装666'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1449a8';
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = '#e8f0fe';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 248, 72);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 42);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Warehouse back wall signage banner texture
 */
export function createWarehouseSignTexture(
  title: string,
  subtitle: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillRect(0, 116, 512, 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 62);

  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 256, 98);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Comic onomatopoeia pop sprite texture (e.g. "砰！" / "咔嚓！")
 */
export function createComicPopTexture(word: string, bgColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 160);

  // Starburst comic speech shape
  ctx.save();
  ctx.translate(128, 80);
  ctx.beginPath();
  const spikes = 12;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? 105 : 64;
    const angle = (i * Math.PI) / spikes;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r * 0.65;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#111827';
  ctx.stroke();

  ctx.font = '900 54px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#111827';
  ctx.strokeText(word, 0, 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(word, 0, 4);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
