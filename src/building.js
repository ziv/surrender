import * as THREE from 'three';
import { frameOf, fbox, fgeom, prism, flat, offsetPolygon, centroid, rng, darken, pick, inHeadings } from './util.js';
import { shopUnits, drawShopfront, mallShops, doorFittings } from './shopfront.js';
import { condenser, condenserStack, grille, rollerShutter } from './fittings.js';
import { tree } from './props.js';

const AUTO_COLORS = ['#e4e1d8', '#dcd8cc', '#d3cdbd', '#e9e6dd', '#cfc9b8', '#d9d2c2', '#c9c4b6', '#e0d6c0'];

function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}


/** Spec for a building nobody has looked at, from whatever the data source knows about it. */
function autoSpec(b, rand) {
  const wall = pick(AUTO_COLORS, rand);
  const stain = 0.25 + rand() * 0.25;
  // About a third of the older stock has plaster coming off; drawn apart from `rand` so nothing else shifts.
  const worn = rng((b.id * 7919 + 11) >>> 0)();
  const peel = worn < 0.1 ? 1 : worn < 0.36 ? 0.5 : 0;
  if (b.height) {
    // Surveyed height and pilotis flag from the city register.
    const pilotis = !!b.pilotis;
    const parapet = 0.6;
    const groundH = pilotis ? 2.8 : 0;
    const usable = Math.max(2.6, b.height - groundH - parapet);
    // Trust the registered floor count when it gives a believable storey height.
    const counted = b.floors > 0 && usable / b.floors >= 2.6 && usable / b.floors <= 4.4;
    const floors = counted ? b.floors : Math.max(1, Math.round(usable / 3.1));
    return {
      ground: { type: pilotis ? 'pilotis' : 'solid', h: groundH, inset: 1.0 },
      floors,
      floorH: usable / floors,
      parapet,
      wall,
      stain,
      peel,
      roof: floors >= 3 ? { tanks: 2 + Math.floor(rand() * 3), tankSide: 'NESW'[Math.floor(rand() * 4)], penthouse: [3, 4, 2.2] } : {},
    };
  }
  const small = polygonArea(b.pts) < 60;
  const floors = b.levels ? Number(b.levels) : small ? 1 : 4;
  return {
    ground: { type: 'solid', h: 0 },
    floors,
    floorH: 3.1,
    parapet: small ? 0.3 : 0.6,
    wall,
    stain,
    peel,
    roof: floors >= 3 ? { tanks: 2 + Math.floor(rand() * 3), tankSide: 'NESW'[Math.floor(rand() * 4)], penthouse: [3, 4, 2.2] } : {},
  };
}

/**
 * Balcony stacks a hand spec puts on this facade. `from` and `to` are fractions of the
 * facade's length, counted from left to right as seen from the street.
 */
function placedBalconies(s, f) {
  return (s.balconies || [])
    .filter((r) => inHeadings(f, r.headings) && f.L >= (r.minL ?? 5) && f.L <= (r.maxL ?? Infinity))
    .map((r) => ({
      type: 'balcony',
      u0: f.L * (r.from ?? 0.1),
      u1: f.L * (r.to ?? 0.9),
      depth: r.depth ?? 1.0,
      styles: Array.isArray(r.style) ? r.style : Array(s.floors).fill(r.style || 'open'),
      rail: !!r.rail,
      parapet: r.parapet,
      round: r.round,
      fromFloor: r.fromFloor,
    }));
}

/** Regular windows, with a balcony stack on some of the longer facades. */
function autoFacade(f, s, rand) {
  if (f.L < 3) return [];
  const a = s.auto || {};
  const n = Math.max(1, Math.round(f.L / (a.spacing || 3.3)));
  const els = [];
  let skipFrom = -1;
  let skipTo = -1;
  if (s.balconies) {
    // A hand spec says where the balconies are; nothing is left to chance.
    const placed = placedBalconies(s, f);
    els.push(...placed);
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) * f.L) / n;
      if (placed.some((el) => u > el.u0 - 0.8 && u < el.u1 + 0.8)) continue;
      els.push({ type: 'window', u, w: a.w || 1.1, h: a.h || 1.2, sill: a.sill, ac: rand() < (a.acP ?? 0.3) });
    }
    return els;
  }
  if (!a.noBalcony && f.L > 9 && rand() < 0.55) {
    const w = Math.min(7, Math.max(3.5, f.L * 0.38));
    const u0 = (f.L - w) * (0.3 + rand() * 0.4);
    const styles = [];
    for (let i = 0; i < s.floors; i++) styles.push(pick(['open', 'open', 'glazed', 'shutter'], rand));
    els.push({ type: 'balcony', u0, u1: u0 + w, depth: 0.9 + rand() * 0.4, styles, rail: rand() < 0.35 });
    skipFrom = u0 - 0.8;
    skipTo = u0 + w + 0.8;
  }
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) * f.L) / n;
    if (u > skipFrom && u < skipTo) continue;
    els.push({ type: 'window', u, w: a.w || 1.1, h: a.h || 1.2, sill: a.sill, ac: rand() < (a.acP ?? 0.3) });
  }
  return els;
}

function mirrored(els, L) {
  return els.map((el) =>
    el.type === 'balcony'
      ? { ...el, u0: L - el.u1, u1: L - el.u0, divider: el.divider ? L - el.divider : undefined }
      : { ...el, u: L - el.u },
  );
}

function facadeElements(s, f, longest, rand) {
  const facades = s.facades || {};
  let els = longest[f.side] === f ? facades[f.side] : null;
  if (typeof els === 'string' && els.startsWith('mirror:')) {
    const src = facades[els.slice(7)];
    els = Array.isArray(src) ? mirrored(src, f.L) : null;
  }
  return els || autoFacade(f, s, rand);
}

