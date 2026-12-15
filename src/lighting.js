import * as THREE from 'three';
import { sunPosition, momentAt, sunTimes, compassPoint } from './sun.js';

// Light for any date and time: the sun where it really stands over the site, a sky that
// follows it, and after dark the street lamps, lit windows and shop signs.
//
// The street lamps are not light sources of their own (there are over a hundred). Their
// light is painted once into a map of the site, seen from above, and every material adds
// what the map holds at its place, fading with height above the ground.

/** Sky colours at the zenith and the horizon, by the sun's elevation in degrees. */
const SKY = [
  [-18, '#070b16', '#1c2436'],
  [-6, '#1b2a4d', '#57506e'],
  [-1, '#4a6699', '#e0a078'],
  [6, '#86a6cc', '#e6d2ba'],
  [25, '#9db8d6', '#c7d3df'],
];

const ramp = (from, to, x) => THREE.MathUtils.smoothstep(x, from, to);

function skyAt(elevation) {
  const found = SKY.findIndex((stop) => stop[0] >= elevation);
  const i = Math.max(1, found < 0 ? SKY.length - 1 : found);
  const [a, b] = [SKY[i - 1], SKY[i]];
  const t = THREE.MathUtils.clamp((elevation - a[0]) / (b[0] - a[0]), 0, 1);
  return {
    zenith: new THREE.Color(a[1]).lerp(new THREE.Color(b[1]), t),
    horizon: new THREE.Color(a[2]).lerp(new THREE.Color(b[2]), t),
  };
}

/** Simple sky gradient used for reflections in the glass and for ambient light. */
function skyEnvironment(renderer) {
  const c = document.createElement('canvas');
  // PMREM derives its cube size from the image width, so keep this a proper 2:1 panorama.
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#9fb6cf');
  g.addColorStop(0.45, '#dde6ee');
  g.addColorStop(0.5, '#e9eef2');
  g.addColorStop(0.53, '#8e8a7d');
  g.addColorStop(1, '#6f6c62');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return env;
}

/** The dome of the sky: a gradient from the horizon up, brighter towards the sun. */
function skyDome() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunGlow: { value: new THREE.Color() },
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 sky = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
        float near = max(dot(d, sunDir), 0.0);
        sky += sunGlow * (pow(near, 6.0) * 0.35 + pow(near, 600.0) * 3.0);
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), material);
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  return dome;
}

/**
 * The light of all the street lamps as a map of the site from above: red holds the light
 * reaching the ground, green the height of the ground there.
 */
