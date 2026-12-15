import * as THREE from 'three';
import { mbox, prism } from './util.js';

// Only things fixed to the city live here: trees, lights, signals, shelters, benches.

/** Leaf mass made of a few overlapping blobs that stay above the top of the trunk. */
function canopy(B, mat, x, y, h, trunkH, r, blobs, flatten, rand) {
  for (let i = 0; i < blobs; i++) {
    const rr = r * (0.5 + rand() * 0.3);
    const vr = Math.min(rr * (flatten + rand() * 0.2), (h - trunkH) * 0.55);
    const lo = trunkH + vr * 0.75;
    const hi = Math.max(lo, h - vr);
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(rr, vr, rr);
    const a = rand() * Math.PI * 2;
    const d = (r - rr) * Math.sqrt(rand());
    g.translate(x + Math.cos(a) * d, lo + rand() * (hi - lo), -y + Math.sin(a) * d);
    B.add(mat, g);
  }
}

function pick(list, rand) {
  return list[Math.floor(rand() * list.length)];
}

/** Generic broadleaf tree of the given height and crown radius. */
export function tree(B, M, x, y, h, r, rand) {
  const trunkH = h * 0.55;
  const trunk = new THREE.CylinderGeometry(0.1 + r * 0.04, 0.18 + r * 0.05, trunkH, 7);
  trunk.translate(x, trunkH / 2, -y);
  B.add(M.trunk, trunk);
  canopy(B, pick(M.leaves, rand), x, y, h, trunkH, r, 3 + Math.floor(rand() * 3), 0.8, rand);
}

/** Tree shaped after its species group, with the crown radius measured from the canopy survey. */
export function treeOfKind(B, M, x, y, kind, rand, radius) {
  if (kind === 'palm') {
    const h = 9 + rand() * 4;
    const trunk = new THREE.CylinderGeometry(0.2, 0.28, h, 8);
    trunk.translate(x, h / 2, -y);
    B.add(M.trunk, trunk);
    for (let i = 0; i < 9; i++) {
      const frond = new THREE.IcosahedronGeometry(1, 1);
      frond.scale(2.3, 0.18, 0.55);
      frond.translate(1.9, 0, 0);
      frond.rotateZ(-0.25 - rand() * 0.3);
      frond.rotateY((i / 9) * Math.PI * 2 + rand() * 0.3);
      frond.translate(x, h, -y);
      B.add(M.leavesPalm[0], frond);
    }
    return;
  }
  if (kind === 'shrub') {
    canopy(B, pick(M.leaves, rand), x, y, 1.6, 0.2, 0.9, 3, 0.7, rand);
    return;
  }
  const r = (radius || 2.5) * (0.92 + rand() * 0.16);
  if (kind === 'ficus') {
    // Street ficus: thick trunk, wide dense crown that starts above the shopfronts.
    const trunkH = Math.min(4.2, 2.2 + r * 0.4);
    const h = trunkH + 2.2 + r * 1.15;
    const trunk = new THREE.CylinderGeometry(0.08 + r * 0.05, 0.12 + r * 0.075, trunkH + 0.6, 9);
    trunk.translate(x, (trunkH + 0.6) / 2, -y);
    B.add(M.trunk, trunk);
    canopy(B, pick(M.leavesFicus, rand), x, y, h, trunkH, r, r > 3 ? 8 : 4, 0.55, rand);
  } else if (kind === 'olive') {
    const rr = Math.min(r, 2.4);
    const h = 2.6 + rr * 1.1;
    const trunk = new THREE.CylinderGeometry(0.16, 0.26, h * 0.5, 7);
    trunk.translate(x, h * 0.25, -y);
    B.add(M.trunk, trunk);
    canopy(B, pick(M.leavesOlive, rand), x, y, h, h * 0.4, rr, 4, 0.7, rand);
  } else {
    const trunkH = Math.min(3.6, 1.8 + r * 0.45);
    const h = trunkH + 2 + r * 1.3;
    const trunk = new THREE.CylinderGeometry(0.07 + r * 0.035, 0.1 + r * 0.05, trunkH + 0.6, 7);
    trunk.translate(x, (trunkH + 0.6) / 2, -y);
    B.add(M.trunk, trunk);
    canopy(B, pick(M.leaves, rand), x, y, h, trunkH, r, r > 3 ? 6 : 4, 0.7, rand);
  }
}