/**
 * What hangs on a building's walls: the kind of shutters, grilles over the lower windows and
 * columns of air-conditioner units. A hand spec says it under `fittings`; a building without
 * one gets its own mix by chance, drawn apart from `rand` so that nothing else shifts.
 */
function fittingsOf(b, s, spec) {
  const r = rng((b.id * 4099 + 23) >>> 0);
  const d = [r(), r(), r(), r(), r()];
  const solid = s.ground.type === 'solid';
  const auto = spec
    ? { shutters: 'louvre', grilles: false, grilleFloors: 1, grilleColor: '#3a3d40', acStack: 0 }
    : {
        shutters: d[0] < 0.45 ? 'roller' : d[0] < 0.9 ? 'louvre' : 'none',
        // Bars guard the windows people can reach: common at street level, rarer one floor up.
        grilles: d[1] < (solid ? 0.65 : 0.2) ? (d[2] < 0.6 ? 'bars' : 'belly') : false,
        grilleFloors: d[3] < 0.25 ? 2 : 1,
        grilleColor: d[4] < 0.5 ? '#3a3d40' : '#e6e4dc',
        acStack: 0.35,
      };
  return { ...auto, ...(s.fittings || {}) };
}

/** A column of air-conditioner units in a gap between the windows of a facade, where the fittings ask for one. */
function acColumn(B, M, b, f, k, s, els, firstFloor) {
  const stack = s.fit.acStack;
  if (!stack || f.L < 5) return;
  const r = rng((b.id * 613 + k * 37 + 5) >>> 0);
  const rule = Array.isArray(stack) ? stack.find((x) => inHeadings(f, x.headings)) : r() < stack ? {} : null;
  if (!rule) return;
  // Free stretches of wall between the windows and balconies.
  const taken = els.map((el) => (el.type === 'balcony' ? [el.u0 - 0.2, el.u1 + 0.2] : [el.u - el.w / 2 - 0.25, el.u + el.w / 2 + 0.25])).sort((p, q) => p[0] - q[0]);
  const gaps = [];
  let from = 0.3;
  for (const [u0, u1] of [...taken, [f.L - 0.3, f.L]]) {
    if (u0 - from >= 1.3) gaps.push((from + u0) / 2);
    from = Math.max(from, u1);
  }
  if (!gaps.length) return;
  const want = rule.at !== undefined ? f.L * rule.at : gaps[Math.floor(r() * gaps.length)];
  const u = gaps.reduce((best, g) => (Math.abs(g - want) < Math.abs(best - want) ? g : best));
  const levels = [];
  for (let i = Math.max(firstFloor, rule.from ?? 0); i < s.floors; i++) {
    if (r() < (rule.fill ?? 0.7)) levels.push(s.ground.h + i * s.floorH + 0.45);
  }
  condenserStack(B, M, f, u - 0.1, levels);
}

function windowColumn(B, M, f, s, el, rand, firstFloor) {
  const base = s.ground.h;
  const a = s.auto || {};
  const fit = s.fit;
  const frameMat = a.frame ? M.solid(a.frame) : M.frame;
  const shutterMat = a.shutter ? M.slats(a.shutter) : M.shutter;
  const shutterP = a.shutterP ?? 0.4;
  for (let i = firstFloor; i < s.floors; i++) {
    if (el.floors && !el.floors.includes(i)) continue;
    const y0 = base + i * s.floorH + (el.sill ?? 0.95);
    const y1 = y0 + el.h;
    const u0 = el.u - el.w / 2;
    const u1 = el.u + el.w / 2;
    if (u0 < 0.1 || u1 > f.L - 0.1) continue;

    if (i === 0 && el.behindDoor) continue;
    fbox(B, frameMat, f, u0 - 0.07, u1 + 0.07, y0 - 0.07, y1 + 0.07, 0, 0.04);
    fbox(B, M.pane(f.a[0] * 3.1 + f.a[1] * 7.7 + el.u * 1.3 + i * 5.9), f, u0, u1, y0, y1, 0, 0.06);
    fbox(B, frameMat, f, u0 - 0.14, u1 + 0.14, y0 - 0.13, y0 - 0.07, 0, 0.13); // sill

    if (el.shutter === 'box') {
      // Projecting shutter box around the whole window.
      fbox(B, shutterMat, f, u0 - 0.06, u1 + 0.06, y0 - 0.06, y1 + 0.06, 0, 0.35);
    } else {
      const r = rand();
      if (fit.shutters === 'roller') {
        // A box over the window; the curtain is down, part of the way down, or rolled up.
        const drop = r < shutterP * 0.5 ? 1 : r < shutterP ? 0.55 : r < shutterP + 0.25 ? 0.2 : 0;
        rollerShutter(B, M, f, frameMat, shutterMat, u0, u1, y0, y1, drop);
      } else if (fit.shutters !== 'none') {
        if (r < shutterP * 0.7) fbox(B, shutterMat, f, u0, el.u, y0, y1, 0, 0.09);
        else if (r < shutterP) fbox(B, shutterMat, f, u0, u1, y0, y1, 0, 0.09);
      }
      const barred = el.grille ?? (fit.grilles && i < fit.grilleFloors ? fit.grilles : false);
      if (barred) grille(B, M, f, barred, fit.grilleColor, u0, u1, y0, y1);
    }
    if (el.ac && rand() < 0.8) condenser(B, M, f, el.u, y0 - 0.85, 0, i % 2 === 1);
  }
}

