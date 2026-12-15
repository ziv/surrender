import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// World convention: map x (east) -> X, height -> Y, map y (north) -> -Z.

/**
 * Collects geometry per material and merges it into one mesh each, to keep draw calls low.
 * Every piece also remembers which object it belongs to ("buildings/building_31497",
 * "trees/tree_012", "roads"), so the same geometry can be laid out as named objects for export.
 */
export class Batcher {
  /** `terrain` (see terrain.js) is the ground that objects are stood on; without it the site is flat. */
  constructor(terrain = null) {
    this.items = [];
    this.current = { path: 'scene', info: null };
    this.infos = new Map();
    this.terrain = terrain && !terrain.flat ? terrain : null;
    this.place = null;
  }

  /**
   * Start a new object; `info` is kept with it (it becomes the node's "extras" in glTF).
   * Everything is authored as if the ground were flat at height 0. A new object stays that
   * way until `stand`, `raise` or `drape` says how it meets the real ground.
   */
  group(path, info = null) {
    this.current = { path, info };
    this.place = null;
    if (info) this.infos.set(path, info);
  }

  /** What follows is one rigid thing standing on the ground at map point (x, y). */
  stand(x, y) {
    this.place = this.terrain ? { lift: this.terrain.h(x, y) } : null;
  }

  /** What follows is one rigid thing whose own zero is `height` above the origin's ground. */
  raise(height) {
    this.place = this.terrain && height ? { lift: height } : null;
  }

  /**
   * What follows lies on the ground and follows it. Pieces are cut up as finely as the ground
   * needs to stay within `tolerance` metres of it (see terrain.js for the options).
   */
  drape(options = {}) {
    this.place = this.terrain ? { drape: options } : null;
  }

  /** Height of the ground at a map point (0 on a flat site). */
  ground(x, y) {
    return this.terrain ? this.terrain.h(x, y) : 0;
  }

  add(material, geometry) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (this.place) {
      if (this.place.drape) g = this.terrain.drape(g, this.place.drape);
      else g.translate(0, this.place.lift, 0);
    }
    this.items.push({ material, geometry: g, path: this.current.path });
  }

  /** One mesh per material: what the viewer renders. */
  build(scene) {
    const byMaterial = new Map();
    for (const it of this.items) {
      if (!byMaterial.has(it.material)) byMaterial.set(it.material, []);
      byMaterial.get(it.material).push(it.geometry);
    }
    for (const [material, list] of byMaterial) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), material);
      mesh.castShadow = !material.userData.noCast;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }

  /**
   * A tree of named objects, one mesh per material inside each: what gets exported.
   * `prepare(material, geometry)` may return a different material for the export copy.
   */
  buildGrouped(name, prepare = (material) => material) {
    const root = new THREE.Group();
    root.name = name;
    const nodes = new Map([['', root]]);
    const nodeFor = (path) => {
      if (nodes.has(path)) return nodes.get(path);
      const cut = path.lastIndexOf('/');
      const node = new THREE.Group();
      node.name = path.slice(cut + 1);
      if (this.infos.has(path)) node.userData = { ...this.infos.get(path) };
      nodeFor(cut < 0 ? '' : path.slice(0, cut)).add(node);
      nodes.set(path, node);
      return node;
    };
    const byObject = new Map();
    for (const it of this.items) {
      if (!byObject.has(it.path)) byObject.set(it.path, new Map());
      const byMaterial = byObject.get(it.path);
      if (!byMaterial.has(it.material)) byMaterial.set(it.material, []);
      byMaterial.get(it.material).push(it.geometry);
    }
    for (const [path, byMaterial] of byObject) {
      const node = nodeFor(path);
      for (const [material, list] of byMaterial) {
        const geometry = mergeVertices(mergeGeometries(list, false));
        const mesh = new THREE.Mesh(geometry, prepare(material, geometry));
        mesh.name = `${node.name}_${material.name || 'material'}`;
        node.add(mesh);
      }
    }
    return root;
  }
}

/** Deterministic random numbers so the scene looks the same on every load. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Local frame of a facade running from map point a to b of a counter-clockwise polygon.
 * In the frame, +X runs left to right as seen from outside, +Y is up, +Z points outward.
 */
export function frameOf(a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  const t = [dx / L, dy / L];
  const n = [t[1], -t[0]];
  const m = new THREE.Matrix4()
    .makeBasis(new THREE.Vector3(t[0], 0, -t[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], 0, -n[1]))
    .setPosition(a[0], 0, -a[1]);
  let side = 'W';
  if (n[1] > 0.7) side = 'N';
  else if (n[1] < -0.7) side = 'S';
  else if (n[0] > 0.7) side = 'E';
  return { a, L, t, n, m, side };
}

