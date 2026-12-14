import { frameOf, fbox, prism } from '../../src/util.js';
import { cabinet } from '../../src/props.js';
import { PAVE } from '../../src/ground.js';

// Scenery that only this site has. Positions are local metres, read off Street View
// (July 2022) and the city's 2023 orthophoto.

const BUILDING_A = 35198843;

/** Raised bar terrace on King George Street: a painted retaining wall, a deck, a rail and a pergola. */
function terrace(B, M) {
  // Street side runs D -> A; the back sits against the building behind it.
  const A = [9.3, -28.4];
  const Bk = [12.0, -29.6];
  const C = [7.3, -38.5];
  const D = [4.6, -37.3];
  const ring = [D, C, Bk, A]; // counter-clockwise
  prism(B, M.solid('#c26a2c'), ring, PAVE, PAVE + 1.3);
  prism(B, M.solid('#8a6a4a'), ring, PAVE + 1.3, PAVE + 1.38);
  // Dark band along the foot of the mural wall and a rail above it.
  const front = frameOf(A, D);
  fbox(B, M.solid('#2b2a2e'), front, 0, front.L, PAVE, PAVE + 0.45, 0, 0.04);
  fbox(B, M.rail, front, 0, front.L, PAVE + 2.3, PAVE + 2.36, -0.1, -0.04);
  for (let u = 0.05; u <= front.L; u += 1.2) fbox(B, M.rail, front, u - 0.03, u + 0.03, PAVE + 1.38, PAVE + 2.3, -0.1, -0.04);
  // Pergola: posts along the street edge and the back, beams across.
  const beam = M.solid('#4a3a2e');
  const depth = Math.hypot(Bk[0] - A[0], Bk[1] - A[1]);
  for (let u = 0.3; u <= front.L; u += (front.L - 0.6) / 3) {
    fbox(B, beam, front, u - 0.06, u + 0.06, PAVE + 1.38, PAVE + 3.9, -0.3, -0.18);
    fbox(B, beam, front, u - 0.06, u + 0.06, PAVE + 1.38, PAVE + 3.9, -depth + 0.2, -depth + 0.32);
    fbox(B, beam, front, u - 0.05, u + 0.05, PAVE + 3.9, PAVE + 4.05, -depth + 0.1, -0.1);
  }
  // Steps up from the pavement at the south end.
  for (let k = 0; k < 6; k++) {
    fbox(B, M.stone, front, front.L, front.L + 1.4, PAVE, PAVE + 1.3 - k * 0.21, -1.6 + k * 0.3, -1.3 + k * 0.3);
  }
}

export default function buildScenery(B, M, scene) {
  // The long red sign on the white wall of block A, facing the junction along Dizengoff.
  const a = scene.buildings.find((b) => b.id === BUILDING_A);
  if (a) {
    B.raise(a.z || 0);
    let best = null;
    a.pts.forEach((p, i) => {
      const q = a.pts[(i + 1) % a.pts.length];
      const d = Math.hypot((p[0] + q[0]) / 2 + 18, (p[1] + q[1]) / 2 - 3.5);
      if (!best || d < best.d) best = { d, f: frameOf(p, q) };
    });
    const f = best.f;
    // The junction end of this facade is whichever end is nearer the origin.
    const nearStart = Math.hypot(f.a[0], f.a[1]) < Math.hypot(f.a[0] + f.t[0] * f.L, f.a[1] + f.t[1] * f.L);
    const u0 = nearStart ? 1.5 : f.L - 15.5;
    fbox(B, M.solid('#f1eee6'), f, u0, u0 + 14, 9.4, 11.6, 0, 0.12);
    fbox(B, M.solid('#a8322c'), f, u0 + 0.6, u0 + 13.4, 9.9, 11.1, 0, 0.2);
  }

  B.group('site_scenery/terrace');
  B.stand(7, -33); // the pavement at the middle of its street side
  terrace(B, M);

  // Utility cabinets on the pavements at the east and south corners.
  B.group('site_scenery/cabinets');
  for (const [x, y, w, d, h] of [[29.2, -13.6, 0.7, 0.35, 1.3], [35.0, 2.9, 0.9, 0.4, 1.25], [36.1, 2.6, 0.7, 0.4, 1.1]]) {
    B.stand(x, y);
    cabinet(B, M, x, y, PAVE, w, d, h);
  }
}
