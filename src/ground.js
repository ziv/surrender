import * as THREE from 'three';
import { flat, ribbon, rng, centroid } from './util.js';
import { treeOfKind, lampPost, trafficLight, shelter, bench, bollard } from './props.js';

const EXTENT = 300;

/** Height of the pavement above the asphalt, where a site has kerb lines. */
export const PAVE = 0.15;

const KERB_WIDTH = 0.3;
const MARK_Y = 0.025;

function roadStyle(road) {
  switch (road.kind) {
    case 'primary':
    case 'secondary':
    case 'tertiary':
      return { width: road.roundabout ? 7.5 : road.oneway ? 7 : 11, mat: 'asphalt', y: 0.04 };
    case 'residential':
      return { width: road.oneway ? 5.5 : 6.5, mat: 'asphalt', y: 0.04 };
    case 'living_street':
      return { width: 5, mat: 'asphalt', y: 0.04 };
    case 'service':
      return { width: 3.5, mat: 'asphalt', y: 0.04 };
    case 'cycleway':
      return { width: 1.6, mat: 'cycle', y: 0.06 };
    case 'footway':
    case 'path':
    case 'pedestrian':
      return { width: 2.2, mat: 'path', y: 0.03 };
    default:
      return null;
  }
}

function unit(a, b) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

/** Zebra stripes along a line across the road; `width` is the stripe length along the road. */
function crossingStripes(B, M, pts, width, y) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = unit(a, b);
    for (let s = 0.3; s + 0.5 < len; s += 1.0) {
      const p = [a[0] + t[0] * s, a[1] + t[1] * s];
      ribbon(B, M.marking, [p, [p[0] + t[0] * 0.5, p[1] + t[1] * 0.5]], width, y);
    }
  }
}

/** A polyline moved sideways by d metres (positive = to the left of its direction). */
function offsetLine(pts, d) {
  return pts.map((p, i) => {
    const t = unit(pts[Math.max(i - 1, 0)], pts[Math.min(i + 1, pts.length - 1)]);
    return [p[0] - t[1] * d, p[1] + t[0] * d];
  });
}

function dashes(B, material, pts, on, off, width, y) {
  let phase = 0; // distance into the current on+off cycle
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const t = unit(a, pts[i + 1]);
    const len = Math.hypot(pts[i + 1][0] - a[0], pts[i + 1][1] - a[1]);
    let s = 0;
    while (s < len) {
      const left = (phase < on ? on : on + off) - phase;
      const step = Math.min(left, len - s);
      if (phase < on && step > 0.05) {
        ribbon(B, material, [[a[0] + t[0] * s, a[1] + t[1] * s], [a[0] + t[0] * (s + step), a[1] + t[1] * (s + step)]], width, y);
      }
      s += step;
      phase = (phase + step) % (on + off);
    }
  }
}

/** Straight-ahead arrow painted on the road at `at`, pointing along `dir`. */
function arrow(B, M, at, dir) {
  const t = unit([0, 0], dir);
  const n = [-t[1], t[0]];
  const P = (along, side) => [at[0] + t[0] * along + n[0] * side, at[1] + t[1] * along + n[1] * side];
  flat(B, M.marking, [P(-1.6, -0.08), P(0.5, -0.08), P(0.5, -0.35), P(1.6, 0), P(0.5, 0.35), P(0.5, 0.08), P(-1.6, 0.08)], MARK_Y);
}

function marking(B, M, m) {
  switch (m.type) {
    case 'double':
      ribbon(B, M.marking, offsetLine(m.pts, 0.11), 0.1, MARK_Y);
      ribbon(B, M.marking, offsetLine(m.pts, -0.11), 0.1, MARK_Y);
      break;
    case 'solid':
      ribbon(B, M.marking, m.pts, 0.12, MARK_Y);
      break;
    case 'dashed':
      dashes(B, M.marking, m.pts, 1.5, 3.0, 0.12, MARK_Y);
      break;
    case 'yellow':
      ribbon(B, M.markingYellow, m.pts, 0.14, MARK_Y);
      break;
    case 'yellowDashed':
      dashes(B, M.markingYellow, m.pts, 1.5, 1.5, 0.14, MARK_Y);
      break;
    case 'stop':
      ribbon(B, M.marking, m.pts, 0.4, MARK_Y);
      break;
    case 'bike':
      ribbon(B, M.cycle, m.pts, m.w || 2.2, 0.015);
      break;
    case 'arrow':
      arrow(B, M, m.at, m.dir);
      break;
    default:
      console.warn('unknown marking type', m.type);
  }
}

