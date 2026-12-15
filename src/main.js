import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Batcher } from './util.js';
import { createMaterials } from './materials.js';
import { buildBuilding } from './building.js';
import { buildGround } from './ground.js';
import { buildFurniture, assignFronts } from './furniture.js';
import { makeTerrain } from './terrain.js';
import { createLighting } from './lighting.js';
import { exportGLTF, download } from './export.js';

// A site is a folder under sites/ holding its data, building specs, camera views
// and, optionally, a scenery.js module for things only that place has.
const params = new URLSearchParams(location.search);
const SITE = params.get('site') || 'junction';
const SITE_DIR = `sites/${SITE}`;

const EYE_HEIGHT = 2.5; // Street View camera height
// The light the model was studied in: an early spring afternoon, sun in the south-west.
const DEFAULT_DAY = '2026-04-01';
const DEFAULT_HOURS = 14.25;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(50, 1, 0.3, 1200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// The panel folds down to its title bar. On a phone it starts folded and folds again once a
// view is picked, so that it never covers the model.
const panel = document.getElementById('panel');
const panelToggle = document.getElementById('panel-toggle');
const smallScreen = window.matchMedia('(max-width: 640px)');
function setPanelOpen(open) {
  if (!panelToggle) return; // an older copy of the page, still in a browser's cache, has no button
  const label = open ? 'Hide the panel' : 'Show the views and export';
  panel.classList.toggle('collapsed', !open);
  panelToggle.setAttribute('aria-expanded', String(open));
  panelToggle.setAttribute('aria-label', label);
  panelToggle.title = label;
}
if (panelToggle) panelToggle.addEventListener('click', () => setPanelOpen(panel.classList.contains('collapsed')));
setPanelOpen(!smallScreen.matches);

let views = {};
let terrain = makeTerrain(null);

function setView(key) {
  const v = views[key] || views.overview;
  // Street-level views look up at the buildings, so the camera may sit below its target.
  controls.maxPolarAngle = v.orbit ? Math.PI / 2 - 0.02 : Math.PI - 0.05;
  if (v.orbit) {
    // Heights in a view are above the ground at the point the camera looks at.
    const lift = terrain.h(v.target[0], -v.target[2]);
    camera.fov = 50;
    camera.position.set(v.pos[0], v.pos[1] + lift, v.pos[2]);
    controls.target.set(v.target[0], v.target[1] + lift, v.target[2]);
  } else {
    // x/y are local metres east/north of the origin; heading is degrees clockwise from north.
    const h = THREE.MathUtils.degToRad(v.heading);
    const p = THREE.MathUtils.degToRad(v.pitch);
    const dir = new THREE.Vector3(Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p));
    camera.fov = 90; // matches the Street View screenshots
    camera.position.set(v.x, terrain.h(v.x, v.y) + EYE_HEIGHT, -v.y);
    controls.target.copy(camera.position).addScaledVector(dir, 12);
  }
  camera.updateProjectionMatrix();
  controls.update();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('active', b.dataset.view === key));
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

