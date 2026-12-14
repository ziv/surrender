import * as THREE from 'three';
import { frameOf, fbox, fgeom, prism, flat, offsetPolygon, centroid, rng } from './util.js';
import { tree } from './props.js';

const AUTO_COLORS = ['#e4e1d8', '#dcd8cc', '#d3cdbd', '#e9e6dd', '#cfc9b8', '#d9d2c2', '#c9c4b6', '#e0d6c0'];
const SIGN_COLORS = ['#3a3f45', '#7b2d2a', '#2f4a5a', '#ece8de', '#4a5a3a', '#c9a13b', '#22262b'];
const AWNING_COLORS = ['#7b2d2a', '#2f4a5a', '#3f4a3a', '#b9b2a2', '#c9a13b'];

function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

function darken(color, k) {
  return '#' + new THREE.Color(color).multiplyScalar(k).getHexString();
}

function pick(list, rand) {
  return list[Math.floor(rand() * list.length)];
}

/** Compass heading (degrees clockwise from north) that a facade faces. */
function headingOf(f) {
  return (THREE.MathUtils.radToDeg(Math.atan2(f.n[0], f.n[1])) + 360) % 360;
}

function inHeadings(f, range) {
  if (!range) return true;
  const h = headingOf(f);
  return range[0] <= range[1] ? h >= range[0] && h <= range[1] : h >= range[0] || h <= range[1];
}

/** Spec for a building nobody has looked at, from whatever the data source knows about it. */
function autoSpec(b, rand) {
  const wall = pick(AUTO_COLORS, rand);
  const stain = 0.25 + rand() * 0.25;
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
    roof: floors >= 3 ? { tanks: 2 + Math.floor(rand() * 3), tankSide: 'NESW'[Math.floor(rand() * 4)], penthouse: [3, 4, 2.2] } : {},
  };
}

/** Regular windows, with a balcony stack on some of the longer facades. */
function autoFacade(f, s, rand) {
  if (f.L < 3) return [];
  const a = s.auto || {};
  const n = Math.max(1, Math.round(f.L / (a.spacing || 3.3)));
  const els = [];
  let skipFrom = -1;
  let skipTo = -1;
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

function windowColumn(B, M, f, s, el, rand, firstFloor) {
  const base = s.ground.h;
  const a = s.auto || {};
  const frameMat = a.frame ? M.solid(a.frame) : M.frame;
  const shutterMat = a.shutter ? M.solid(a.shutter) : M.shutter;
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
    fbox(B, M.glass, f, u0, u1, y0, y1, 0, 0.06);
    fbox(B, frameMat, f, u0 - 0.14, u1 + 0.14, y0 - 0.13, y0 - 0.07, 0, 0.13); // sill

    if (el.shutter === 'box') {
      // Projecting shutter box around the whole window.
      fbox(B, shutterMat, f, u0 - 0.06, u1 + 0.06, y0 - 0.06, y1 + 0.06, 0, 0.35);
    } else {
      const r = rand();
      if (r < shutterP * 0.7) fbox(B, shutterMat, f, u0, el.u, y0, y1, 0, 0.09);
      else if (r < shutterP) fbox(B, shutterMat, f, u0, u1, y0, y1, 0, 0.09);
    }
    if (el.ac && rand() < 0.8) {
      fbox(B, M.ac, f, el.u - 0.4, el.u + 0.4, y0 - 0.8, y0 - 0.25, 0, 0.3);
    }
  }
}

function railing(B, M, f, u0, u1, y, d) {
  fbox(B, M.rail, f, u0, u1, y + 1.0, y + 1.05, d - 0.05, d);
  fbox(B, M.rail, f, u0, u1, y + 0.12, y + 0.16, d - 0.05, d);
  fbox(B, M.rail, f, u0, u0 + 0.04, y + 1.0, y + 1.05, 0, d);
  fbox(B, M.rail, f, u1 - 0.04, u1, y + 1.0, y + 1.05, 0, d);
  for (let u = u0 + 0.02; u <= u1; u += 0.28) {
    fbox(B, M.rail, f, u - 0.012, u + 0.012, y + 0.06, y + 1.0, d - 0.04, d - 0.015);
  }
}