/** The parts of a polyline that lie outside a circle [x, y, r], as separate runs. */
function outsideCircle(pts, circle) {
  if (!circle) return [pts];
  const runs = [];
  let run = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = 0; k <= n; k++) {
      if (k === 0 && i > 0) continue;
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (Math.hypot(p[0] - circle[0], p[1] - circle[1]) > circle[2]) run.push(p);
      else {
        if (run.length > 1) runs.push(run);
        run = [];
      }
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

const inCircles = (p, circles) => (circles || []).some(([x, y, r]) => Math.hypot(p[0] - x, p[1] - y) < r);

function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * Kerbstones along one kerb line: a strip on the pavement edge and the face down to the road.
 * `ring` runs with the road on its right.
 */
function kerb(out, ring, rim, painted) {
  const n = ring.length;
  // Per-vertex offset into the pavement (to the left), mitred between the two edges.
  const inner = ring.map((p, i) => {
    const t1 = unit(ring[(i + n - 1) % n], p);
    const t2 = unit(p, ring[(i + 1) % n]);
    const bx = -(t1[1] + t2[1]);
    const by = t1[0] + t2[0];
    const bl = Math.hypot(bx, by) || 1;
    const cos = Math.max(0.5, (bx / bl) * -t1[1] + (by / bl) * t1[0]);
    const k = KERB_WIDTH / cos / bl;
    return [p[0] + bx * k, p[1] + by * k];
  });
  const top = PAVE + 0.02;
  const piece = (target, a, b, ia, ib) => {
    // Top face.
    target.push(a[0], top, -a[1], b[0], top, -b[1], ib[0], top, -ib[1]);
    target.push(a[0], top, -a[1], ib[0], top, -ib[1], ia[0], top, -ia[1]);
    // Face towards the road.
    target.push(a[0], 0, -a[1], b[0], 0, -b[1], b[0], top, -b[1]);
    target.push(a[0], 0, -a[1], b[0], top, -b[1], a[0], top, -a[1]);
  };
  let run = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1])) > rim) continue; // edge of the model
    const ia = inner[i];
    const ib = inner[(i + 1) % n];
    if (!inCircles(a, painted) && !inCircles(b, painted)) {
      piece(out.plain, a, b, ia, ib);
      run += len;
      continue;
    }
    // No-parking kerb: red and white, a metre each.
    const steps = Math.max(1, Math.round(len));
    for (let k = 0; k < steps; k++) {
      const u0 = k / steps;
      const u1 = (k + 1) / steps;
      const mix = (p, q, u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
      const red = Math.floor(run + len * u0 + 0.5) % 2 === 0;
      piece(red ? out.red : out.white, mix(a, b, u0), mix(a, b, u1), mix(ia, ib, u0), mix(ia, ib, u1));
    }
    run += len;
  }
}

