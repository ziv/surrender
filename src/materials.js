import * as THREE from 'three';
import { rng } from './util.js';

const TILE = 8; // metres covered by one repeat of the stucco texture

/** Greyscale stucco texture; `stain` 0..1 adds vertical drip marks and patches like weathered plaster. */
function stuccoTexture(stain) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rand = rng(1000 + Math.round(stain * 100));
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, size, size);

  // Fine grain.
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 232 + rand() * 23;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);

  // Soft blotches.
  for (let i = 0; i < 40 + stain * 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 20 + rand() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.75;
    const alpha = (0.03 + rand() * 0.07) * (0.4 + stain);
    g.addColorStop(0, dark ? `rgba(60,58,50,${alpha})` : `rgba(255,255,255,${alpha})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Rain streaks running down the wall.
  for (let i = 0; i < stain * 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const h = 60 + rand() * 220;
    const w = 2 + rand() * 9;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgba(45,44,38,${0.1 + rand() * 0.16})`);
    g.addColorStop(1, 'rgba(45,44,38,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / TILE, 1 / TILE);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function noiseTexture(base, spread, repeat) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rand = rng(base * 7 + 3);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = base + (rand() - 0.5) * spread;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Concrete pavers: a staggered bond of pale blocks with darker joints, 1.2 m per repeat. */
function paverTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rand = rng(77);
  const rows = 6;
  const cols = 3;
  const h = size / rows;
  const w = size / cols;
  for (let r = 0; r < rows; r++) {
    for (let k = -1; k < cols; k++) {
      const v = 228 + rand() * 14;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(k * w + (r % 2 ? w / 2 : 0) + 1, r * h + 1, w - 2, h - 2);
    }
  }
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const d = (rand() - 0.5) * 8;
    const joint = img.data[i] === 0 ? 198 : img.data[i];
    img.data[i] = img.data[i + 1] = img.data[i + 2] = joint + d;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / 1.2, 1 / 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createMaterials() {
  const textures = new Map();
  const walls = new Map();
  const solids = new Map();

  const std = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...extra });

  const m = {
    /** Textured wall material, cached by colour and stain level. */
    wall(color, stain = 0.3) {
      const level = Math.round(stain * 4) / 4;
      const key = `${color}|${level}`;
      if (!walls.has(key)) {
        if (!textures.has(level)) textures.set(level, stuccoTexture(level));
        walls.set(key, std(color, { map: textures.get(level), name: `wall_${color.slice(1)}_stain${level * 100}` }));
      }
      return walls.get(key);
    },
    /** Plain coloured material, cached by colour. */
    solid(color) {
      if (!solids.has(color)) solids.set(color, std(color, { name: `paint_${color.slice(1)}` }));
      return solids.get(color);
    },
    glass: std('#3d4b57', { roughness: 0.12, metalness: 0.75 }),
    glassBlue: std('#34506e', { roughness: 0.1, metalness: 0.8 }),
    storefront: std('#262d33', { roughness: 0.1, metalness: 0.7 }),
    screen: std('#14161c', { roughness: 0.35, metalness: 0.2 }),
    frame: std('#e6e4dc'),
    shutter: std('#dcd9cf'),
    rail: std('#3a3d40', { roughness: 0.6, metalness: 0.4 }),
    dark: std('#35332f'),
    ac: std('#d5d6d3', { roughness: 0.7 }),
    roof: std('#b9b6ad'),
    tank: std('#f2f2ee', { roughness: 0.5 }),
    metal: std('#8b9096', { roughness: 0.5, metalness: 0.6 }),
    column: std('#bdb8a9'),
    asphalt: std('#4b4d50', { map: noiseTexture(205, 40, 40), side: THREE.DoubleSide }),
    paving: std('#c2bcae', { map: noiseTexture(225, 26, 90), side: THREE.DoubleSide }),
    // For surfaces whose texture coordinates are in metres (the raised pavements and the road under them).
    asphaltFlat: std('#4b4d50', { map: noiseTexture(205, 40, 1 / 3) }),
    pavers: std('#c6c1b4', { map: paverTexture() }),
    soil: std('#5b4a3b'),
    markingYellow: std('#d9a521', { side: THREE.DoubleSide }),
    bollard: std('#4a4d50', { roughness: 0.6, metalness: 0.4 }),
    cabinet: std('#9aa09f', { roughness: 0.8 }),
    signBlue: std('#2456a6'),
    signWhite: std('#f2f2ee'),
    path: std('#cfc7b3', { side: THREE.DoubleSide }),
    cycle: std('#6f6763', { side: THREE.DoubleSide }),
    marking: std('#eeeeea', { side: THREE.DoubleSide }),
    curbRed: std('#b5483f'),
    curb: std('#d9d7d0'),
    grass: std('#6f8f4a', { map: noiseTexture(215, 60, 60), side: THREE.DoubleSide }),
    hedge: std('#3f6a35', { map: noiseTexture(200, 90, 3) }),
    stone: std('#c9c2ae', { map: noiseTexture(215, 50, 2) }),
    trunk: std('#5d4a3a'),
    leaves: [std('#4c7a3a'), std('#5d8a42'), std('#3f6b38'), std('#6d8f4b')],
    leavesFicus: [std('#335f2e'), std('#3d6b33'), std('#2c5529')],
    leavesOlive: [std('#7d8f6a'), std('#8a9a78')],
    leavesPalm: [std('#5a7a3a')],
    signalRed: std('#b3261e'),
    signalAmber: std('#c98a1b'),
    signalGreen: std('#2e8b4a'),
    signalBody: std('#1d1f21', { roughness: 0.6 }),
    pole: std('#6e6b66', { roughness: 0.7 }),
  };
  for (const key of ['asphalt', 'paving', 'path', 'cycle', 'marking', 'markingYellow', 'grass', 'asphaltFlat', 'soil']) m[key].userData.noCast = true;
  // Names carry over to exported files, where materials are otherwise anonymous.
  for (const [key, value] of Object.entries(m)) {
    if (Array.isArray(value)) value.forEach((mat, i) => (mat.name = `${key}_${i + 1}`));
    else if (value.isMaterial) value.name = key;
  }
  return m;
}
