import * as THREE from 'three';

/**
 * The height of the ground, from the grid in a scene's "terrain" (see tools/terrain.py).
 * Heights are metres relative to the ground at the site origin. A site without terrain is flat.
 *
 * Every grid square is two triangles split along the same diagonal, and `h` reads the height
 * off those triangles, so the road mesh made by `mesh` and anything laid on it agree exactly
 * at the grid points and very nearly in between.
 */
export function makeTerrain(data) {
  if (!data) {
    return { flat: true, datum: null, h: () => 0, mesh: null, drape: (g) => g };
  }
  const { x0, y0, cell, nx, ny, z } = data;

  function h(x, y) {
    const fx = Math.min(nx - 1, Math.max(0, (x - x0) / cell));
    const fy = Math.min(ny - 1, Math.max(0, (y - y0) / cell));
    const i = Math.min(nx - 2, Math.floor(fx));
    const j = Math.min(ny - 2, Math.floor(fy));
    const u = fx - i;
    const v = fy - j;
    const a = z[j * nx + i];
    const b = z[j * nx + i + 1];
    const c = z[(j + 1) * nx + i];
    const d = z[(j + 1) * nx + i + 1];
    // Diagonal from a (south-west) to d (north-east).
    return u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
  }

  /** The ground itself as a mesh, `lift` metres above the terrain. */
  function mesh(lift = 0) {
    const pos = [];
    const uv = [];
    const put = (i, j) => {
      const x = x0 + i * cell;
      const y = y0 + j * cell;
      pos.push(x, z[j * nx + i] + lift, -y);
      uv.push(x, y);
    };
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        put(i, j); put(i + 1, j); put(i + 1, j + 1);
        put(i, j); put(i + 1, j + 1); put(i, j + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  }

  /**
   * Lay flat-built geometry on the ground: every vertex is raised by the height of the ground
   * under it. A triangle edge is cut in half, again and again, while the ground under it
   * strays more than `tolerance` from the straight edge (or the edge is longer than `maxEdge`),
   * so that long pieces such as kerbs and lane lines follow the ground instead of cutting
   * through it, and flat or evenly sloping ground costs no extra triangles. Edges are never
   * cut shorter than `shortest`.
   */
  function drape(geometry, { maxEdge = 12, tolerance = 0.006, shortest = 0.75 } = {}) {
    const P = geometry.getAttribute('position').array;
    const N = geometry.getAttribute('normal') ? geometry.getAttribute('normal').array : null;
    const U = geometry.getAttribute('uv') ? geometry.getAttribute('uv').array : null;
    const max2 = maxEdge * maxEdge;
    const vertex = (i) => [
      P[i * 3], P[i * 3 + 1], P[i * 3 + 2],
      N ? N[i * 3] : 0, N ? N[i * 3 + 1] : 1, N ? N[i * 3 + 2] : 0,
      U ? U[i * 2] : 0, U ? U[i * 2 + 1] : 0,
    ];
    const mid = (a, b) => a.map((v, k) => (v + b[k]) / 2);
    const len2 = (a, b) => (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2;
    // Whether the ground strays from the straight line between two points.
    const needsCut = (a, b, l2) => {
      if (l2 > max2) return true;
      if (l2 < shortest * shortest) return false;
      const ha = h(a[0], -a[2]);
      const hb = h(b[0], -b[2]);
      for (const t of [0.5, 0.25, 0.75]) {
        const there = h(a[0] + (b[0] - a[0]) * t, -(a[2] + (b[2] - a[2]) * t));
        if (Math.abs(there - (ha + (hb - ha) * t)) > tolerance) return true;
      }
      return false;
    };
    const pos = [];
    const nor = [];
    const uv = [];
    const stack = [];
    for (let i = 0; i < P.length / 3; i += 3) stack.push([vertex(i), vertex(i + 1), vertex(i + 2)]);
    while (stack.length) {
      const [a, b, c] = stack.pop();
      const ab = len2(a, b);
      const bc = len2(b, c);
      const ca = len2(c, a);
      // If the ground strays from any edge, halve the longest one. Always taking the longest
      // keeps the pieces well shaped; a neighbour that leaves the shared edge whole differs
      // from this side by less than the tolerance there.
      const longest = Math.max(ab, bc, ca);
      if (longest >= 4 * shortest * shortest && (needsCut(a, b, ab) || needsCut(b, c, bc) || needsCut(c, a, ca))) {
        if (longest === ab) {
          const m = mid(a, b);
          stack.push([a, m, c], [m, b, c]);
        } else if (longest === bc) {
          const m = mid(b, c);
          stack.push([a, b, m], [a, m, c]);
        } else {
          const m = mid(c, a);
          stack.push([a, b, m], [m, b, c]);
        }
        continue;
      }
      for (const v of [a, b, c]) {
        pos.push(v[0], v[1] + h(v[0], -v[2]), v[2]);
        nor.push(v[3], v[4], v[5]);
        uv.push(v[6], v[7]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }

  return { flat: false, datum: data.datum, source: data.source, extent: [x0, y0, x0 + (nx - 1) * cell, y0 + (ny - 1) * cell], h, mesh, drape };
}