function addTriangles(B, material, positions) {
  if (!positions.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  g.computeVertexNormals();
  B.add(material, g);
}

/** Asphalt everywhere, with the pavements standing 15 cm above it behind kerbstones. */
function raisedGround(B, M, scene, site) {
  const rect = [[-EXTENT, -EXTENT], [EXTENT, -EXTENT], [EXTENT, EXTENT], [-EXTENT, EXTENT]];
  const v2 = (p) => new THREE.Vector2(p[0], p[1]);
  const surface = site.surface || {};
  const rim = (site.radius || 175) + 58;

  B.group('ground/asphalt');
  if (B.terrain) B.add(M.asphaltFlat, B.terrain.mesh());
  else flat(B, M.asphaltFlat, rect, 0);

  // Repairs: strips and rectangles of newer or older asphalt, lying along the roads.
  // Where one reaches under a pavement, the pavement hides it.
  B.group('ground/asphalt_patches');
  B.drape();
  const wear = rng(9173);
  for (const road of scene.roads) {
    const style = roadStyle(road);
    if (!style || style.mat !== 'asphalt') continue;
    let next = 6 + wear() * 20;
    let run = 0;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i];
      const b = road.pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      for (; next < run + len; next += 14 + wear() * 30) {
        const trench = wear() < 0.35; // a long narrow cut for a pipe or cable
        const l = Math.min(trench ? 6 + wear() * 9 : 1.2 + wear() * 3.5, run + len - next);
        const w = trench ? 0.5 + wear() * 0.4 : 0.9 + wear() * 1.6;
        const side = (wear() - 0.5) * Math.max(0, style.width - w - 0.8);
        const fresh = wear() < 0.55;
        if (l < 1) continue;
        const s = next - run;
        const p = [a[0] + t[0] * s - t[1] * side, a[1] + t[1] * s + t[0] * side];
        ribbon(B, fresh ? M.asphaltFresh : M.asphaltFaded, [p, [p[0] + t[0] * l, p[1] + t[1] * l]], w, 0.007);
      }
      run += len;
    }
  }

  // The top of the pavement only: its edge towards the road is the kerbstone's face.
  B.group('ground/pavements');
  B.drape({ tolerance: 0.015, shortest: 1.5 }); // large and 15 cm clear of the road, so it can be coarser
  const stones = { plain: [], red: [], white: [] };
  // Paving pattern: what the site names for the block around a point, otherwise each block in turn.
  const paving = surface.paving || {};
  const within = (q, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > q[1] !== yj > q[1] && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const patterns = paving.patterns || ['herringbone', 'bond', 'squares'];
  const patternOf = (p, i) => {
    const named = p.outer && (paving.blocks || []).find((r) => within(r.at, p.outer));
    return named ? named.pattern : patterns[i % patterns.length];
  };
  let n = 0;
  for (const p of scene.pavements) {
    const shape = new THREE.Shape((p.outer || rect).map(v2));
    for (const h of p.holes) shape.holes.push(new THREE.Path(h.map(v2)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, PAVE, 0);
    B.add(M.paversOf(patternOf(p, n++)), g);
    // Rings are counter-clockwise: a block has the road outside it (on the right), a hole has it inside.
    if (p.outer) kerb(stones, p.outer, rim, surface.paintedKerb);
    for (const h of p.holes) kerb(stones, [...h].reverse(), rim, surface.paintedKerb);
  }
  B.group('ground/kerbs');
  B.drape();
  addTriangles(B, M.curb, stones.plain);
  addTriangles(B, M.curbRed, stones.red);
  addTriangles(B, M.signWhite, stones.white);

  B.group('ground/green');
  B.drape();
  for (const area of scene.areas) {
    const green = area.kind === 'grass' || area.kind === 'garden';
    flat(B, green ? M.grass : M.path, area.pts, PAVE + (green ? 0.03 : 0.034));
  }

  B.group('roads/paths');
  B.drape();
  const zone = surface.core && surface.core.zone;
  for (const road of scene.roads) {
    if (road.kind === 'cycleway') {
      // Mapped cycle tracks stop short of the hand-drawn junction, where they are not marked on the ground.
      for (const run of outsideCircle(road.pts, zone && [zone[0], zone[1], zone[3] + 2])) ribbon(B, M.cycle, run, 1.8, 0.015);
    } else if (road.kind === 'footway' || road.kind === 'path' || road.kind === 'pedestrian') ribbon(B, M.path, road.pts, 2.2, PAVE + 0.03);
  }

  B.group('roads/markings');
  B.drape();
  for (const m of [...(scene.markings || []), ...(site.markings || [])]) marking(B, M, m);

  B.group('roads/crossings');
  B.drape();
  for (const road of scene.roads) if (road.kind === 'crossing') crossingStripes(B, M, road.pts, 3.2, MARK_Y);
  const crossings = site.crossings || [];
  const centre = (surface.core && surface.core.zone) || [0, 0];
  const signals = [];
  for (const c of crossings) {
    crossingStripes(B, M, [c.a, c.b], c.w, MARK_Y);
    const t = unit(c.a, c.b);
    const mid = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2];
    // Unit vector along the road, pointing away from the junction.
    let out = [-t[1], t[0]];
    if ((mid[0] - centre[0]) * out[0] + (mid[1] - centre[1]) * out[1] < 0) out = [t[1], -t[0]];
    // Stop line for the traffic coming in: on the right-hand part of the road as it approaches.
    const right = [-out[1], out[0]];
    const end = (c.a[0] - mid[0]) * right[0] + (c.a[1] - mid[1]) * right[1] > 0 ? c.a : c.b;
    const frac = c.stop ?? 0.5;
    const off = c.w / 2 + 1.0;
    const from = [end[0] + (end === c.a ? t[0] : -t[0]) * 0.3, end[1] + (end === c.a ? t[1] : -t[1]) * 0.3];
    const other = end === c.a ? c.b : c.a;
    const to = [end[0] + (other[0] - end[0]) * frac, end[1] + (other[1] - end[1]) * frac];
    ribbon(B, M.marking, [[from[0] + out[0] * off, from[1] + out[1] * off], [to[0] + out[0] * off, to[1] + out[1] * off]], 0.4, MARK_Y);

    if (c.signals === false) continue;
    const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    for (const [key, p, sign] of [['a', c.a, -1], ['b', c.b, 1]]) {
      // The pole drivers stop at stands at the stop line on their right; the one across the
      // road stands on the junction side of the crossing.
      const along = p === end ? c.w / 2 + 0.5 : -(c.w / 2 + 0.6);
      signals.push({
        x: p[0] + t[0] * sign * 0.9 + out[0] * along,
        y: p[1] + t[1] * sign * 0.9 + out[1] * along,
        dir: out,
        arm: c.mast === key ? Math.min(5.5, len * 0.45) : 0,
        armDir: [-t[0] * sign, -t[1] * sign],
      });
    }
  }

  // Bollards along the kerb at the corners the site lists, except where a crossing lands.
  B.group('street_furniture/bollards');
  const onCrossing = (p) => crossings.some((c) => segDist(p, c.a, c.b) < c.w / 2 + 1.2);
  for (const p of scene.pavements) {
    const rings = [...(p.outer ? [p.outer] : []), ...p.holes.map((h) => [...h].reverse())];
    for (const ring of rings) {
      let carry = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const t = unit(a, b);
        for (let s = carry; s < len; s += 1.8) {
          const q = [a[0] + t[0] * s - t[1] * 0.5, a[1] + t[1] * s + t[0] * 0.5];
          if (inCircles(q, surface.bollards) && !onCrossing(q)) {
            B.stand(q[0], q[1]);
            bollard(B, M, q[0], q[1], PAVE);
          }
        }
        carry = (carry - len) % 1.8;
        if (carry < 0) carry += 1.8;
      }
    }
  }
  return signals;
}