/**
 * Quarter of a ring standing on a facade, for rounded balcony corners: centred at (uc, zc)
 * in the facade frame, between radii r0 and r1, from height y0 to y1. `start` picks the
 * left-hand corner (as seen from the street), otherwise the right-hand one.
 */
function arc(B, material, f, uc, zc, r0, r1, y0, y1, start) {
  if (r1 <= 0.01 || y1 <= y0) return;
  const a0 = start ? Math.PI : -Math.PI / 2;
  const a1 = start ? Math.PI * 1.5 : 0;
  const shape = new THREE.Shape();
  if (r0 > 0.01) {
    shape.absarc(0, 0, r1, a0, a1, false);
    shape.absarc(0, 0, r0, a1, a0, true);
  } else {
    shape.moveTo(0, 0);
    shape.absarc(0, 0, r1, a0, a1, false);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 8 });
  g.rotateX(-Math.PI / 2); // the shape's plane becomes the floor plan, its depth the height
  g.translate(uc, y0, zc);
  fgeom(B, material, f, g);
}

/** The outline of a balcony: a rectangle u0..u1 by 0..d whose front corners may be rounded. */
function balconyPlan(el, f) {
  const u0 = Math.max(el.u0, 0.05);
  const u1 = Math.min(el.u1, f.L - 0.05);
  const d = el.depth;
  const r = el.round ? Math.min(d, (u1 - u0) / 2) : 0;
  const start = r > 0 && (el.round === 'start' || el.round === 'both');
  const end = r > 0 && (el.round === 'end' || el.round === 'both');
  return { u0, u1, d, r, start, end, s0: start ? u0 + r : u0, s1: end ? u1 - r : u1, zc: d - r };
}

/** A strip that follows the front and sides of a balcony, `inset` back from its edge and `t` thick. */
function balconyEdge(B, material, f, p, y0, y1, inset, t) {
  const { u0, u1, d, r, start, end, s0, s1, zc } = p;
  fbox(B, material, f, start ? s0 : u0 + inset, end ? s1 : u1 - inset, y0, y1, d - inset - t, d - inset);
  for (const [round, u, uc] of [[start, u0, s0], [end, u1, s1]]) {
    const left = u === u0;
    const zTop = round ? zc : d - inset - t;
    if (left) fbox(B, material, f, u + inset, u + inset + t, y0, y1, 0, zTop);
    else fbox(B, material, f, u - inset - t, u - inset, y0, y1, 0, zTop);
    if (round) arc(B, material, f, uc, zc, r - inset - t, r - inset, y0, y1, left);
  }
}

/** A slab with the balcony's outline, grown by `grow` on its open sides. */
function balconySlab(B, material, f, p, y0, y1, grow) {
  const { u0, u1, d, r, start, end, s0, s1, zc } = p;
  fbox(B, material, f, start ? s0 : u0 - grow, end ? s1 : u1 + grow, y0, y1, 0, d + grow);
  if (start) {
    fbox(B, material, f, u0 - grow, s0, y0, y1, 0, zc);
    arc(B, material, f, s0, zc, 0, r + grow, y0, y1, true);
  }
  if (end) {
    fbox(B, material, f, s1, u1 + grow, y0, y1, 0, zc);
    arc(B, material, f, s1, zc, 0, r + grow, y0, y1, false);
  }
}

function railing(B, M, f, p, y) {
  const { d, r, start, end, s0, s1, zc } = p;
  balconyEdge(B, M.rail, f, p, y + 1.0, y + 1.05, 0, 0.05);
  balconyEdge(B, M.rail, f, p, y + 0.12, y + 0.16, 0, 0.05);
  for (let u = s0 + 0.02; u <= s1; u += 0.28) {
    fbox(B, M.rail, f, u - 0.012, u + 0.012, y + 0.06, y + 1.0, d - 0.04, d - 0.015);
  }
  // Bars round the corners.
  for (const [round, uc, sign] of [[start, s0, -1], [end, s1, 1]]) {
    if (!round) continue;
    const n = Math.max(2, Math.round((r * Math.PI) / 2 / 0.28));
    for (let k = 1; k <= n; k++) {
      const a = (k / n) * (Math.PI / 2);
      const u = uc + sign * (r - 0.03) * Math.sin(a);
      const z = zc + (r - 0.03) * Math.cos(a);
      fbox(B, M.rail, f, u - 0.012, u + 0.012, y + 0.06, y + 1.0, z - 0.012, z + 0.012);
    }
  }
}

