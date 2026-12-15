import * as THREE from 'three';
import { frameOf, fgeom } from './util.js';
import { shopSignBand, shopfrontOf } from './building.js';
import { unitSignBand } from './shopfront.js';
import { PLATES, plateFace, nameSign } from './signs.js';
import { PAVE } from './ground.js';

// Street furniture, sign posts and shop signs (see tools/furniture.py for where they come from).
// Only things fixed to the street: no vehicles, no parked bicycles, nothing that moves.

const rad = (deg) => (deg * Math.PI) / 180;

/** A box in an object's own frame: x along it, y up, z across. */
function box(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function cylinder(r, h, x, y, z, sides = 10) {
  const g = new THREE.CylinderGeometry(r, r, h, sides);
  g.translate(x, y, z);
  return g;
}

/** Puts a piece on the map at (x, y) with its own x axis along compass bearing `a`. */
function along(B, material, g, x, y, a) {
  g.rotateY(Math.PI / 2 - rad(a));
  g.translate(x, 0, -y);
  B.add(material, g);
}

/** Puts a piece on the map at (x, y) with its own z axis facing compass heading `h`. */
function facing(B, material, g, x, y, h) {
  g.rotateY(Math.PI - rad(h));
  g.translate(x, 0, -y);
  B.add(material, g);
}

const MAKERS = {
  hydrant(B, M, f) {
    const red = M.solid('#c0281f');
    along(B, red, cylinder(0.09, 0.62, 0, 0.31, 0), f.x, f.y, 0);
    along(B, red, cylinder(0.12, 0.09, 0, 0.66, 0), f.x, f.y, 0);
    along(B, red, box(0.34, 0.1, 0.1, 0, 0.47, 0), f.x, f.y, 0);
    along(B, M.metal, cylinder(0.05, 0.05, 0, 0.73, 0), f.x, f.y, 0);
  },
  bin(B, M, f) {
    const body = M.solid('#4f5b52');
    along(B, M.pole, cylinder(0.05, 0.2, 0, 0.1, 0), f.x, f.y, 0);
    along(B, body, cylinder(0.24, 0.72, 0, 0.56, 0, 14), f.x, f.y, 0);
    along(B, M.pole, cylinder(0.27, 0.05, 0, 1.06, 0, 14), f.x, f.y, 0);
    for (const s of [-1, 1]) along(B, M.pole, box(0.03, 0.14, 0.03, 0.22 * s, 0.98, 0), f.x, f.y, 0);
  },
  bench(B, M, f) {
    // Long axis along `a`; the backrest is on the side away from `face`.
    const side = f.face === undefined ? 1 : Math.sign(Math.cos(rad(f.face - f.a - 90))) || 1;
    for (const z of [-0.15, 0, 0.15]) along(B, M.trunk, box(1.7, 0.045, 0.12, 0, 0.45, z), f.x, f.y, f.a);
    for (const y of [0.66, 0.82]) along(B, M.trunk, box(1.7, 0.12, 0.04, 0, y, -0.24 * side), f.x, f.y, f.a);
    for (const x of [-0.7, 0.7]) {
      along(B, M.pole, box(0.06, 0.43, 0.44, x, 0.215, 0), f.x, f.y, f.a);
      along(B, M.pole, box(0.06, 0.5, 0.05, x, 0.66, -0.24 * side), f.x, f.y, f.a);
    }
  },
  bikeRack(B, M, f) {
    // A row of hoops, each standing across the row.
    const n = f.n || 4;
    for (let k = 0; k < n; k++) {
      const x = (k - (n - 1) / 2) * 0.85;
      for (const z of [-0.36, 0.36]) along(B, M.metal, cylinder(0.025, 0.78, x, 0.39, z, 8), f.x, f.y, f.a);
      along(B, M.metal, box(0.05, 0.05, 0.77, x, 0.78, 0), f.x, f.y, f.a);
    }
  },
  recycling(B, M, f) {
    // Compacting bin for packaging: orange, with a solar panel for a lid.
    along(B, M.solid('#d9731c'), box(0.8, 1.22, 0.75, 0, 0.66, 0), f.x, f.y, f.a);
    along(B, M.solid('#2b2d30'), box(0.84, 0.07, 0.79, 0, 1.3, 0), f.x, f.y, f.a);
    along(B, M.solid('#2b2d30'), box(0.5, 0.2, 0.03, 0, 0.98, 0.385), f.x, f.y, f.a);
    along(B, M.pole, box(0.8, 0.05, 0.75, 0, 0.025, 0), f.x, f.y, f.a);
  },
  noticeBoard(B, M, f) {
    const frame = M.solid('#3f5a4a');
    along(B, frame, box(2.5, 1.6, 0.1, 0, 1.6, 0), f.x, f.y, f.a);
    for (const z of [-0.055, 0.055]) along(B, M.solid('#d8d3c4'), box(2.3, 1.4, 0.01, 0, 1.6, z), f.x, f.y, f.a);
    for (const x of [-1.1, 1.1]) along(B, frame, box(0.09, 0.8, 0.09, x, 0.4, 0), f.x, f.y, f.a);
  },
  adPanel(B, M, f) {
    // Poster stand: the frame and its blank faces. What is pasted on it changes weekly.
    along(B, M.pole, cylinder(0.07, 0.95, 0, 0.475, 0), f.x, f.y, f.a);
    along(B, M.solid('#2b2d30'), box(0.16, 1.85, 1.25, 0, 1.87, 0), f.x, f.y, f.a);
    for (const x of [-0.085, 0.085]) along(B, M.solid('#e9e7e2'), box(0.01, 1.65, 1.08, x, 1.87, 0), f.x, f.y, f.a);
  },
};

/** Parking bay for shared scooters and bicycles: a painted outline, lying on the ground. */
function bay(B, M, f) {
  const y = (f.road ? 0 : PAVE) + 0.04;
  const t = 0.1;
  for (const z of [-1, 1]) along(B, M.marking, box(f.l, 0.012, t, 0, y, (z * (f.w - t)) / 2), f.x, f.y, f.a);
  for (const x of [-1, 1]) along(B, M.marking, box(t, 0.012, f.w, (x * (f.l - t)) / 2, y, 0), f.x, f.y, f.a);
}

function signPost(B, M, s) {
  const total = s.plates.reduce((sum, p) => sum + PLATES[p.type].h + 0.06, 0);
  const top = 2.15 + total;
  facing(B, M.pole, cylinder(0.04, top + 0.05, 0, (top + 0.05) / 2, 0, 8), s.x, s.y, 0);
  let y = top;
  for (const plate of s.plates) {
    const kind = PLATES[plate.type];
    const mat = plateFace(plate);
    const cy = y - kind.h / 2;
    const cx = kind.flag ? kind.w / 2 + 0.05 : 0; // name plates hang beside the post, like a flag
    if (kind.round) {
      const back = new THREE.CylinderGeometry(kind.w / 2, kind.w / 2, 0.02, 24);
      back.rotateX(Math.PI / 2);
      back.translate(0, cy, 0.05);
      facing(B, M.metal, back, s.x, s.y, plate.heading);
      const front = new THREE.CircleGeometry(kind.w / 2 - 0.005, 24);
      front.translate(0, cy, 0.062);
      facing(B, mat, front, s.x, s.y, plate.heading);
    } else {
      const z = kind.flag ? 0 : 0.05;
      facing(B, M.metal, box(kind.w, kind.h, 0.02, cx, cy, z), s.x, s.y, plate.heading);
      const front = new THREE.PlaneGeometry(kind.w - 0.01, kind.h - 0.01);
      front.translate(cx, cy, z + 0.012);
      facing(B, mat, front, s.x, s.y, plate.heading);
      if (kind.flag) {
        // Read from both sides.
        const rear = new THREE.PlaneGeometry(kind.w - 0.01, kind.h - 0.01);
        rear.rotateY(Math.PI);
        rear.translate(cx, cy, z - 0.012);
        facing(B, mat, rear, s.x, s.y, plate.heading);
      }
    }
    y -= kind.h + 0.06;
  }
}

/** The wall a shop sign belongs on: the nearest edge of a building, within a few metres. */
function nearestWall(walls, sign) {
  let best = null;
  for (const wall of walls) {
    if (sign.building ? wall.b.id !== sign.building : wall.raised) continue;
    const f = wall.f;
    const rx = sign.x - f.a[0];
    const ry = sign.y - f.a[1];
    const u = Math.max(0, Math.min(f.L, rx * f.t[0] + ry * f.t[1]));
    const d = Math.hypot(rx - f.t[0] * u, ry - f.t[1] * u);
    if (d < (sign.building ? 30 : 7) && (!best || d < best.d)) best = { wall, u, d };
  }
  return best;
}

const PALETTE = [['#f4f3ef', '#26272a'], ['#26272a', '#ece9e1'], ['#f4f3ef', '#6e2a2a'], ['#f4f3ef', '#2f4a5a'], ['#f4f3ef', '#3f4a3a']];

/** Light or dark lettering, whichever reads on the background. */
function contrast(bg) {
  const c = new THREE.Color(bg);
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 0.25 ? '#26272a' : '#f4f3ef';
}

/** A flat sign on a facade: a thin board with its face on the front. */
function plateOn(B, M, f, face, bg, u, y0, w, h, z) {
  fgeom(B, M.solid(bg), f, box(w, h, 0.05, u, y0 + h / 2, z + 0.025));
  const front = new THREE.PlaneGeometry(w - 0.02, h - 0.02);
  front.translate(u, y0 + h / 2, z + 0.055);
  fgeom(B, face, f, front);
}

/**
 * Works out, before anything is built, which wall each shop name and each mapped gate
 * belongs to. Buildings need to know: a shop takes the colour of its sign, and a mall
 * opens where a gate is.
 */
export function assignFronts(data, specs) {
  const walls = [];
  for (const b of data.buildings) {
    const spec = specs[String(b.id)];
    if (b.part && !spec) continue;
    b.pts.forEach((p, k) => {
      const f = frameOf(p, b.pts[(k + 1) % b.pts.length]);
      if (f.L >= 1.6) walls.push({ b, spec, f, k, raised: !!(spec && spec.base) });
    });
  }
  for (const sign of data.shopSigns || []) {
    sign.hit = nearestWall(walls, sign);
    if (sign.hit && sign.y0 === undefined) (sign.hit.wall.b.shopNames ||= []).push({ k: sign.hit.wall.k, u: sign.hit.u, sign });
  }
  const mall = walls.filter((w) => w.spec && w.spec.style === 'bands' && !w.raised);
  for (const gate of data.entrances || []) {
    gate.hit = nearestWall(mall, gate);
    if (gate.hit) (gate.hit.wall.b.gates ||= []).push(gate);
  }
}

export function buildFurniture(B, M, data, specs) {
  (data.furniture || []).forEach((f, i) => {
    const name = `${f.kind}_${String(i + 1).padStart(3, '0')}`;
    if (f.kind === 'bay') {
      B.group(`street_furniture/parking_bays/${name}`, { source: f.src });
      B.drape();
      bay(B, M, f);
    } else if (MAKERS[f.kind]) {
      B.group(`street_furniture/${f.kind}/${name}`, { source: f.src });
      B.stand(f.x, f.y);
      MAKERS[f.kind](B, M, f);
    }
  });

  (data.signs || []).forEach((s, i) => {
    const info = { source: s.src, signs: s.plates.map((p) => p.en || p.text || p.type).join(', ') };
    B.group(`signs/sign_${String(i + 1).padStart(3, '0')}`, info);
    B.stand(s.x, s.y);
    signPost(B, M, s);
  });

  // Shop names. On an ordinary building the name fills the fascia of the shop it stands at;
  // elsewhere it is a plate on the building's sign band.
  const used = new Set();
  const spans = new Map();
  (data.shopSigns || []).forEach((sign, i) => {
    const hit = sign.hit;
    if (!hit) return;
    const { b, spec, f, k } = hit.wall;
    const units = sign.y0 === undefined ? shopfrontOf(b, spec, k) : null;
    let plate;
    if (units) {
      const shops = units.map((unit, n) => ({ unit, n })).filter(({ unit }) => unit.kind === 'shop' || unit.kind === 'open');
      const at = (unit) => (hit.u < unit.u0 ? unit.u0 - hit.u : hit.u > unit.u1 ? hit.u - unit.u1 : 0);
      const best = shops.filter(({ n }) => !used.has(`${b.id}/${k}/${n}`)).sort((p, q) => at(p.unit) - at(q.unit))[0];
      if (!best || at(best.unit) > 3) return; // no free shop near it
      used.add(`${b.id}/${k}/${best.n}`);
      const { unit } = best;
      const band = unitSignBand(unit);
      const bg = unit.fascia;
      plate = { u: (unit.u0 + unit.u1) / 2, w: unit.u1 - unit.u0 - 0.1, y0: band.y0, h: band.h, z: 0.165, bg, fg: sign.fg && sign.bg === bg ? sign.fg : contrast(bg) };
    } else {
      const band = shopSignBand(b, spec);
      const h = sign.h || band.y1 - band.y0;
      // Colours seen in Street View where there are any; otherwise one of a few plain pairs.
      const [fg, bg] = sign.fg ? [sign.fg, sign.bg] : PALETTE[(i * 7 + sign.text.length) % PALETTE.length];
      plate = { h, y0: sign.y0 ?? band.y0, z: band.proud, fg, bg, max: sign.w || Math.min(f.L - 0.5, 6.5), min: sign.w || 1.4 };
    }
    const { material, width } = nameSign(sign.text, plate.fg, plate.bg, plate.h, plate.w || plate.max, plate.w || plate.min);
    const u = plate.u ?? Math.max(width / 2 + 0.2, Math.min(f.L - width / 2 - 0.2, hit.u));
    if (!units) {
      const key = `${b.id}/${k}`;
      const taken = spans.get(key) || [];
      if (taken.some(([a, c]) => u - width / 2 < c + 0.2 && u + width / 2 > a - 0.2)) return; // no room beside another sign
      taken.push([u - width / 2, u + width / 2]);
      spans.set(key, taken);
    }
    B.group(`shop_signs/sign_${String(i + 1).padStart(3, '0')}`, { name: sign.text, source: sign.src });
    B.raise(b.z || 0);
    plateOn(B, M, f, material, plate.bg, u, plate.y0, width, plate.h, plate.z);
  });

  // The name of each mapped gate, over its doors.
  (data.entrances || []).forEach((gate, i) => {
    if (!gate.hit || !gate.name) return;
    const { b, f } = gate.hit.wall;
    const { material, width } = nameSign(gate.name, '#f4f3ef', '#2f3338', 0.42, 2.4, 1.3);
    B.group(`signs/gate_${String(i + 1).padStart(2, '0')}`, { name: gate.name, source: gate.src });
    B.raise(b.z || 0);
    plateOn(B, M, f, material, '#2f3338', Math.max(width / 2, Math.min(f.L - width / 2, gate.hit.u)), 3.36, width, 0.42, 0.3);
  });
}