/** Sites without kerb lines: one paved plane with road strips laid on it. */
function flatGround(B, M, scene, site) {
  B.group('ground');
  B.drape();
  flat(B, M.paving, [[-EXTENT, -EXTENT], [EXTENT, -EXTENT], [EXTENT, EXTENT], [-EXTENT, EXTENT]], 0);

  for (const area of scene.areas) {
    const green = area.kind === 'grass' || area.kind === 'garden';
    flat(B, green ? M.grass : M.path, area.pts, green ? 0.025 : 0.028);
  }

  B.group('roads');
  B.drape();
  scene.roads.forEach((road, i) => {
    if (road.kind === 'crossing') {
      crossingStripes(B, M, road.pts, 3.2, 0.09);
      return;
    }
    const style = roadStyle(road);
    if (!style) return;
    // A tiny per-road lift keeps overlapping strips from flickering against each other.
    ribbon(B, M[style.mat], road.pts, style.width, style.y + i * 0.0004);
  });

  // Open junction areas where the road strips alone would leave gaps.
  for (const [x, y, r] of site.asphaltPatches || []) {
    const g = new THREE.CircleGeometry(r, 40);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.085, -y);
    B.add(M.asphalt, g);
  }
  return [];
}

/** Everything every site has: pavement, mapped green areas, roads, and the fixed street inventory. */
export function buildGround(B, M, scene, site) {
  const rand = rng(4242);
  const raised = !!scene.pavements;
  const ground = raised ? PAVE : 0;
  const crossingSignals = raised ? raisedGround(B, M, scene, site) : flatGround(B, M, scene, site);

  const id = (i) => String(i + 1).padStart(3, '0');
  (scene.trees || []).forEach((t, i) => {
    B.group(`trees/tree_${id(i)}`, { kind: t.kind, source: t.src === 'city' ? 'city tree register' : 'canopy survey' });
    if (t.pit) {
      const h = 0.65;
      B.drape();
      flat(B, M.soil, [[t.x - h, t.y - h], [t.x + h, t.y - h], [t.x + h, t.y + h], [t.x - h, t.y + h]], ground + 0.03);
    }
    B.stand(t.x, t.y);
    treeOfKind(B, M, t.x, t.y, t.kind, rand, t.r);
  });
  (scene.lamps || []).forEach((l, i) => {
    B.group(`street_lights/light_${id(i)}`);
    B.stand(l.x, l.y);
    lampPost(B, M, l.x, l.y, l.heads, l.utility);
  });
  (scene.signals || []).forEach(([x, y], i) => {
    B.group(`traffic_signals/signal_${id(i)}`);
    B.stand(x, y);
    trafficLight(B, M, x, y, { ground });
  });
  crossingSignals.forEach((s, i) => {
    B.group(`traffic_signals/signal_${id((scene.signals || []).length + i)}`);
    B.stand(s.x, s.y);
    trafficLight(B, M, s.x, s.y, { ground, dir: s.dir, arm: s.arm, armDir: s.armDir });
  });
  (scene.benches || []).forEach(([x, y], i) => {
    B.group(`benches/bench_${id(i)}`);
    B.stand(x, y);
    bench(B, M, x, y, ground);
  });
  (scene.shelters || []).forEach((sh, i) => {
    B.group(`bus_shelters/shelter_${id(i)}`);
    B.stand(...centroid(sh.pts));
    shelter(B, M, sh.pts, ground);
  });
}