function balcony(B, M, f, s, el, rand, firstFloor) {
  const base = s.ground.h;
  const top = base + s.floors * s.floorH;
  const p = balconyPlan(el, f);
  const { u0, u1, d } = p;
  const trim = M.solid(s.trim || s.wall);
  const parapet = M.solid(el.parapet || s.trim || s.wall);
  const from = Math.max(firstFloor, el.fromFloor || 0);

  for (let i = from; i < s.floors; i++) {
    const y = base + i * s.floorH;
    const yTop = y + s.floorH - 0.14;
    const style = (el.styles && el.styles[i]) || 'open';

    // Floor slab.
    balconySlab(B, trim, f, p, y - 0.14, y + 0.06, 0.06);

    if (el.rail) railing(B, M, f, p, y);
    else balconyEdge(B, parapet, f, p, y + 0.06, y + 1.0, 0, 0.12);

    if (style === 'glazed' || style === 'shutter') {
      // Balcony closed in with glass or shutters, the usual Tel Aviv conversion.
      const panel = style === 'glazed' ? M.pane(f.a[0] * 2.3 + f.a[1] * 4.1 + u0 * 1.7 + y * 3.3) : M.shutter;
      const gy0 = el.rail ? y + 0.06 : y + 1.0;
      const back = el.rail ? 0.06 : 0; // how far the closure sits behind the balcony's edge
      const zf = d - back - 0.04;
      balconyEdge(B, panel, f, p, gy0, yTop, back + 0.04, 0.06);
      const n = Math.max(2, Math.round((p.s1 - p.s0) / 1.1));
      const step = (p.s1 - p.s0) / n;
      for (let k = 0; k <= n; k++) {
        const um = p.s0 + k * step;
        fbox(B, M.frame, f, um - 0.03, um + 0.03, gy0, yTop, zf - 0.07, zf + 0.02);
        if (k < n && style === 'glazed' && rand() < 0.3) {
          fbox(B, M.shutter, f, um + 0.05, um + step - 0.05, gy0 + 0.05, yTop - 0.05, zf - 0.06, zf + 0.01);
        }
      }
      balconyEdge(B, M.frame, f, p, yTop - 0.06, yTop, back + 0.02, 0.09);
      // Once a balcony is a room, its air conditioner hangs on the front.
      const hung = rng(Math.floor(Math.abs(f.a[0] * 131 + f.a[1] * 71 + u0 * 13 + i * 7) * 10) >>> 0);
      if (!el.rail && s.fit.shutters !== 'none' && p.s1 - p.s0 > 2 && hung() < (s.fit.acBalcony ?? 0.22)) {
        condenser(B, M, f, hung() < 0.5 ? p.s0 + 0.6 : p.s1 - 0.6, y + 0.2, d, i % 2 === 1);
      }
    } else {
      // Open balcony: door and window on the wall behind it.
      fbox(B, M.frame, f, u0 + 0.43, u1 - 0.43, y + 0.06, y + 2.32, 0, 0.03);
      fbox(B, M.pane(f.a[0] * 1.9 + f.a[1] * 6.1 + u0 * 2.9 + y * 4.7), f, u0 + 0.5, u1 - 0.5, y + 0.1, y + 2.25, 0, 0.05);
    }

    if (el.divider) {
      fbox(B, trim, f, el.divider - 0.08, el.divider + 0.08, y, y + s.floorH, 0, d + 0.03);
    }
  }
  // Slab roofing the top balcony.
  if (from < s.floors) balconySlab(B, trim, f, p, top - 0.14, top + 0.06, 0.06);
}

/** Ground-floor shops along facade `i`; see shopfront.js. */
function shopfront(B, M, b, f, i, s, wallMat, rand) {
  // Three draws the first, plainer shopfront made here: kept so that roofs and gardens,
  // which draw from the same sequence afterwards, stay as they were.
  rand();
  rand();
  rand();
  drawShopfront(B, M, f, s, wallMat, shopUnits(b, s, i, f));
}

/** Front door with a canopy and a step, at distance u along the facade. */
function entrance(B, M, f, s, u, gap = 0) {
  const trim = M.solid(s.trim || darken(s.wall, 0.86));
  fbox(B, M.frame, f, u - 0.75, u + 0.75, 0.15, 2.45, 0, 0.05);
  fbox(B, M.storefront, f, u - 0.65, u + 0.65, 0.15, 2.35, 0, 0.07);
  fbox(B, M.frame, f, u - 0.03, u + 0.03, 0.15, 2.35, 0, 0.09);
  fbox(B, trim, f, u - 1.1, u + 1.1, 2.55, 2.67, 0, 1.0);
  doorFittings(B, M, f, u + 0.9, u - 1.06);
  fbox(B, M.stone, f, u - 0.95, u + 0.95, -gap - (gap ? 0.2 : 0), 0.3, 0, 0.75);
  // Steps down to the pavement where it lies below the floor.
  const steps = Math.min(8, Math.ceil((gap - 0.05) / 0.17));
  for (let k = 1; k <= steps; k++) {
    fbox(B, M.stone, f, u - 0.95, u + 0.95, -gap - 0.2, 0.3 - k * 0.17, 0.75 + (k - 1) * 0.3, 0.75 + k * 0.3);
  }
}

/** Where the front door goes on a facade, clear of any balcony stack; null if there is no room. */
function doorPosition(f, els, rand) {
  if (f.L < 6) return null;
  let u = f.L * (0.4 + rand() * 0.2);
  const stack = els.find((el) => el.type === 'balcony' && u > el.u0 - 1.2 && u < el.u1 + 1.2);
  if (stack) {
    if (stack.u0 - 1.4 > 1.2) u = stack.u0 - 1.4;
    else if (stack.u1 + 1.4 < f.L - 1.2) u = stack.u1 + 1.4;
    else return null;
  }
  return u;
}

