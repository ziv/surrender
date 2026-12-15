import * as THREE from 'three';
import { bladeSign } from './fittings.js';
import { fbox, fgeom, rng, darken, pick, inHeadings } from './util.js';

// Ground floors with shops. A shop facade is cut into units, one per shop, each with its
// own fascia, glazing, door and awning. A hand spec can list the units of a facade
// (`shopfronts` in specs.json); everything it leaves out is filled in by chance, the same
// way on every load.

const FASCIAS = ['#3a3f45', '#7b2d2a', '#2f4a5a', '#ece8de', '#4a5a3a', '#c9a13b', '#22262b', '#1f3d6b', '#e9e4d6', '#5a2f52'];
const AWNINGS = ['#7b2d2a', '#2f4a5a', '#3f4a3a', '#b9b2a2', '#c9a13b', '#1d1e20'];
const FRAMES = ['#2b2d30', '#2b2d30', '#8d9195', '#e6e4dc', '#4a3a2e'];
const DARK = '#15161a';
const CANOPY = '#3b3f46';

function awningOf(v, rand) {
  if (v === false || v === null) return null;
  if (v === true) return { type: 'slope', color: pick(AWNINGS, rand) };
  if (typeof v === 'string') return { type: 'slope', color: v };
  if (v && typeof v === 'object') return { type: 'slope', ...v };
  const r = rand();
  if (r < 0.3) return { type: 'slope', color: pick(AWNINGS, rand), stripe: rand() < 0.25 ? '#ece8de' : undefined };
  if (r < 0.42) return { type: 'flat', color: CANOPY };
  return null;
}

/**
 * The shops along facade `k` of a building, left to right as seen from the street.
 * `s` is the building's resolved spec. Names assigned to the building (`b.shopNames`)
 * give their sign colour to the unit they stand at.
 */
export function shopUnits(b, s, k, f) {
  const h = Math.min(s.floorH, 3.8);
  const rand = rng((b.id * 131 + k * 17 + 7) >>> 0);
  const rule = (s.shopfronts || []).find((r) => inHeadings(f, r.headings) && f.L >= (r.minL ?? 0) && f.L <= (r.maxL ?? Infinity)) || {};

  let list;
  if (rule.units) {
    list = rule.units.map((u) => ({ ...u }));
  } else {
    const n = Math.max(1, Math.round(f.L / (rule.bay || 3.6 + rand() * 1.8)));
    list = Array.from({ length: n }, () => ({}));
    // On a long front the door to the flats upstairs sits between two shops.
    if (rule.lobby !== false && s.lobby !== false && f.L >= 13 && n >= 3 && rand() < 0.5) {
      list[1 + Math.floor(rand() * (n - 2))] = { kind: 'entrance', w: 2.2 };
    }
  }
  const fixed = list.reduce((t, u) => t + (u.w || 0), 0);
  const shares = list.reduce((t, u) => t + (u.w ? 0 : u.share || 1), 0);
  const squeeze = fixed > f.L || !shares ? f.L / fixed : 1;
  const flex = shares ? Math.max(0, f.L - fixed * squeeze) / shares : 0;

  const { units: _u, headings: _h, minL: _a, maxL: _b, ...defaults } = rule;
  const units = [];
  let u = 0;
  for (const raw of list) {
    const w = raw.w ? raw.w * squeeze : flex * (raw.share || 1);
    const unit = { u0: u, u1: u + w, h };
    u += w;
    if (w < 0.6) continue;
    const d = { ...defaults, ...raw };
    const named = (b.shopNames || []).find((n) => n.k === k && n.u >= unit.u0 && n.u < unit.u1);
    unit.kind = d.kind || (rand() < 0.15 ? 'open' : 'shop');
    unit.glassTop = Math.min(h - 0.3, d.glassTop ?? h - 0.8);
    unit.fascia = d.fascia || (named && named.sign.bg) || s.sign || pick(FASCIAS, rand);
    unit.frame = d.frame || pick(FRAMES, rand);
    unit.awning = awningOf(d.awning !== undefined ? d.awning : s.awning, rand);
    unit.door = d.door || pick(['left', 'right', 'centre'], rand);
    unit.riser = d.riser ?? 0.35;
    unit.counter = d.counter;
    // Some shops also have a sign sticking out over the pavement; hand-written rows say so themselves.
    unit.blade = d.blade ?? (!rule.units && unit.kind !== 'entrance' && rng((b.id * 977 + k * 31 + units.length * 7 + 3) >>> 0)() < 0.22);
    units.push(unit);
  }
  return units;
}