/** Street light. `heads` lamps on a steel pole, or a single arm on a utility pole. */
export function lampPost(B, M, x, y, heads = 1, utility = false) {
  (B.lamps ||= []).push({ x, y, heads }); // where the light falls at night; see lighting.js
  const h = utility ? 9.5 : 8.5;
  const pole = new THREE.CylinderGeometry(utility ? 0.13 : 0.08, utility ? 0.18 : 0.13, h, 8);
  pole.translate(x, h / 2, -y);
  B.add(utility ? M.trunk : M.pole, pole);
  if (utility) mbox(B, M.pole, x, y, 1.8, 0.1, h - 0.6, h - 0.5);
  const top = utility ? h - 1.6 : h;
  if (heads >= 2) {
    mbox(B, M.pole, x, y, 2.2, 0.1, top - 0.1, top);
    mbox(B, M.pole, x - 1.0, y, 0.7, 0.35, top - 0.25, top - 0.08);
    mbox(B, M.pole, x + 1.0, y, 0.7, 0.35, top - 0.25, top - 0.08);
    mbox(B, M.lamp, x - 1.0, y, 0.56, 0.26, top - 0.29, top - 0.25);
    mbox(B, M.lamp, x + 1.0, y, 0.56, 0.26, top - 0.29, top - 0.25);
  } else {
    mbox(B, M.pole, x + 0.6, y, 1.2, 0.1, top - 0.1, top);
    mbox(B, M.pole, x + 1.1, y, 0.7, 0.35, top - 0.25, top - 0.08);
    mbox(B, M.lamp, x + 1.1, y, 0.56, 0.26, top - 0.29, top - 0.25);
  }
}

/** Signal head: a black box with three lamps on the face that looks along `dir` (a unit map vector). */
function signalHead(B, M, x, y, top, dir) {
  const yaw = Math.atan2(dir[1], dir[0]);
  const place = (mat, w, h, d, cy, forward) => {
    const g = new THREE.BoxGeometry(d, h, w);
    g.translate(forward, 0, 0);
    g.rotateY(yaw);
    g.translate(x, cy, -y);
    B.add(mat, g);
  };
  place(M.signalBody, 0.34, 1.0, 0.3, top - 0.5, 0);
  place(M.signalBody, 0.5, 1.25, 0.04, top - 0.5, -0.17); // backboard
  [[M.signalRed, 0.2], [M.signalAmber, 0.5], [M.signalGreen, 0.8]].forEach(([mat, down]) => {
    place(mat, 0.2, 0.2, 0.06, top - down, 0.16);
  });
}

/**
 * Traffic signal on a pavement pole. `dir` is the way the lamps face. With `arm` (metres) a taller
 * pole carries a second head on a mast arm reaching over the road along `armDir`.
 */
export function trafficLight(B, M, x, y, { ground = 0, dir = [0, -1], arm = 0, armDir = [1, 0] } = {}) {
  const h = arm ? 6.2 : 3.5;
  const pole = new THREE.CylinderGeometry(arm ? 0.09 : 0.06, arm ? 0.12 : 0.07, h, 10);
  pole.translate(x, ground + h / 2, -y);
  B.add(M.signalBody, pole);
  signalHead(B, M, x + dir[0] * 0.22, y + dir[1] * 0.22, ground + 3.5, dir);
  // Pedestrian head, lower down and turned across the road.
  const side = [-dir[1], dir[0]];
  signalHead(B, M, x + side[0] * 0.2, y + side[1] * 0.2, ground + 2.75, side);
  if (arm) {
    const g = new THREE.CylinderGeometry(0.06, 0.08, arm, 8);
    g.rotateZ(Math.PI / 2);
    g.translate(arm / 2, 0, 0);
    g.rotateY(Math.atan2(armDir[1], armDir[0]));
    g.translate(x, ground + h - 0.15, -y);
    B.add(M.signalBody, g);
    const ex = x + armDir[0] * (arm - 0.3);
    const ey = y + armDir[1] * (arm - 0.3);
    signalHead(B, M, ex + dir[0] * 0.2, ey + dir[1] * 0.2, ground + h + 0.35, dir);
  }
}