function roofItems(B, M, b, s, frames, longest, wallMat, rand) {
  const roof = s.roof || {};
  const top = s.ground.h + s.floors * s.floorH;
  const main = frames.reduce((best, f) => (f.L > best.L ? f : best));

  if (roof.penthouse) {
    const [w, d, h] = roof.penthouse;
    const c = centroid(b.pts);
    const rel = [c[0] - main.a[0], c[1] - main.a[1]];
    const uc = rel[0] * main.t[0] + rel[1] * main.t[1];
    const zc = rel[0] * main.n[0] + rel[1] * main.n[1];
    fbox(B, wallMat, main, uc - w / 2, uc + w / 2, top, top + h, zc - d / 2, zc + d / 2);
    fbox(B, M.roof, main, uc - w / 2 - 0.12, uc + w / 2 + 0.12, top + h, top + h + 0.1, zc - d / 2 - 0.12, zc + d / 2 + 0.12);
  }

  // Solar water heaters: a white tank on a stand with a tilted collector next to it.
  const side = longest[roof.tankSide] || main;
  const count = Math.min(roof.tanks || 0, Math.floor(side.L / 2.5));
  for (let k = 0; k < count; k++) {
    const u = (side.L * (k + 1)) / (count + 1);
    const z = -1.7;
    fbox(B, M.metal, side, u - 0.3, u + 0.3, top, top + 0.55, z - 0.3, z + 0.3);
    const tank = new THREE.CylinderGeometry(0.33, 0.33, 1.2, 12);
    tank.translate(u, top + 1.15, z);
    fgeom(B, M.tank, side, tank);
    const panel = new THREE.BoxGeometry(1.0, 0.06, 1.7);
    panel.rotateX(-0.55);
    panel.translate(u + 1.0, top + 0.75, z - 0.2);
    fgeom(B, M.glass, side, panel);
  }

  for (let k = 0; k < (roof.antenna || 0); k++) {
    const u = main.L * (0.3 + 0.2 * k);
    const z = -(2.5 + rand() * 2);
    fbox(B, M.metal, main, u - 0.03, u + 0.03, top, top + 4, z - 0.03, z + 0.03);
    fbox(B, M.metal, main, u - 0.6, u + 0.6, top + 3.6, top + 3.64, z - 0.02, z + 0.02);
    fbox(B, M.metal, main, u - 0.45, u + 0.45, top + 3.2, top + 3.24, z - 0.02, z + 0.02);
  }
}

function hedge(B, M, b, s, longest, rand, door) {
  const { sides, offset: o, h } = s.hedge;
  const wall = s.hedge.wall ?? 0.55; // height of the garden wall above the building's floor
  const lift = wall - 0.55;
  for (const side of sides) {
    const f = longest[side];
    if (!f) continue;
    // The garden wall is level with the building; its foot goes down to the lowest pavement along it.
    let foot = 0;
    for (let u = -o; u <= f.L + o; u += 2) {
      foot = Math.max(foot, gapBelow(B, b, f.a[0] + f.t[0] * u + f.n[0] * (o + 0.2), f.a[1] + f.t[1] * u + f.n[1] * (o + 0.2)));
    }
    // Where the front door is on this side, the wall opens for a gateway and a path leads in.
    const gate = door && door.f === f ? door.u : null;
    const under = -foot - (foot ? 0.2 : 0);
    for (const [u0, u1] of gate === null ? [[-o, f.L + o]] : [[-o, gate - 0.8], [gate + 0.8, f.L + o]]) {
      fbox(B, M.stone, f, u0, u1, under, wall, o - 0.2, o + 0.2);
      fbox(B, M.hedge, f, u0, u1, 0.4 + lift, h + lift, o - 1.3, o - 0.15);
    }
    if (gate !== null) {
      for (const u of [gate - 0.98, gate + 0.8]) fbox(B, M.stone, f, u, u + 0.18, under, wall + 0.5, o - 0.24, o + 0.24);
      const steps = Math.max(0, Math.min(8, Math.ceil((door.gap - 0.05) / 0.17)));
      fbox(B, M.stone, f, gate - 0.8, gate + 0.8, -door.gap - 0.2, -door.gap + 0.04, 0.75 + steps * 0.3, o + 0.2);
    }
    // Rounded clumps so the hedge line is not a straight box.
    for (let u = -o + 0.6; u < f.L + o - 0.4; u += 1.3 + rand() * 0.9) {
      const g = new THREE.IcosahedronGeometry(0.75 + rand() * 0.45, 1);
      g.scale(1, 0.8, 1);
      g.translate(u, h + lift - 0.25 + rand() * 0.35, o - 0.75);
      if (gate === null || Math.abs(u - gate) > 1.5) fgeom(B, M.hedge, f, g);
    }
    // Garden trees between the hedge and the facade.
    const trees = Math.max(1, Math.floor(f.L / 12));
    for (let k = 0; k < trees; k++) {
      const u = ((k + 0.3 + rand() * 0.4) * f.L) / trees;
      const z = o * (0.45 + rand() * 0.2);
      const x = f.a[0] + f.t[0] * u + f.n[0] * z;
      const y = f.a[1] + f.t[1] * u + f.n[1] * z;
      // Garden trees grow from the ground itself, not from the building's floor level.
      const place = B.place;
      B.stand(x, y);
      const clear = gate === null || Math.abs(u - gate) > 2;
      tree(clear ? B : { add() {} }, M, x, y, 5 + rand() * 3, 1.2 + rand() * 0.6, rand);
      B.place = place;
    }
  }
}

function bandMaterial(M, band) {
  if (band.material) return M[band.material];
  return M.solid(band.color);
}

/**
 * Large slab-like building described by horizontal bands that run around its outline:
 * shopfront glazing, sign fascias, ribbon windows. Used for the mall blocks and bridges.
 */