/** Where the name goes on a unit's fascia: a band of at most 0.7 m, centred on a tall fascia. */
export function unitSignBand(unit) {
  const tall = unit.h - 0.15 - unit.glassTop;
  if (tall <= 0.85) return { y0: unit.glassTop + 0.03, h: tall - 0.06 };
  return { y0: unit.glassTop + (tall - 0.7) / 2, h: 0.7 };
}

/** Fabric awning sloping out from the wall, with a valance along its front edge. */
function awning(B, M, f, u0, u1, top, a) {
  const depth = a.depth ?? 1.3;
  if (a.type === 'flat') {
    fbox(B, M.solid(a.color), f, u0, u1, top - 0.14, top, 0, depth);
    return;
  }
  const drop = a.drop ?? 0.45;
  const valance = a.valance ?? 0.2;
  const len = Math.hypot(depth, drop);
  const n = a.stripe ? Math.max(2, Math.round((u1 - u0) / 0.3)) : 1;
  for (let i = 0; i < n; i++) {
    const x0 = u0 + (i * (u1 - u0)) / n;
    const x1 = u0 + ((i + 1) * (u1 - u0)) / n;
    const mat = M.solid(i % 2 ? a.stripe : a.color);
    const g = new THREE.BoxGeometry(x1 - x0, 0.035, len);
    g.rotateX(Math.atan2(drop, depth));
    g.translate((x0 + x1) / 2, top - drop / 2, 0.04 + depth / 2);
    fgeom(B, mat, f, g);
    fbox(B, mat, f, x0, x1, top - drop - valance, top - drop + 0.01, depth + 0.02, depth + 0.05);
  }
  // The arms that hold it out.
  for (const x of [u0 + 0.04, u1 - 0.07]) fbox(B, M.rail, f, x, x + 0.03, top - drop - 0.05, top - drop - 0.02, 0.04, depth + 0.02);
}

function glazedFront(B, M, f, s, unit, a, b) {
  const top = unit.glassTop;
  const r = unit.riser;
  const fm = M.solid(unit.frame);
  fbox(B, M.shopGlass(f.a[0] * 1.7 + f.a[1] * 3.9 + unit.u0 * 2.3), f, a, b, r, top, 0, 0.05);
  fbox(B, M.solid(darken(s.wall, 0.7)), f, a, b, 0, r, 0, 0.09);
  fbox(B, fm, f, a, b, top - 0.07, top, 0.05, 0.1);
  fbox(B, fm, f, a, b, r, r + 0.06, 0.05, 0.1);
  fbox(B, fm, f, a, a + 0.06, r, top, 0.05, 0.1);
  fbox(B, fm, f, b - 0.06, b, r, top, 0.05, 0.1);

  const w = b - a;
  const dw = Math.min(w - 0.3, w > 6.5 ? 1.7 : 1.0);
  const door = unit.door !== 'none' && dw > 0.7;
  const d0 = unit.door === 'left' ? a + 0.12 : unit.door === 'right' ? b - 0.12 - dw : (a + b - dw) / 2;
  if (door) {
    const dh = Math.min(2.2, top - 0.15);
    fbox(B, M.glass, f, d0, d0 + dw, 0.05, dh, 0.09, 0.11);
    fbox(B, M.stone, f, d0 - 0.05, d0 + dw + 0.05, 0, 0.05, 0, 0.3);
    fbox(B, fm, f, d0 - 0.06, d0, 0, dh + 0.06, 0.05, 0.13);
    fbox(B, fm, f, d0 + dw, d0 + dw + 0.06, 0, dh + 0.06, 0.05, 0.13);
    fbox(B, fm, f, d0 - 0.06, d0 + dw + 0.06, dh, dh + 0.06, 0.05, 0.13);
    const pulls = dw > 1.4 ? [d0 + dw / 2 - 0.12, d0 + dw / 2 + 0.09] : [d0 + dw - 0.16];
    if (dw > 1.4) fbox(B, fm, f, d0 + dw / 2 - 0.025, d0 + dw / 2 + 0.025, 0.05, dh, 0.09, 0.13);
    for (const x of pulls) fbox(B, M.metal, f, x, x + 0.03, 0.9, 1.35, 0.11, 0.16);
  }
  // Mullions divide the display windows on either side of the door.
  const spans = door ? [[a + 0.06, d0 - 0.06], [d0 + dw + 0.06, b - 0.06]] : [[a + 0.06, b - 0.06]];
  for (const [x0, x1] of spans) {
    const n = Math.round((x1 - x0) / 1.6);
    for (let i = 1; i < n; i++) {
      const x = x0 + (i * (x1 - x0)) / n;
      fbox(B, fm, f, x - 0.025, x + 0.025, r, top, 0.05, 0.1);
    }
  }
}

