import * as THREE from 'three';
import { flat, prism, ribbon, offsetPolygon, rng } from '../../src/util.js';
import { tree, lampPost, utilityPole } from '../../src/props.js';

// Scenery that only this site has: Yarkon Park, the roundabout island and the Weizmann median.

const EXTENT = 260;
const ROUNDABOUT = { x: -1.5, y: 4.5, r: 17.5 };
const BNEI_DAN_WEST = 1183058414;
const BNEI_DAN_EAST = 30825545;

function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

/** Everything north of Bnei Dan, bending around the roundabout. */
function parkPolygon(roads) {
  const byId = new Map(roads.map((r) => [r.id, r]));
  const west = byId.get(BNEI_DAN_WEST);
  const east = byId.get(BNEI_DAN_EAST);
  if (!west || !east) return [[-EXTENT, 22], [EXTENT, 22], [EXTENT, EXTENT], [-EXTENT, EXTENT]];

  const shift = 6.5; // half the carriageway plus the pavement
  const inRange = (p) => Math.abs(p[0]) <= EXTENT;
  const w = west.pts.filter((p) => p[0] < -17 && inRange(p)).sort((a, b) => a[0] - b[0]);
  const e = east.pts.filter((p) => p[0] > 14 && inRange(p)).sort((a, b) => a[0] - b[0]);
  const line = [[-EXTENT, w[0][1] + shift], ...w.map((p) => [p[0], p[1] + shift])];
  for (let deg = 150; deg >= 30; deg -= 20) {
    const a = (deg * Math.PI) / 180;
    line.push([ROUNDABOUT.x + Math.cos(a) * ROUNDABOUT.r, ROUNDABOUT.y + Math.sin(a) * ROUNDABOUT.r]);
  }
  line.push(...e.map((p) => [p[0], p[1] + shift]));
  line.push([EXTENT, e[e.length - 1][1] + shift], [EXTENT, EXTENT], [-EXTENT, EXTENT]);
  return line;
}

export default function buildScenery(B, M, scene) {
  const rand = rng(42);
  const { roads, areas, buildings } = scene;

  const park = parkPolygon(roads);
  flat(B, M.grass, park, 0.02);

  // Roundabout island: kerb ring, lawn, low shrubs and the stone ball seen in Street View.
  const island = areas.find((a) => a.kind === 'grass' && Math.hypot(a.pts[0][0], a.pts[0][1]) < 20);
  if (island) {
    prism(B, M.curb, island.pts, 0, 0.16);
    flat(B, M.grass, offsetPolygon(island.pts, -0.35), 0.17);
    const cx = island.pts.reduce((s, p) => s + p[0], 0) / island.pts.length;
    const cy = island.pts.reduce((s, p) => s + p[1], 0) / island.pts.length;
    const ball = new THREE.SphereGeometry(0.7, 16, 12);
    ball.translate(cx, 0.8, -cy);
    B.add(M.stone, ball);
    for (let i = 0; i < 9; i++) {
      const a = rand() * Math.PI * 2;
      const r = 2 + rand() * 2.5;
      const g = new THREE.IcosahedronGeometry(0.45 + rand() * 0.35, 1);
      g.scale(1, 0.7, 1);
      g.translate(cx + Math.cos(a) * r, 0.4, -(cy + Math.sin(a) * r));
      B.add(M.hedge, g);
    }
  }

  // Weizmann median with its row of double street lights.
  const median = [[0, -17], [0, -66], [1.5, -117], [2, -166], [3.5, -205]];
  ribbon(B, M.curb, median, 2.0, 0.16);
  ribbon(B, M.grass, median, 1.2, 0.175);
  for (let y = -22; y > -200; y -= 28) {
    const x = y > -66 ? 0 : y > -117 ? 0.8 : y > -166 ? 1.8 : 2.8;
    lampPost(B, M, x, y, 2);
  }

  // Street trees along both pavements of Weizmann.
  for (let y = -24; y > -175; y -= 9 + rand() * 3) {
    for (const side of [-1, 1]) {
      if (rand() < 0.8) tree(B, M, side * 9.6 + (y < -110 ? 2 : 0), y + rand() * 2, 7 + rand() * 2.5, 1.3 + rand() * 0.6, rand);
    }
  }

  utilityPole(B, M, -12.5, -6.5);

  // Park trees, kept off the paths and away from the few park buildings.
  const paths = roads.filter((r) => r.kind === 'footway' || r.kind === 'path' || r.kind === 'cycleway');
  const nearPath = (p) => paths.some((r) => r.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 4));
  const inBuilding = (p) => buildings.some((b) => pointInPolygon(p, offsetPolygon(b.pts, 2)));
  let placed = 0;
  for (let tries = 0; tries < 2500 && placed < 230; tries++) {
    const p = [(rand() - 0.5) * 2 * 200, rand() * 190];
    if (!pointInPolygon(p, park) || nearPath(p) || inBuilding(p)) continue;
    tree(B, M, p[0], p[1], 7 + rand() * 7, 2.4 + rand() * 2, rand);
    placed++;
  }
}