function buildBanded(B, M, b, s) {
  const base = s.base || 0;
  const top = s.height;
  const wallMat = s.wallMaterial ? M[s.wallMaterial] : M.wall(s.wall, s.stain ?? 0.2);
  const frames = b.pts.map((p, i) => frameOf(p, b.pts[(i + 1) % b.pts.length]));

  prism(B, wallMat, b.pts, base || -foundation(b), top);
  flat(B, M.roof, b.pts, top + 0.02);
  for (const f of frames) fbox(B, wallMat, f, 0, f.L, top, top + (s.parapet ?? 0.8), -0.25, 0);

  const bands = [...(s.bands || [])];
  if (s.repeat) {
    // The same band on every storey, e.g. the spandrels of a glass tower.
    for (let y = s.repeat.from; y + s.repeat.h < top; y += s.repeat.every) {
      bands.push({ ...s.repeat, y0: y, y1: y + s.repeat.h });
    }
  }
  const near = (f, c) => Math.hypot((f.a[0] + f.t[0] * f.L / 2) - c[0], (f.a[1] + f.t[1] * f.L / 2) - c[1]) < c[2];

  if (s.rail) {
    // Guard rail standing on the parapet, with a post every few metres.
    const y = top + (s.parapet ?? 0.8);
    for (const f of frames) {
      if (f.L < 2) continue;
      fbox(B, M.rail, f, 0, f.L, y + 0.5, y + 0.55, -0.16, -0.11);
      const n = Math.max(1, Math.round(f.L / 2.5));
      for (let k = 0; k <= n; k++) {
        const u = Math.min(f.L - 0.03, Math.max(0.03, (k * f.L) / n));
        fbox(B, M.rail, f, u - 0.03, u + 0.03, y, y + 0.5, -0.16, -0.11);
      }
    }
  }

  const rand = rng(b.id);
  for (const band of bands) {
    const proud = band.proud ?? 0.06;
    for (const f of frames) {
      if (!inHeadings(f, band.headings)) continue;
      if (band.within && !near(f, band.within)) continue;
      if (band.outside && near(f, band.outside)) continue;
      if (band.minL && f.L < band.minL) continue;
      if (band.type === 'shops') {
        mallShops(B, M, f, b, band, wallMat, frames.indexOf(f), b.gates || []);
        continue;
      }
      if (band.type === 'portholes') {
        // A row of eight-sided windows in an otherwise blank wall.
        const n = Math.floor(f.L / band.every);
        const size = band.y1 - band.y0;
        for (let k = 0; k < n; k++) {
          const u = ((k + 0.5) * f.L) / n;
          for (const [mat, radius, depth] of [[M.frame, size / 2 + 0.1, 0.05], [M.glass, size / 2, 0.09]]) {
            const g = new THREE.CylinderGeometry(radius, radius, depth, 8);
            g.rotateY(Math.PI / 8);
            g.rotateX(Math.PI / 2);
            g.translate(u, (band.y0 + band.y1) / 2, depth / 2);
            fgeom(B, mat, f, g);
          }
        }
        continue;
      }
      if (band.type === 'boards') {
        // Advertising boards hung on the wall: the panels only, with nothing on them.
        const gap = band.gap ?? 2;
        const n = Math.min(band.max ?? 99, Math.floor((f.L + gap) / (band.w + gap)));
        const u0 = (f.L - (n * band.w + (n - 1) * gap)) / 2;
        for (let k = 0; k < n; k++) {
          const u = u0 + k * (band.w + gap);
          fbox(B, M.rail, f, u - 0.12, u + band.w + 0.12, band.y0 - 0.12, band.y1 + 0.12, 0, 0.16);
          fbox(B, M.solid(band.color || '#f1efe9'), f, u, u + band.w, band.y0, band.y1, 0, 0.2);
        }
        continue;
      }
      if (band.type === 'planting') {
        // Greenery spilling over the edge of a roof garden.
        for (let u = 0.5; u < f.L - 0.3; u += 1.1 + rand() * 0.9) {
          const g = new THREE.IcosahedronGeometry(0.55 + rand() * 0.4, 1);
          g.scale(1, 0.7, 0.8);
          g.translate(u, band.y0 + rand() * 0.3, -0.1);
          fgeom(B, M.hedge, f, g);
        }
        continue;
      }
      const mat = bandMaterial(M, band);
      fbox(B, mat, f, 0, f.L, band.y0, band.y1, 0, proud);
      if (band.mullions) {
        const n = Math.max(1, Math.round(f.L / band.mullions));
        for (let k = 0; k <= n; k++) {
          const u = (k * f.L) / n;
          fbox(B, M.frame, f, Math.max(0, u - 0.04), Math.min(f.L, u + 0.04), band.y0, band.y1, 0, proud + 0.03);
        }
      }
      if (band.piers) {
        const n = Math.max(1, Math.round(f.L / band.piers));
        for (let k = 0; k <= n; k++) {
          const u = (k * f.L) / n;
          fbox(B, wallMat, f, Math.max(0, u - 0.3), Math.min(f.L, u + 0.3), band.y0 - 0.3, band.y1, 0, 0.28);
        }
      }
    }
  }
}

/** Residential tower: a shaded core wrapped in white balcony slabs, staggered floor to floor. */
function buildTower(B, M, b, s) {
  const base = s.base || 0;
  const top = s.height;
  const body = M.solid(s.body);
  const trim = M.solid(s.trim);
  const frames = b.pts.map((p, i) => frameOf(p, b.pts[(i + 1) % b.pts.length]));
  const core = offsetPolygon(b.pts, -0.8);

  const lift = s.struts ? s.struts.h : 0;
  if (lift) {
    // The shaft stands clear of its podium on V-shaped struts around a narrow core.
    prism(B, body, offsetPolygon(b.pts, -3.5), base, base + lift);
    prism(B, trim, b.pts, base + lift - 0.5, base + lift);
    for (const f of frames) {
      if (f.L < 3) continue;
      const len = Math.hypot(f.L / 2, lift);
      for (const side of [-1, 1]) {
        const g = new THREE.BoxGeometry(len, 0.55, 0.55);
        g.rotateZ(side * Math.atan2(lift, f.L / 2));
        g.translate(f.L / 2 + (side * f.L) / 4, base + lift / 2, -0.6);
        fgeom(B, trim, f, g);
      }
    }
  }
  prism(B, body, core, lift ? base + lift : base || -foundation(b), top);
  prism(B, trim, b.pts, top, top + 1.2);
  flat(B, M.roof, b.pts, top + 1.22);
  if (s.crown) {
    // Set-back top storeys, drawn as a smaller copy of the outline about its centre.
    const c = centroid(b.pts);
    const k = s.crown.scale;
    const inner = b.pts.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]);
    prism(B, trim, inner, top + 1.2, top + s.crown.h);
    flat(B, M.roof, inner, top + s.crown.h + 0.02);
  }
  let level = 0;
  for (let y = base + lift + s.floorH; y < top; y += s.floorH, level++) {
    frames.forEach((f, i) => {
      fbox(B, trim, f, 0, f.L, y - 0.14, y + 0.08, -0.8, 0.25);
      // Alternate solid balcony fronts between neighbouring bays and floors.
      if ((i + level) % 2 === 0) fbox(B, trim, f, 0, f.L, y + 0.08, y + 1.05, 0.1, 0.25);
    });
  }
}