/** Box given by its extents in a facade frame: u along, y up, z outward from the wall plane. */
export function fbox(B, material, f, u0, u1, y0, y1, z0, z1) {
  if (u1 - u0 <= 0 || y1 - y0 <= 0 || z1 - z0 <= 0) return;
  const g = new THREE.BoxGeometry(u1 - u0, y1 - y0, z1 - z0);
  g.translate((u0 + u1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  g.applyMatrix4(f.m);
  B.add(material, g);
}

/** Any geometry authored in facade-frame coordinates. */
export function fgeom(B, material, f, geometry) {
  geometry.applyMatrix4(f.m);
  B.add(material, geometry);
}

/** Axis-aligned box in map coordinates. */
export function mbox(B, material, x, y, w, d, y0, y1) {
  const g = new THREE.BoxGeometry(w, y1 - y0, d);
  g.translate(x, (y0 + y1) / 2, -y);
  B.add(material, g);
}

function shapeOf(pts) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
  s.closePath();
  return s;
}

/** Vertical prism over a map polygon between heights y0 and y1. */
export function prism(B, material, pts, y0, y1) {
  const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: y1 - y0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  B.add(material, g);
}

/** Flat polygon at height y. */
export function flat(B, material, pts, y) {
  const g = new THREE.ShapeGeometry(shapeOf(pts));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  B.add(material, g);
}

/** Offset a counter-clockwise polygon outward by d metres (negative d shrinks it). */
export function offsetPolygon(pts, d) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const e1 = norm([p1[0] - p0[0], p1[1] - p0[1]]);
    const e2 = norm([p2[0] - p1[0], p2[1] - p1[1]]);
    const n1 = [e1[1], -e1[0]];
    const n2 = [e2[1], -e2[0]];
    const cross = e1[0] * e2[1] - e1[1] * e2[0];
    if (Math.abs(cross) < 1e-3) {
      out.push([p1[0] + n1[0] * d, p1[1] + n1[1] * d]);
      continue;
    }
    // Intersect the two offset edge lines.
    const a = [p1[0] + n1[0] * d, p1[1] + n1[1] * d];
    const b = [p1[0] + n2[0] * d, p1[1] + n2[1] * d];
    const s = ((b[0] - a[0]) * e2[1] - (b[1] - a[1]) * e2[0]) / cross;
    out.push([a[0] + e1[0] * s, a[1] + e1[1] * s]);
  }
  return out;
}

function norm(v) {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** Flat strip of the given width along a map polyline. */
export function ribbon(B, material, pts, width, y) {
  const half = width / 2;
  const left = [];
  const right = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(i - 1, 0)];
    const next = pts[Math.min(i + 1, pts.length - 1)];
    const t = norm([next[0] - prev[0], next[1] - prev[1]]);
    const nrm = [-t[1], t[0]];
    left.push([pts[i][0] + nrm[0] * half, pts[i][1] + nrm[1] * half]);
    right.push([pts[i][0] - nrm[0] * half, pts[i][1] - nrm[1] * half]);
  }
  const pos = [];
  const uv = [];
  const nor = [];
  const push = (p, u, v) => {
    pos.push(p[0], y, -p[1]);
    uv.push(u, v);
    nor.push(0, 1, 0);
  };
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const v0 = len / width;
    const v1 = (len + seg) / width;
    push(left[i], 0, v0); push(right[i], 1, v0); push(right[i + 1], 1, v1);
    push(left[i], 0, v0); push(right[i + 1], 1, v1); push(left[i + 1], 0, v1);
    len += seg;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  B.add(material, g);
}

export function centroid(pts) {
  let x = 0;
  let y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}

export function darken(color, k) {
  return '#' + new THREE.Color(color).multiplyScalar(k).getHexString();
}

export function pick(list, rand) {
  return list[Math.floor(rand() * list.length)];
}

/** Compass heading (degrees clockwise from north) that a facade faces. */
export function headingOf(f) {
  return (THREE.MathUtils.radToDeg(Math.atan2(f.n[0], f.n[1])) + 360) % 360;
}

/** Whether a facade faces a direction within [from, to] degrees; the range may wrap past north. */
export function inHeadings(f, range) {
  if (!range) return true;
  const h = headingOf(f);
  return range[0] <= range[1] ? h >= range[0] && h <= range[1] : h >= range[0] || h <= range[1];
}