function balcony(B, M, f, s, el, rand, firstFloor) {
  const base = s.ground.h;
  const top = base + s.floors * s.floorH;
  const u0 = Math.max(el.u0, 0.05);
  const u1 = Math.min(el.u1, f.L - 0.05);
  const d = el.depth;
  const trim = M.solid(s.trim || s.wall);
  const parapet = M.solid(el.parapet || s.trim || s.wall);

  for (let i = firstFloor; i < s.floors; i++) {
    const y = base + i * s.floorH;
    const yTop = y + s.floorH - 0.14;
    const style = (el.styles && el.styles[i]) || 'open';

    // Floor slab.
    fbox(B, trim, f, u0 - 0.06, u1 + 0.06, y - 0.14, y + 0.06, 0, d + 0.06);

    if (el.rail) {
      railing(B, M, f, u0, u1, y, d);
    } else {
      fbox(B, parapet, f, u0, u1, y + 0.06, y + 1.0, d - 0.12, d);
      fbox(B, parapet, f, u0, u0 + 0.12, y + 0.06, y + 1.0, 0, d - 0.12);
      fbox(B, parapet, f, u1 - 0.12, u1, y + 0.06, y + 1.0, 0, d - 0.12);
    }

    if (style === 'glazed' || style === 'shutter') {
      // Balcony closed in with glass or shutters, the usual Tel Aviv conversion.
      const panel = style === 'glazed' ? M.glass : M.shutter;
      const gy0 = el.rail ? y + 0.06 : y + 1.0;
      const zf = el.rail ? d - 0.12 : d - 0.04;
      fbox(B, panel, f, u0 + 0.04, u1 - 0.04, gy0, yTop, zf - 0.06, zf);
      fbox(B, panel, f, u0 + 0.03, u0 + 0.09, gy0, yTop, 0, zf - 0.06);
      fbox(B, panel, f, u1 - 0.09, u1 - 0.03, gy0, yTop, 0, zf - 0.06);
      const n = Math.max(2, Math.round((u1 - u0) / 1.1));
      const step = (u1 - u0) / n;
      for (let k = 0; k <= n; k++) {
        const um = u0 + k * step;
        fbox(B, M.frame, f, um - 0.03, um + 0.03, gy0, yTop, zf - 0.07, zf + 0.02);
        if (k < n && style === 'glazed' && rand() < 0.3) {
          fbox(B, M.shutter, f, um + 0.05, um + step - 0.05, gy0 + 0.05, yTop - 0.05, zf - 0.06, zf + 0.01);
        }
      }
      fbox(B, M.frame, f, u0, u1, yTop - 0.06, yTop, zf - 0.07, zf + 0.02);
    } else {
      // Open balcony: door and window on the wall behind it.
      fbox(B, M.frame, f, u0 + 0.43, u1 - 0.43, y + 0.06, y + 2.32, 0, 0.03);
      fbox(B, M.glass, f, u0 + 0.5, u1 - 0.5, y + 0.1, y + 2.25, 0, 0.05);
    }

    if (el.divider) {
      fbox(B, trim, f, el.divider - 0.08, el.divider + 0.08, y, y + s.floorH, 0, d + 0.03);
    }
  }
  // Slab roofing the top balcony.
  fbox(B, trim, f, u0 - 0.06, u1 + 0.06, top - 0.14, top + 0.06, 0, d + 0.06);
}

/** Ground-floor shop: glazing between piers, a sign band and sometimes an awning. */
function shopfront(B, M, f, s, wallMat, rand) {
  const h = Math.min(s.floorH, 3.8);
  const glassTop = h - 0.8;
  fbox(B, M.storefront, f, 0.25, f.L - 0.25, 0.3, glassTop, 0, 0.05);
  const bays = Math.max(1, Math.round(f.L / 4));
  for (let k = 0; k <= bays; k++) {
    const u = (k * f.L) / bays;
    fbox(B, wallMat, f, Math.max(0, u - 0.22), Math.min(f.L, u + 0.22), 0, glassTop, 0, 0.12);
  }
  const sign = pick(SIGN_COLORS, rand);
  const awning = pick(AWNING_COLORS, rand);
  const wantAwning = rand() < 0.5;
  fbox(B, M.solid(s.sign || sign), f, 0.1, f.L - 0.1, glassTop, h - 0.15, 0, 0.16);
  if (s.awning || (s.awning !== false && wantAwning)) {
    fbox(B, M.solid(typeof s.awning === 'string' ? s.awning : awning), f, 0.3, f.L - 0.3, glassTop - 0.1, glassTop, 0, 1.3);
  }
}