/** Steel pavement bollard. */
export function bollard(B, M, x, y, ground = 0) {
  const g = new THREE.CylinderGeometry(0.07, 0.07, 0.9, 8);
  g.translate(x, ground + 0.45, -y);
  B.add(M.bollard, g);
  const cap = new THREE.SphereGeometry(0.085, 8, 6);
  cap.translate(x, ground + 0.9, -y);
  B.add(M.bollard, cap);
}

/** Utility cabinet (electricity or telecoms) standing on the pavement. */
export function cabinet(B, M, x, y, ground = 0, w = 0.9, d = 0.4, h = 1.25) {
  mbox(B, M.cabinet, x, y, w, d, ground, ground + h);
  mbox(B, M.pole, x, y, w + 0.06, d + 0.06, ground + h, ground + h + 0.05);
}

/** Round traffic sign on its own post, facing along `dir`. */
export function roundSign(B, M, x, y, ground, dir, material) {
  const post = new THREE.CylinderGeometry(0.035, 0.035, 2.9, 8);
  post.translate(x, ground + 1.45, -y);
  B.add(M.pole, post);
  const disc = new THREE.CylinderGeometry(0.3, 0.3, 0.03, 20);
  disc.rotateZ(Math.PI / 2);
  disc.rotateY(Math.atan2(dir[1], dir[0]));
  disc.translate(x + dir[0] * 0.05, ground + 2.6, -(y + dir[1] * 0.05));
  B.add(material, disc);
}

/** Bus shelter over its surveyed footprint: roof slab on corner posts with a glass back and end panel. */
export function shelter(B, M, pts, ground = 0) {
  prism(B, M.pole, pts, ground + 2.45, ground + 2.58);
  for (const p of pts) mbox(B, M.pole, p[0], p[1], 0.1, 0.1, ground, ground + 2.45);
  // Glass along the longest side (the back) and one short end.
  const edges = pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
  const len = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const back = edges.reduce((best, e) => (len(e) > len(best) ? e : best));
  const end = edges.find((e) => e !== back && len(e) < len(back) * 0.7);
  for (const e of [back, end]) {
    if (!e) continue;
    const [a, b] = e;
    const g = new THREE.BoxGeometry(len(e) - 0.2, 1.9, 0.03);
    g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]));
    g.translate((a[0] + b[0]) / 2, ground + 1.35, -(a[1] + b[1]) / 2);
    B.add(M.glass, g);
  }
}

export function bench(B, M, x, y, ground = 0) {
  mbox(B, M.trunk, x, y, 1.6, 0.5, ground + 0.38, ground + 0.46);
  mbox(B, M.pole, x - 0.7, y, 0.08, 0.45, ground, ground + 0.38);
  mbox(B, M.pole, x + 0.7, y, 0.08, 0.45, ground, ground + 0.38);
}

/** Wooden utility pole with a transformer. */
export function utilityPole(B, M, x, y) {
  const pole = new THREE.CylinderGeometry(0.14, 0.2, 10, 8);
  pole.translate(x, 5, -y);
  B.add(M.trunk, pole);
  mbox(B, M.pole, x, y, 2.4, 0.12, 9.2, 9.32);
  mbox(B, M.pole, x, y, 1.8, 0.12, 8.3, 8.42);
  mbox(B, M.metal, x + 0.45, y, 0.7, 0.7, 6.2, 7.4);
  mbox(B, M.pole, x, y, 1.5, 1.0, 5.9, 6.05);
}