/** A front with no glass: a counter, a dark interior and the box of a roller shutter. */
function openFront(B, M, f, unit, a, b) {
  const top = unit.glassTop;
  fbox(B, M.solid(DARK), f, a, b, 0.02, top, 0, 0.04);
  fbox(B, M.metal, f, a, b, top - 0.26, top, 0, 0.15);
  fbox(B, M.metal, f, a, a + 0.05, 0, top - 0.26, 0.04, 0.1);
  fbox(B, M.metal, f, b - 0.05, b, 0, top - 0.26, 0.04, 0.1);
  const cw = Math.max(1, (b - a) * 0.55);
  const c0 = unit.door === 'left' ? b - cw : a;
  fbox(B, M.solid(unit.counter || darken(unit.fascia, 0.8)), f, c0, c0 + cw, 0, 0.95, 0.04, 0.32);
  fbox(B, M.metal, f, c0 - 0.03, c0 + cw + 0.03, 0.95, 1.0, 0.04, 0.38);
}

/** Door to the flats above, in a row of shops. */
function lobbyDoor(B, M, f, s, u) {
  const dark = M.solid('#2b2d30');
  fbox(B, dark, f, u - 0.72, u + 0.72, 0.05, 2.4, 0, 0.05);
  fbox(B, M.glass, f, u - 0.64, u + 0.64, 0.1, 2.32, 0, 0.07);
  fbox(B, dark, f, u - 0.03, u + 0.03, 0.1, 2.0, 0, 0.09);
  fbox(B, dark, f, u - 0.64, u + 0.64, 2.0, 2.05, 0, 0.09);
  fbox(B, M.solid(s.trim || darken(s.wall, 0.86)), f, u - 0.95, u + 0.95, 2.5, 2.6, 0, 0.7);
  fbox(B, M.stone, f, u - 0.8, u + 0.8, 0, 0.05, 0, 0.3);
  doorFittings(B, M, f, u + 0.82, u - 1.0);
}

/** The blue house-number plate and the intercom panel beside a front door. */
export function doorFittings(B, M, f, plateU, panelU) {
  fbox(B, M.signBlue, f, plateU, plateU + 0.22, 1.85, 2.03, 0, 0.03);
  fbox(B, M.metal, f, panelU, panelU + 0.16, 1.25, 1.55, 0, 0.04);
}

export function drawShopfront(B, M, f, s, wallMat, units) {
  for (const unit of units) {
    const { u0, u1, glassTop: top, h } = unit;
    if (unit.kind === 'wall') continue;
    if (unit.kind === 'entrance') {
      lobbyDoor(B, M, f, s, (u0 + u1) / 2);
      continue;
    }
    const a = u0 + 0.2;
    const b = u1 - 0.2;
    fbox(B, wallMat, f, u0, a, 0, top, 0, 0.12);
    fbox(B, wallMat, f, b, u1, 0, top, 0, 0.12);
    fbox(B, M.solid(unit.fascia), f, u0 + 0.03, u1 - 0.03, top, h - 0.15, 0, 0.16);
    if (unit.kind === 'open') openFront(B, M, f, unit, a, b);
    else glazedFront(B, M, f, s, unit, a, b);
    if (unit.awning) awning(B, M, f, a - 0.15, b + 0.15, top + 0.02, unit.awning);
    if (unit.blade) {
      const c = new THREE.Color(unit.fascia);
      const light = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 0.25;
      bladeSign(B, M, f, u0 + 0.12, Math.max(top + 0.1, h - 0.65), unit.fascia, light ? '#2b2d30' : '#f2f0e8');
    }
  }
}

