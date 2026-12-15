import * as THREE from 'three';
import { fbox, fgeom } from './util.js';

// What hangs on a facade: the outdoor units of air conditioners, window grilles,
// roller-shutter boxes and the signs that stick out over the pavement.

/**
 * Outdoor unit of an air conditioner on a wall bracket, its fan facing the street.
 * `u` is its middle along the wall, `y` its underside, `z` the surface it hangs on.
 */
export function condenser(B, M, f, u, y, z = 0, flip = false) {
  const w = 0.8;
  const h = 0.55;
  const d = 0.3;
  const z0 = z + 0.05;
  fbox(B, M.ac, f, u - w / 2, u + w / 2, y, y + h, z0, z0 + d);
  // The fan sits to one side behind a round grille.
  const fan = new THREE.CylinderGeometry(0.2, 0.2, 0.02, 10);
  fan.rotateX(Math.PI / 2);
  fan.translate(u + (flip ? 0.12 : -0.12), y + h / 2, z0 + d + 0.008);
  fgeom(B, M.acFan, f, fan);
  // Bracket: a shelf under the unit.
  fbox(B, M.metal, f, u - w / 2 + 0.06, u + w / 2 - 0.06, y - 0.04, y, z, z0 + d - 0.02);
}

/** A column of outdoor units between two rows of windows, with the duct that serves them. */
export function condenserStack(B, M, f, u, levels) {
  if (!levels.length) return;
  levels.forEach((y, k) => condenser(B, M, f, u, y, 0, k % 2 === 1));
  const low = Math.min(...levels);
  const high = Math.max(...levels);
  fbox(B, M.duct, f, u + 0.46, u + 0.54, low + 0.2, high + 0.9, 0, 0.06);
}

/**
 * A box of iron bars: five faces, open towards the wall. The material's picture is one
 * upright bar with rails at the top, middle and bottom, repeated every 12 cm.
 */
function barred(B, material, f, u0, u1, y0, y1, z0, z1) {
  const w = u1 - u0;
  const d = z1 - z0;
  const g = new THREE.BoxGeometry(w, y1 - y0, d);
  const uv = g.getAttribute('uv');
  const across = Math.max(1, Math.round(w / 0.12));
  const deep = Math.max(1, Math.round(d / 0.12));
  // Vertices come four to a face: +u, -u, top, bottom, front, back.
  for (let i = 0; i < 20; i++) uv.setX(i, uv.getX(i) * (i < 8 ? deep : across));
  g.setIndex(Array.from(g.index.array).slice(0, 30)); // no back: that is the wall
  g.translate((u0 + u1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  fgeom(B, material, f, g);
}

/**
 * Grille over a window between u0..u1 and y0..y1:
 * 'bars' lie flat in front of the glass, 'belly' bulges out over the lower half,
 * 'rail' is a guard across the lower part of a window that opens like a door.
 */
export function grille(B, M, f, kind, color, u0, u1, y0, y1) {
  const mat = M.grille(color);
  if (kind === 'rail') {
    barred(B, mat, f, u0 - 0.03, u1 + 0.03, y0 - 0.02, y0 + Math.min(0.95, (y1 - y0) * 0.7), 0.02, 0.14);
  } else if (kind === 'belly') {
    const mid = y0 + (y1 - y0) * 0.55;
    barred(B, mat, f, u0 - 0.04, u1 + 0.04, y0 - 0.12, mid, 0.02, 0.3);
    barred(B, mat, f, u0 - 0.04, u1 + 0.04, mid, y1 + 0.04, 0.1, 0.13);
  } else {
    barred(B, mat, f, u0 - 0.04, u1 + 0.04, y0 - 0.04, y1 + 0.04, 0.1, 0.13);
  }
}

/** Roller shutter: its box over the window and the slatted curtain let down by `drop` (0..1). */
export function rollerShutter(B, M, f, boxMat, slatMat, u0, u1, y0, y1, drop) {
  fbox(B, boxMat, f, u0 - 0.08, u1 + 0.08, y1, y1 + 0.22, 0, 0.15);
  if (drop > 0) fbox(B, slatMat, f, u0, u1, y1 - (y1 - y0) * drop, y1, 0, 0.085);
}

/** A sign that sticks out from the wall on an arm: its shape and colours only. */
export function bladeSign(B, M, f, u, y, color, inner) {
  fbox(B, M.rail, f, u - 0.02, u + 0.02, y + 0.5, y + 0.54, 0.1, 0.9);
  fbox(B, M.solid(color), f, u - 0.05, u + 0.05, y, y + 0.5, 0.25, 0.9);
  fbox(B, M.solid(inner), f, u - 0.056, u + 0.056, y + 0.07, y + 0.43, 0.32, 0.83);
}