/** How far below its floor a building's walls go on, to meet ground that falls away from it. */
function foundation(b) {
  return b.drop ? b.drop + 0.3 : 0;
}

/** Depth of the ground below a building's floor at a map point (0 where the ground is at or above it). */
function gapBelow(B, b, x, y) {
  return Math.max(0, (b.z || 0) - B.ground(x, y));
}

/** Which facades have shops: where the map data puts them, unless the spec names them by heading. */
function shopEdgesOf(b, s, frames) {
  // `shops: true` keeps them on a single-storey building, `shops: false` drops them all.
  if (s.shops === false || s.ground.type !== 'solid' || !(s.floors > 1 || s.shops === true)) return [];
  return s.shopHeadings
    ? frames.map((f, i) => (inHeadings(f, s.shopHeadings) && f.L > 2.5 ? i : -1)).filter((i) => i >= 0)
    : b.shopEdges || [];
}

/** The shop units on facade `k` of a building, or null if that facade has no shops. */
export function shopfrontOf(b, spec, k) {
  if ((b.part && !spec) || (spec && (spec.style === 'bands' || spec.style === 'tower'))) return null;
  const s = { ...autoSpec(b, rng(b.id)), ...(spec || {}) };
  const frames = b.pts.map((p, i) => frameOf(p, b.pts[(i + 1) % b.pts.length]));
  return shopEdgesOf(b, s, frames).includes(k) ? shopUnits(b, s, k, frames[k]) : null;
}

/** Where a shop's name goes on a building: the height range of its sign band and how far it stands off the wall. */
export function shopSignBand(b, spec) {
  if (spec && spec.style === 'bands') return { y0: 4.62, y1: 5.3, proud: 0.47 };
  const s = { ...autoSpec(b, rng(b.id)), ...(spec || {}) };
  const h = Math.min(s.floorH, 3.8);
  return { y0: h - 0.76, y1: h - 0.19, proud: 0.2 };
}