/** Front door with a canopy and a step, at distance u along the facade. */
function entrance(B, M, f, s, u, gap = 0) {
  const trim = M.solid(s.trim || darken(s.wall, 0.86));
  fbox(B, M.frame, f, u - 0.75, u + 0.75, 0.15, 2.45, 0, 0.05);
  fbox(B, M.storefront, f, u - 0.65, u + 0.65, 0.15, 2.35, 0, 0.07);
  fbox(B, M.frame, f, u - 0.03, u + 0.03, 0.15, 2.35, 0, 0.09);
  fbox(B, trim, f, u - 1.1, u + 1.1, 2.55, 2.67, 0, 1.0);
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

function hedge(B, M, b, s, longest, rand) {
  const { sides, offset: o, h } = s.hedge;
  for (const side of sides) {
    const f = longest[side];
    if (!f) continue;
    // The garden wall is level with the building; its foot goes down to the lowest pavement along it.
    let foot = 0;
    for (let u = -o; u <= f.L + o; u += 2) {
      foot = Math.max(foot, gapBelow(B, b, f.a[0] + f.t[0] * u + f.n[0] * (o + 0.2), f.a[1] + f.t[1] * u + f.n[1] * (o + 0.2)));
    }
    fbox(B, M.stone, f, -o, f.L + o, -foot - (foot ? 0.2 : 0), 0.55, o - 0.2, o + 0.2);
    fbox(B, M.hedge, f, -o, f.L + o, 0.4, h, o - 1.3, o - 0.15);
    // Rounded clumps so the hedge line is not a straight box.
    for (let u = -o + 0.6; u < f.L + o - 0.4; u += 1.3 + rand() * 0.9) {
      const g = new THREE.IcosahedronGeometry(0.75 + rand() * 0.45, 1);
      g.scale(1, 0.8, 1);
      g.translate(u, h - 0.25 + rand() * 0.35, o - 0.75);
      fgeom(B, M.hedge, f, g);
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
      tree(B, M, x, y, 5 + rand() * 3, 1.2 + rand() * 0.6, rand);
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

  for (const band of bands) {
    const mat = bandMaterial(M, band);
    const proud = band.proud ?? 0.06;
    for (const f of frames) {
      if (!inHeadings(f, band.headings)) continue;
      if (band.within && !near(f, band.within)) continue;
      if (band.outside && near(f, band.outside)) continue;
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

  prism(B, body, core, base || -foundation(b), top);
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
  for (let y = base + s.floorH; y < top; y += s.floorH, level++) {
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

export function buildBuilding(B, M, b, spec) {
  if (spec && spec.style === 'bands') return buildBanded(B, M, b, spec);
  if (spec && spec.style === 'tower') return buildTower(B, M, b, { ...spec, height: spec.height || b.height });
  if (b.part) return; // a part without a spec has nothing to say how it looks

  const rand = rng(b.id);
  const s = { ...autoSpec(b, rand), ...(spec || {}) };
  const base = s.ground.h;
  const top = base + s.floors * s.floorH;
  const wallMat = M.wall(s.wall, s.stain);
  const frames = b.pts.map((p, i) => frameOf(p, b.pts[(i + 1) % b.pts.length]));
  const longest = {};
  for (const f of frames) {
    if (!longest[f.side] || f.L > longest[f.side].L) longest[f.side] = f;
  }

  if (s.ground.type === 'pilotis') {
    // Open ground floor: a recessed, shaded core with columns along the perimeter.
    const inset = Math.min(s.ground.inset, Math.sqrt(polygonArea(b.pts)) * 0.12);
    prism(B, M.wall(darken(s.wall, 0.62), s.stain), offsetPolygon(b.pts, -inset), -foundation(b), base);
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
  if (base === 0 && b.drop) prism(B, M.wall(darken(s.wall, 0.78), s.stain), b.pts, -foundation(b), 0);
  const coping = M.solid(darken(s.wall, 0.9));
  for (const f of frames) {
    fbox(B, wallMat, f, 0, f.L, top, top + s.parapet, -0.2, 0);
    fbox(B, coping, f, -0.04, f.L + 0.04, top + s.parapet, top + s.parapet + 0.07, -0.26, 0.05);
  }
  flat(B, M.roof, b.pts, top + 0.02);

  const shops = s.shops !== false && s.ground.type === 'solid' && s.floors > 1 ? b.shopEdges || [] : [];
  // The front door goes on the longest wall without shops (the street wall of most houses).
  const solid = s.ground.type === 'solid';
  const doorFrame = solid && s.door !== false
    ? frames.reduce((best, f, i) => (!shops.includes(i) && f.L > (best ? best.L : 0) ? f : best), null)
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
    if (doorU !== null) {
      const at = [f.a[0] + f.t[0] * doorU + f.n[0] * 0.9, f.a[1] + f.t[1] * doorU + f.n[1] * 0.9];
      entrance(B, M, f, s, doorU, gapBelow(B, b, at[0], at[1]));
    }
    if (shop) shopfront(B, M, f, s, wallMat, rand);
  });

  roofItems(B, M, b, s, frames, longest, wallMat, rand);
  if (s.hedge) hedge(B, M, b, s, longest, rand);
}
