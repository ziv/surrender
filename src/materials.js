import * as THREE from 'three';
import { rng } from './util.js';

const TILE = 8; // metres covered by one repeat of the stucco texture

/** Runs a drawing at the nine offsets that make it wrap around the edges of a tiling canvas. */
function wrapped(ctx, size, draw) {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      ctx.save();
      ctx.translate(dx, dy);
      draw();
      ctx.restore();
    }
  }
}

/** An uneven closed outline around a point, as a canvas path. */
function blob(ctx, rand, x, y, r, squash = 1) {
  const n = 9 + Math.floor(rand() * 5);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = r * (0.55 + rand() * 0.6);
    pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * squash]);
  }
  return () => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  };
}

/** A wandering hairline, as a list of points. */
function crack(rand, x, y, length, step) {
  const pts = [[x, y]];
  let a = rand() * Math.PI * 2;
  for (let d = 0; d < length; d += step) {
    a += (rand() - 0.5) * 1.1;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Greyscale stucco texture; `stain` 0..1 adds vertical drip marks and patches like weathered
 * plaster, `peel` 0..1 adds cracks and places where the plaster has come off the wall.
 */
function stuccoTexture(stain, peel = 0) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rand = rng(1000 + Math.round(stain * 100) + Math.round(peel * 100) * 977);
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

  // Fallen plaster: the darker render underneath, a lit lower lip and a shadow under the upper one.
  for (let i = 0; i < peel * 16; i++) {
    const path = blob(ctx, rand, rand() * size, rand() * size, 4 + rand() * rand() * 22, 0.5 + rand() * 0.9);
    const tone = 172 + rand() * 34;
    wrapped(ctx, size, () => {
      path();
      ctx.fillStyle = `rgba(${tone},${tone - 5},${tone - 12},0.85)`;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.translate(0, 2.5);
      path();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(60,56,48,0.4)';
      ctx.stroke();
      ctx.restore();
      path();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.stroke();
    });
  }
  for (let i = 0; i < peel * 10; i++) {
    const pts = crack(rand, rand() * size, rand() * size, 40 + rand() * 130, 7);
    wrapped(ctx, size, () => {
      ctx.beginPath();
      pts.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      ctx.lineWidth = 0.8 + rand() * 0.6;
      ctx.strokeStyle = 'rgba(70,66,58,0.32)';
      ctx.stroke();
    });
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

/**
 * Asphalt, 24 m per repeat: the grain of the aggregate, soft lighter and darker areas
 * where it has worn or been stained, and hairline cracks. Nothing with a hard outline,
 * so the repeat does not show; the repair patches are separate pieces laid along the roads.
 */
function asphaltTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rand = rng(4242);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 205 + (rand() - 0.5) * 44;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 30 + rand() * 130;
    const light = rand() < 0.45;
    const alpha = 0.05 + rand() * 0.1;
    wrapped(ctx, size, () => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? `rgba(255,255,255,${alpha})` : `rgba(20,20,22,${alpha * 1.3})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 26; i++) {
    const pts = crack(rand, rand() * size, rand() * size, 60 + rand() * 220, 9);
    const width = 0.7 + rand() * 0.8;
    wrapped(ctx, size, () => {
      ctx.beginPath();
      pts.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      ctx.lineWidth = width;
      ctx.strokeStyle = 'rgba(25,25,28,0.36)';
      ctx.stroke();
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / 24, 1 / 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** The blocks of each paving pattern, in cells of one repeat: [x, y, w, h] and the size of the repeat in metres. */
const PAVING = {
  // Staggered rows of 40 x 20 cm blocks.
  bond() {
    const blocks = [];
    for (let r = 0; r < 6; r++) for (let k = -1; k < 3; k++) blocks.push([k * 2 + (r % 2), r, 2, 1]);
    return { cells: 6, metres: 1.2, blocks };
  },
  // Interlocking 20 x 10 cm blocks laid at right angles to each other.
  herringbone() {
    const blocks = [];
    for (let oy = 0; oy < 8; oy += 4) {
      for (let ox = 0; ox < 8; ox += 4) {
        for (let r = 0; r < 4; r++) {
          for (const wrap of [0, -4]) {
            blocks.push([ox + r + wrap, oy + r, 2, 1]);
            blocks.push([ox + ((r + 3) % 4), oy + r + wrap, 1, 2]);
          }
        }
      }
    }
    return { cells: 8, metres: 0.8, blocks };
  },
  // 20 cm squares on a grid.
  squares() {
    const blocks = [];
    for (let r = 0; r < 6; r++) for (let k = 0; k < 6; k++) blocks.push([k, r, 1, 1]);
    return { cells: 6, metres: 1.2, blocks };
  },
  // 40 cm slabs with fine joints, as on a forecourt.
  slabs() {
    const blocks = [];
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) blocks.push([k, r, 1, 1]);
    return { cells: 4, metres: 1.6, blocks, joint: 0.7, spread: 9 };
  },
};

/** Concrete pavers in one of the patterns above: pale blocks, each a little different, with darker joints. */
function paverTexture(pattern) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rand = rng(77 + pattern.length * 13);
  const { cells, metres, blocks, joint = 1, spread = 16 } = PAVING[pattern]();
  const u = size / cells;
  ctx.fillStyle = 'rgb(196,196,196)';
  ctx.fillRect(0, 0, size, size);
  const tones = new Map();
  for (const [x, y, w, h] of blocks) {
    // A block cut by the edge of the repeat has the same tone on both sides.
    const key = `${((x % cells) + cells) % cells},${((y % cells) + cells) % cells}`;
    if (!tones.has(key)) tones.set(key, 226 + rand() * spread - (rand() < 0.08 ? 14 : 0));
    const v = tones.get(key);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x * u + joint, y * u + joint, w * u - joint * 2, h * u - joint * 2);
  }
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = img.data[i] + (rand() - 0.5) * 8;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / metres, 1 / metres);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Slats of a shutter, lit from above: one slat per repeat. */
function slatTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 32);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.7, '#dcdcdc');
  g.addColorStop(0.86, '#8c8c8c');
  g.addColorStop(1, '#b4b4b4');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 20);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** One upright bar of a grille with rails at the top, middle and bottom; the rest is see-through. */
function barTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 3, 256);
  ctx.fillRect(29, 0, 3, 256);
  for (const y of [0, 125, 250]) ctx.fillRect(0, y, 32, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createMaterials() {
  const textures = new Map();
  const walls = new Map();
  const solids = new Map();
  const pavings = new Map();
  const slatted = new Map();
  const grilles = new Map();
  let slatMap = null;
  let barMap = null;

  const std = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...extra });

  const m = {
    /** Textured wall material, cached by colour and stain level. */
    wall(color, stain = 0.3, peel = 0) {
      const level = Math.round(stain * 4) / 4;
      const worn = Math.round(peel * 2) / 2;
      const kind = `${level}|${worn}`;
      const key = `${color}|${kind}`;
      if (!walls.has(key)) {
        if (!textures.has(kind)) textures.set(kind, stuccoTexture(level, worn));
        const name = `wall_${color.slice(1)}_stain${level * 100}${worn ? `_peel${worn * 100}` : ''}`;
        walls.set(key, std(color, { map: textures.get(kind), name }));
      }
      return walls.get(key);
    },
    /** Shutter slats in a colour. */
    slats(color) {
      if (!slatted.has(color)) {
        slatMap ||= slatTexture();
        slatted.set(color, std(color, { map: slatMap, name: `slats_${color.slice(1)}` }));
      }
      return slatted.get(color);
    },
    /** Iron bars in a colour, see-through between them. */
    grille(color) {
      if (!grilles.has(color)) {
        barMap ||= barTexture();
        const mat = std(color, {
          map: barMap, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3, name: `grille_${color.slice(1)}`,
        });
        mat.userData.noCast = true;
        grilles.set(color, mat);
      }
      return grilles.get(color);
    },
    /** Pavement in one of the paving patterns (bond, herringbone, squares, slabs). */
    paversOf(pattern) {
      const key = PAVING[pattern] ? pattern : 'bond';
      if (!pavings.has(key)) {
        const color = { bond: '#c6c1b4', herringbone: '#bcb7ab', squares: '#c2beb4', slabs: '#d0ccc1' }[key];
        pavings.set(key, std(color, { map: paverTexture(key), name: `pavers_${key}` }));
      }
      return pavings.get(key);
    },
    /** Window glass. Some panes belong to rooms that are lit at night; by day they all look alike. */
    pane(seed) {
      const r = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
      return r < 0.34 ? m.glassLit[Math.floor(r * 100) % m.glassLit.length] : m.glass;
    },
    /** Shop glazing, lit after dark in most shops. */
    shopGlass(seed) {
      const r = Math.abs(Math.sin(seed * 78.233) * 12543.137) % 1;
      return r < 0.72 ? m.storefrontLit[Math.floor(r * 100) % m.storefrontLit.length] : m.storefront;
    },
    /** Plain coloured material, cached by colour. */
    solid(color) {
      if (!solids.has(color)) solids.set(color, std(color, { name: `paint_${color.slice(1)}` }));
      return solids.get(color);
    },
    glass: std('#3d4b57', { roughness: 0.12, metalness: 0.75 }),
    glassBlue: std('#34506e', { roughness: 0.1, metalness: 0.8 }),
    storefront: std('#262d33', { roughness: 0.1, metalness: 0.7 }),
    // The same glass with a light behind it. `glow` is the colour and strength it has at night.
    glassLit: [['#ffc47a', 0.55], ['#ffd9a8', 0.42], ['#ffe9cc', 0.3], ['#a9c4ff', 0.22]].map(([color, power]) => {
      const mat = std('#3d4b57', { roughness: 0.12, metalness: 0.75, emissive: color, emissiveIntensity: 0 });
      mat.userData.glow = power;
      return mat;
    }),
    storefrontLit: [['#ffe6c0', 0.5], ['#ffd6a0', 0.42], ['#e6efff', 0.45]].map(([color, power]) => {
      const mat = std('#262d33', { roughness: 0.1, metalness: 0.7, emissive: color, emissiveIntensity: 0 });
      mat.userData.glow = power;
      return mat;
    }),
    lamp: std('#e8e6dc', { roughness: 0.4, emissive: '#ffd9a6', emissiveIntensity: 0 }),
    screen: std('#14161c', { roughness: 0.35, metalness: 0.2, emissive: '#8fa6d8', emissiveIntensity: 0 }),
    frame: std('#e6e4dc'),
    rail: std('#3a3d40', { roughness: 0.6, metalness: 0.4 }),
    dark: std('#35332f'),
    ac: std('#d5d6d3', { roughness: 0.7 }),
    acFan: std('#6e7376', { roughness: 0.8 }),
    duct: std('#e4e3de', { roughness: 0.8 }),
    roof: std('#b9b6ad'),
    tank: std('#f2f2ee', { roughness: 0.5 }),
    metal: std('#8b9096', { roughness: 0.5, metalness: 0.6 }),
    column: std('#bdb8a9'),
    asphalt: std('#4b4d50', { map: noiseTexture(205, 40, 40), side: THREE.DoubleSide }),
    paving: std('#c2bcae', { map: noiseTexture(225, 26, 90), side: THREE.DoubleSide }),
    // For surfaces whose texture coordinates are in metres (the raised pavements and the road under them).
    asphaltFlat: std('#4b4d50', { map: asphaltTexture() }),
    // Repairs in the road: fresh asphalt is darker, old patches have faded.
    asphaltFresh: std('#393b3e', { map: noiseTexture(205, 40, 2), side: THREE.DoubleSide }),
    asphaltFaded: std('#5c5d5e', { map: noiseTexture(205, 40, 2), side: THREE.DoubleSide }),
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
    signalRed: std('#b3261e', { emissive: '#ff3a2e', emissiveIntensity: 0 }),
    signalAmber: std('#c98a1b'),
    signalGreen: std('#2e8b4a'),
    signalBody: std('#1d1f21', { roughness: 0.6 }),
    pole: std('#6e6b66', { roughness: 0.7 }),
  };
  for (const key of ['asphalt', 'paving', 'path', 'cycle', 'marking', 'markingYellow', 'grass', 'asphaltFlat', 'asphaltFresh', 'asphaltFaded', 'soil']) m[key].userData.noCast = true;
  m.shutter = m.slats('#dcd9cf');
  m.lamp.userData.glow = 3;
  m.screen.userData.glow = 0.14;
  m.signalRed.userData.glow = 1.6;
  // Names carry over to exported files, where materials are otherwise anonymous.
  for (const [key, value] of Object.entries(m)) {
    if (Array.isArray(value)) value.forEach((mat, i) => (mat.name = `${key}_${i + 1}`));
    else if (value.isMaterial) value.name = key;
  }
  return m;
}