export function buildBuilding(B, M, b, spec) {
  if (spec && spec.style === 'bands') return buildBanded(B, M, b, spec);
  if (spec && spec.style === 'tower') return buildTower(B, M, b, { ...spec, height: spec.height || b.height });
  if (b.part) return; // a part without a spec has nothing to say how it looks

  const rand = rng(b.id);
  const s = { ...autoSpec(b, rand), ...(spec || {}) };
  s.fit = fittingsOf(b, s, spec);
  const base = s.ground.h;
  const top = base + s.floors * s.floorH;
  // Hand-described buildings peel only where their spec says so; the others by chance.
  const peel = spec ? spec.peel ?? 0 : s.peel;
  const wallMat = M.wall(s.wall, s.stain, peel);
  const frames = b.pts.map((p, i) => frameOf(p, b.pts[(i + 1) % b.pts.length]));
  const longest = {};
  for (const f of frames) {
    if (!longest[f.side] || f.L > longest[f.side].L) longest[f.side] = f;
  }

  if (s.ground.type === 'pilotis') {
    // Open ground floor: a recessed, shaded core with columns along the perimeter.
    const inset = Math.min(s.ground.inset, Math.sqrt(polygonArea(b.pts)) * 0.12);
    prism(B, M.wall(darken(s.wall, 0.62), s.stain, peel), offsetPolygon(b.pts, -inset), -foundation(b), base);
    for (const f of frames) {
      if (f.L < 1.5) continue;
      const n = Math.max(2, Math.round(f.L / 4.2) + 1);
      for (let k = 0; k < n; k++) {
        const u = 0.25 + (k * (f.L - 0.5)) / (n - 1);
        fbox(B, M.column, f, u - 0.2, u + 0.2, -foundation(b), base, -0.5, -0.1);
      }
    }
  }

  prism(B, wallMat, b.pts, base, top);
  // Where the ground falls away, the wall carries on down as a darker foundation.
  if (base === 0 && b.drop) prism(B, M.wall(darken(s.wall, 0.78), s.stain, peel), b.pts, -foundation(b), 0);
  const coping = M.solid(darken(s.wall, 0.9));
  for (const f of frames) {
    fbox(B, wallMat, f, 0, f.L, top, top + s.parapet, -0.2, 0);
    fbox(B, coping, f, -0.04, f.L + 0.04, top + s.parapet, top + s.parapet + 0.07, -0.26, 0.05);
  }
  flat(B, M.roof, b.pts, top + 0.02);

  const shops = shopEdgesOf(b, s, frames);
  let door = null;
  // The front door goes on the longest wall without shops (the street wall of most houses).
  const solid = s.ground.type === 'solid';
  // Behind a garden wall, it is on the side the garden is on.
  const garden = (s.hedge ? s.hedge.sides : []).map((side) => longest[side]).find((f) => f && f.L >= 6 && !shops.includes(frames.indexOf(f)));
  const doorFrame = solid && s.door !== false
    ? garden || frames.reduce((best, f, i) => (!shops.includes(i) && f.L > (best ? best.L : 0) ? f : best), null)
    : null;
  const plinth = M.solid(darken(s.wall, 0.78));
  const pipe = M.solid('#aeb0ad');
  frames.forEach((f, i) => {
    const shop = shops.includes(i);
    const firstFloor = shop ? 1 : 0;
    if (solid && !shop && f.L > 0.6) fbox(B, plinth, f, 0, f.L, 0, 0.55, 0, 0.03);
    // Rainwater pipe down some of the longer walls.
    if (f.L > 8 && rand() < 0.55) fbox(B, pipe, f, 0.35, 0.44, shop ? 3.4 : 0.2, top, 0.02, 0.11);
    for (const strip of s.strips || []) {
      // Full-height glazed strip, e.g. a stairwell.
      if (!inHeadings(f, strip.headings) || f.L < (strip.minL || 6)) continue;
      const u = f.L * (strip.at ?? 0.5);
      const y0 = base + (strip.from ?? 1) * s.floorH;
      fbox(B, M[strip.material || 'glassBlue'], f, u - strip.w / 2, u + strip.w / 2, y0, top - 0.2, 0, 0.1);
      for (let y = y0; y < top - 0.3; y += s.floorH) fbox(B, M.rail, f, u - strip.w / 2, u + strip.w / 2, y - 0.05, y + 0.05, 0, 0.13);
    }
    const curtain = (s.curtain || []).find((c) => inHeadings(f, c.headings) && f.L >= (c.minL ?? 2));
    if (curtain) {
      // A whole face of glass in a dark grid, as on a refitted office front.
      const y0 = base + Math.max(firstFloor, curtain.from ?? 1) * s.floorH + 0.15;
      const y1 = top - 0.15;
      fbox(B, M[curtain.material || 'storefront'], f, 0.15, f.L - 0.15, y0, y1, 0, 0.08);
      const n = Math.max(1, Math.round(f.L / (curtain.mullions || 1.5)));
      for (let k = 0; k <= n; k++) {
        const u = 0.15 + (k * (f.L - 0.3)) / n;
        fbox(B, M.rail, f, u - 0.04, u + 0.04, y0, y1, 0, 0.13);
      }
      for (let y = y0; y <= y1 + 0.01; y += (y1 - y0) / Math.max(1, Math.round((y1 - y0) / (s.floorH / 2)))) {
        fbox(B, M.rail, f, 0.15, f.L - 0.15, y - 0.04, y + 0.04, 0, 0.12);
      }
      if (shop) shopfront(B, M, b, f, i, s, wallMat, rand);
      return;
    }
    const ribbon = (s.ribbons || []).find((r) => inHeadings(f, r.headings));
    if (ribbon) {
      // Continuous window band, as on the rounded corners of Bauhaus buildings.
      if (f.L > 0.8) {
        for (let k = Math.max(firstFloor, ribbon.from || 0); k < s.floors; k++) {
          const y0 = base + k * s.floorH + (ribbon.sill ?? 1.2);
          fbox(B, M.frame, f, 0.1, f.L - 0.1, y0 - 0.06, y0 + ribbon.h + 0.06, 0, 0.04);
          fbox(B, M.glass, f, 0.16, f.L - 0.16, y0, y0 + ribbon.h, 0, 0.06);
        }
      }
      if (shop) shopfront(B, M, b, f, i, s, wallMat, rand);
      return;
    }
    const els = facadeElements(s, f, longest, rand);
    const doorU = f === doorFrame ? doorPosition(f, els, rand) : null;
    const strips = (s.strips || []).filter((st) => inHeadings(f, st.headings) && f.L >= (st.minL || 6));
    for (const el of els) {
      if (el.type === 'balcony') {
        balcony(B, M, f, s, el, rand, firstFloor);
        continue;
      }
      if (strips.some((st) => Math.abs(el.u - f.L * (st.at ?? 0.5)) < st.w / 2 + el.w / 2 + 0.3)) continue;
      const behindDoor = doorU !== null && Math.abs(el.u - doorU) < 1.2 + el.w / 2;
      windowColumn(B, M, f, s, behindDoor ? { ...el, behindDoor } : el, rand, firstFloor);
    }
    acColumn(B, M, b, f, i, s, els.filter((el) => el.type === 'balcony' || el.u !== undefined).concat(doorU !== null ? [{ u: doorU, w: 2.4 }] : []), firstFloor);
    if (doorU !== null) {
      const at = [f.a[0] + f.t[0] * doorU + f.n[0] * 0.9, f.a[1] + f.t[1] * doorU + f.n[1] * 0.9];
      door = { f, u: doorU, gap: gapBelow(B, b, at[0], at[1]) };
      entrance(B, M, f, s, doorU, door.gap);
    }
    if (shop) shopfront(B, M, b, f, i, s, wallMat, rand);
  });

  if (!door && garden && !solid) {
    // A building on columns has its lobby under it; the garden wall still opens towards it.
    const u = garden.L / 2;
    door = { f: garden, u, gap: gapBelow(B, b, garden.a[0] + garden.t[0] * u + garden.n[0] * 0.9, garden.a[1] + garden.t[1] * u + garden.n[1] * 0.9) };
  }
  roofItems(B, M, b, s, frames, longest, wallMat, rand);
  if (s.hedge) hedge(B, M, b, s, longest, rand, door);
}