function lampMap(lamps, terrain, extent) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  const px = (v) => ((v + extent) / (2 * extent)) * size;
  const pool = (x, y, reach, power) => {
    const r = (reach / (2 * extent)) * size;
    const g = ctx.createRadialGradient(px(x), px(y), 0, px(x), px(y), r);
    g.addColorStop(0, `rgba(255,255,255,${power})`);
    g.addColorStop(0.3, `rgba(255,255,255,${power * 0.5})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px(x) - r, px(y) - r, r * 2, r * 2);
  };
  for (const lamp of lamps) {
    // The head hangs out to the side of a single-headed post; see lampPost.
    if (lamp.heads >= 2) pool(lamp.x, lamp.y, 19, 0.85);
    else pool(lamp.x + 1.1, lamp.y, 16, 0.8);
  }
  const img = ctx.getImageData(0, 0, size, size);
  const heights = new Float32Array(size * size);
  let low = Infinity;
  let high = -Infinity;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const h = terrain.h(((i + 0.5) / size) * 2 * extent - extent, ((j + 0.5) / size) * 2 * extent - extent);
      heights[j * size + i] = h;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  const range = Math.max(0.01, high - low);
  for (let k = 0; k < size * size; k++) {
    img.data[k * 4 + 1] = Math.round(((heights[k] - low) / range) * 255);
    img.data[k * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(new Uint8Array(img.data.buffer), size, size, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, low, range };
}

export function createLighting({ renderer, scene, site, lamps, terrain }) {
  const { lat, lon } = site.origin;
  const timeZone = site.timeZone || `Etc/GMT${lon >= 0 ? '-' : '+'}${Math.round(Math.abs(lon) / 15)}`;

  scene.environment = skyEnvironment(renderer);
  const hemi = new THREE.HemisphereLight('#e4edf5', '#8d8878', 0.75);
  const sun = new THREE.DirectionalLight('#fff1dc', 1.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  Object.assign(sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 700 });
  const moon = new THREE.DirectionalLight('#93a8cf', 0);
  moon.position.set(60, 120, -40);
  const dome = skyDome();
  scene.add(hemi, sun, moon, dome);
  scene.fog = new THREE.Fog('#c7d3df', 220, 620);
  scene.background = new THREE.Color('#c7d3df');

  const extent = (site.radius || 175) + 60;
  const map = lampMap(lamps, terrain, extent);
  const lampUniforms = {
    lampMap: { value: map.texture },
    lampBox: { value: new THREE.Vector4(extent, map.low, map.range, 0) }, // half size, lowest ground, height range, strength
    lampColor: { value: new THREE.Color('#ffcf8f') },
  };
  const addLampLight = (shader) => {
    Object.assign(shader.uniforms, lampUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvLampPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D lampMap; uniform vec4 lampBox; uniform vec3 lampColor; varying vec3 vLampPos;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (lampBox.w > 0.0) {
          vec4 lampTexel = texture2D(lampMap, vec2(vLampPos.x, -vLampPos.z) / (2.0 * lampBox.x) + 0.5);
          float above = max(0.0, vLampPos.y - (lampBox.y + lampTexel.g * lampBox.z));
          totalEmissiveRadiance += diffuseColor.rgb * lampColor * (lampTexel.r * lampBox.w / (1.0 + above * above * 0.02));
        }`,
      );
  };

  // Everything that shines after dark carries its strength in userData.glow.
  const glowing = new Set();
  scene.traverse((object) => {
    for (const material of [].concat(object.material || [])) {
      if (!material.isMeshStandardMaterial) continue;
      if (!material.onBeforeCompile.lamp) {
        material.onBeforeCompile = addLampLight;
        material.onBeforeCompile.lamp = true;
        material.needsUpdate = true;
      }
      if (material.userData.glow) glowing.add(material);
    }
  });

  const state = { day: '', hours: 0, azimuth: 0, elevation: 0, times: null };

  function set(day, hours) {
    const { azimuth, elevation } = sunPosition(momentAt(day, hours, timeZone), lat, lon);
    if (day !== state.day) state.times = sunTimes(day, lat, lon, timeZone);
    Object.assign(state, { day, hours, azimuth, elevation });

    const az = THREE.MathUtils.degToRad(azimuth);
    const el = THREE.MathUtils.degToRad(Math.max(elevation, 1.5)); // kept just above the ground so shadows stay finite
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    const daylight = ramp(-6, 8, elevation);
    const direct = ramp(-0.5, 10, elevation);
    const dark = 1 - ramp(-5, 0.5, elevation);

    sun.position.copy(dir).multiplyScalar(330);
    sun.intensity = 1.7 * direct;
    sun.color.set('#ff9a57').lerp(new THREE.Color('#fff1dc'), ramp(0, 20, elevation));
    sun.castShadow = direct > 0.02;
    moon.intensity = 0.3 * (1 - daylight);
    hemi.intensity = 0.17 + 0.58 * daylight;
    hemi.color.set('#26324d').lerp(new THREE.Color('#e4edf5'), daylight);
    hemi.groundColor.set('#15171c').lerp(new THREE.Color('#8d8878'), daylight);
    scene.environmentIntensity = 0.04 + 0.51 * daylight;

    const sky = skyAt(elevation);
    dome.material.uniforms.zenith.value.copy(sky.zenith);
    dome.material.uniforms.horizon.value.copy(sky.horizon);
    dome.material.uniforms.sunDir.value.copy(dir);
    dome.material.uniforms.sunGlow.value.copy(sun.color).multiplyScalar(ramp(-4, 3, elevation));
    scene.fog.color.copy(sky.horizon);
    scene.background.copy(sky.horizon);

    lampUniforms.lampBox.value.w = 1.15 * dark;
    for (const material of glowing) material.emissiveIntensity = material.userData.glow * dark;
    return state;
  }

  /** One line for the panel: where the sun is, in words. */
  function describe() {
    const e = Math.round(state.elevation);
    if (e < -6) return 'Night: street lamps and windows are lit';
    if (e < 0) return `Dusk: the sun is ${-e}° below the horizon`;
    return `Sun ${e}° above the horizon, in the ${compassPoint(state.azimuth)}`;
  }

  return { set, describe, state };
}