function mallBay(B, M, f, a, c, y1, rand) {
  const w = c - a;
  const sill = 0.42;
  const transom = Math.min(2.6, y1 - 0.9);
  fbox(B, M.stone, f, a, c, 0, sill, 0, 0.1);
  fbox(B, M.shopGlass(f.a[0] * 2.9 + f.a[1] * 1.3 + a * 3.7), f, a, c, sill, y1, 0, 0.06);
  fbox(B, M.rail, f, a, c, transom, transom + 0.07, 0.06, 0.11);
  const n = Math.max(1, Math.round(w / 1.7));
  for (let i = 0; i <= n; i++) {
    const x = a + (i * w) / n;
    fbox(B, M.rail, f, Math.max(a, x - 0.035), Math.min(c, x + 0.035), sill, y1, 0.06, 0.11);
  }
  // A glass door in one of the panes, down to the floor.
  const di = Math.floor(rand() * n);
  fbox(B, M.glass, f, a + (di * w) / n + 0.05, a + ((di + 1) * w) / n - 0.05, 0.04, transom, 0.1, 0.12);
  // Most shops hang a sign panel inside the top of the glazing.
  if (rand() < 0.6) fbox(B, M.solid(pick(FASCIAS, rand)), f, a + 0.15, c - 0.15, transom + 0.25, Math.min(y1 - 0.2, transom + 1.15), 0.06, 0.15);
  if (rand() < 0.12) awning(B, M, f, a, c, transom + 0.1, { type: 'slope', color: pick(AWNINGS, rand), depth: 1.5 });
}

/** A way into the mall: a dark opening, a row of glass doors and a canopy over them. */
function mallEntrance(B, M, f, a, c, y1) {
  const w = c - a;
  fbox(B, M.solid(DARK), f, a, c, 0, y1, 0, 0.05);
  const n = Math.max(1, Math.floor(w / 1.25));
  const dw = Math.min(1.1, w / n - 0.12);
  for (let i = 0; i < n; i++) {
    const x = a + ((i + 0.5) * w) / n;
    fbox(B, M.glass, f, x - dw / 2, x + dw / 2, 0.04, 2.4, 0.05, 0.08);
    fbox(B, M.metal, f, x - dw / 2 - 0.04, x - dw / 2, 0, 2.44, 0.05, 0.1);
    fbox(B, M.metal, f, x + dw / 2, x + dw / 2 + 0.04, 0, 2.44, 0.05, 0.1);
    fbox(B, M.metal, f, x + dw / 2 - 0.12, x + dw / 2 - 0.09, 0.9, 1.35, 0.08, 0.13);
  }
  fbox(B, M.metal, f, a, c, 2.4, 2.48, 0.05, 0.1);
  fbox(B, M.solid(CANOPY), f, a - 0.3, c + 0.3, 3.0, 3.22, 0, 1.6);
}

/**
 * Ground floor of a mall block: shop bays between piers, and an entrance wherever one
 * of the mapped gates (`gates`, local metres) stands in front of a bay.
 */
export function mallShops(B, M, f, b, band, wallMat, index, gates) {
  const y1 = band.y1;
  if (f.L < 2.2) {
    fbox(B, M.storefront, f, 0, f.L, band.y0, y1, 0, 0.06);
    return;
  }
  const rand = rng((b.id * 53 + index * 29 + 3) >>> 0);
  const n = Math.max(1, Math.round(f.L / (band.bay || 6)));
  for (let k = 0; k < n; k++) {
    const u0 = (k * f.L) / n;
    const u1 = ((k + 1) * f.L) / n;
    const a = u0 + 0.3;
    const c = u1 - 0.3;
    fbox(B, wallMat, f, u0, a, 0, y1, 0, 0.28);
    fbox(B, wallMat, f, c, u1, 0, y1, 0, 0.28);
    const um = (u0 + u1) / 2;
    const mid = [f.a[0] + f.t[0] * um, f.a[1] + f.t[1] * um];
    if (gates.some((g) => Math.hypot(g.x - mid[0], g.y - mid[1]) < (band.reach || 4.5))) mallEntrance(B, M, f, a, c, y1);
    else mallBay(B, M, f, a, c, y1, rand);
  }
}