async function loadJSON(path) {
  // Always revalidate: the site files are edited by hand and rebuilt often.
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function start() {
  const [site, data, specs] = await Promise.all([
    loadJSON(`${SITE_DIR}/site.json`),
    loadJSON(`${SITE_DIR}/scene.json`),
    loadJSON(`${SITE_DIR}/specs.json`),
  ]);
  const M = createMaterials();
  terrain = makeTerrain(data.terrain);
  const B = new Batcher(terrain);

  buildGround(B, M, data, site);
  if (site.scenery) {
    B.group('site_scenery');
    const module = await import(`../${SITE_DIR}/scenery.js`);
    module.default(B, M, data, site);
  }
  assignFronts(data, specs);
  for (const b of data.buildings) {
    const spec = specs[String(b.id)];
    const surveyed = site.buildingSource === 'city' && !(b.part && !b.height);
    const info = { id: b.id, source: surveyed ? 'Tel Aviv building survey' : 'OpenStreetMap' };
    const label = (spec && spec.label) || b.name;
    if (label) info.label = label;
    if (!terrain.flat) info.floorLevel = +((b.z || 0) + terrain.datum).toFixed(2);
    B.group(`buildings/building_${b.id}`, info);
    // A building is level: it stands at its floor level and its foundation meets the ground.
    B.raise(b.z || 0);
    buildBuilding(B, M, b, spec);
  }
  buildFurniture(B, M, data, specs);
  B.build(scene);

  // Light: the sun for a date and a time on the clock at the site, and the lamps after dark.
  const lighting = createLighting({ renderer, scene, site, lamps: B.lamps || [], terrain });
  const dayInput = document.getElementById('light-day');
  const hourInput = document.getElementById('light-hour');
  const clock = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  const setTime = (hours, day = dayInput.value || DEFAULT_DAY) => {
    const state = lighting.set(day, hours);
    dayInput.value = day;
    hourInput.value = hours;
    document.getElementById('light-clock').textContent = clock(hours);
    document.getElementById('light-note').textContent = lighting.describe();
    return { azimuth: +state.azimuth.toFixed(1), elevation: +state.elevation.toFixed(1) };
  };
  const hoursOf = (text) => {
    const [h, m = 0] = String(text).split(':').map(Number);
    return Number.isFinite(h) ? h + m / 60 : DEFAULT_HOURS;
  };
  setTime(hoursOf(params.get('time') || DEFAULT_HOURS), /^\d{4}-\d{2}-\d{2}$/.test(params.get('date')) ? params.get('date') : DEFAULT_DAY);
  hourInput.addEventListener('input', () => setTime(Number(hourInput.value)));
  dayInput.addEventListener('change', () => dayInput.value && setTime(Number(hourInput.value), dayInput.value));
  document.querySelectorAll('#light-presets button').forEach((button) => {
    button.addEventListener('click', () => {
      const { rise, noon, set } = lighting.state.times;
      const hours = { morning: (rise ?? 6) + 1.5, noon, evening: (set ?? 18) - 0.6, night: 22 }[button.dataset.at];
      setTime(Math.round(hours * 4) / 4);
    });
  });

  // Export: every building, tree and light is its own named object in the file.
  const status = document.getElementById('export-status');
  const run = async (binary) => {
    status.textContent = 'Preparing the file…';
    await new Promise((r) => setTimeout(r, 30)); // let the message paint first
    try {
      const out = await exportGLTF(B, site, binary, terrain);
      const size = binary ? out.byteLength : out.length;
      download(out, `${SITE}.${binary ? 'glb' : 'gltf'}`, binary ? 'model/gltf-binary' : 'model/gltf+json');
      status.textContent = `Saved ${SITE}.${binary ? 'glb' : 'gltf'} (${(size / 1048576).toFixed(1)} MB)`;
    } catch (err) {
      console.error(err);
      status.textContent = `Export failed: ${err.message}`;
    }
  };
  document.getElementById('export-glb').addEventListener('click', () => run(true));
  document.getElementById('export-gltf').addEventListener('click', () => run(false));
  // For scripts and the console: export, jump to a named view, or look from any point.
  window.street3d = {
    exportGLTF: (binary = true) => exportGLTF(B, site, binary, terrain),
    setView,
    /** Light for a time ('21:30' or hours) and, optionally, a date ('2026-06-21') at the site. */
    setTime: (time, day) => setTime(typeof time === 'number' ? time : hoursOf(time), day),
    /** Height of the ground at a point, in local metres east and north of the origin. */
    ground: (x, y) => terrain.h(x, y),
    lookFrom(pos, target, fov = 50) {
      controls.maxPolarAngle = Math.PI - 0.05;
      camera.fov = fov;
      camera.position.set(...pos);
      controls.target.set(...target);
      camera.updateProjectionMatrix();
      controls.update();
    },
  };

  views = site.views;
  document.title = site.title;
  document.getElementById('title').textContent = site.title;
  const bar = document.getElementById('views');
  for (const [key, v] of Object.entries(views)) {
    const btn = document.createElement('button');
    btn.textContent = v.label;
    btn.dataset.view = key;
    btn.addEventListener('click', () => {
      setView(key);
      if (smallScreen.matches) setPanelOpen(false);
    });
    bar.appendChild(btn);
  }
  if (params.get('ui') === '0') panel.style.display = 'none';

  resize();
  setView(params.get('view') || 'overview');
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}

start().catch((err) => {
  console.error(err);
  document.getElementById('error').textContent = `Could not load the scene: ${err.message}`;
});
