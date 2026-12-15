import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

/**
 * Lay the batched geometry out as named objects and write it as glTF.
 * Returns an ArrayBuffer for binary (.glb) or a JSON string for .gltf.
 *
 * The file uses the viewer's axes, which are also glTF's: metres, +Y up, +X east, -Z north.
 */
export async function exportGLTF(batcher, site, binary, terrain = null) {
  // The viewer tiles its textures with a texture transform. Plain UVs are understood
  // everywhere, so the export bakes the tiling into the UVs and uses untransformed copies.
  const copies = new Map();
  // Lamps, lit windows and shop signs shine only in the viewer's night mode. The file holds
  // the model as it is by day, so those materials are written without their glow; they keep
  // their own names (glassLit_1, lamp, ...) for anyone who wants to light them again.
  const prepare = (material, geometry) => {
    const map = material.map;
    const tiled = map && (map.repeat.x !== 1 || map.repeat.y !== 1);
    if (!tiled && !material.userData.glow) return material;
    if (tiled) {
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * map.repeat.x, uv.getY(i) * map.repeat.y);
    }
    if (!copies.has(material)) {
      const copy = material.clone();
      if (tiled) {
        copy.map = map.clone();
        copy.map.repeat.set(1, 1);
      }
      if (material.userData.glow) {
        copy.emissive.set('#000000');
        copy.emissiveMap = null;
        copy.emissiveIntensity = 1;
      }
      copies.set(material, copy);
    }
    return copies.get(material);
  };

  const root = batcher.buildGrouped(site.title, prepare);
  root.userData = {
    origin: site.origin,
    units: 'metres',
    axes: '+X east, +Y up, -Z north, measured from the origin',
  };
  if (terrain && !terrain.flat) {
    root.userData.groundAtOrigin = `Y = 0 is the ground at the origin, ${terrain.datum} m above sea level`;
    root.userData.terrainSource = terrain.source;
  }
  const result = await new GLTFExporter().parseAsync(root, { binary });

  root.traverse((o) => o.geometry && o.geometry.dispose());
  for (const [material, copy] of copies) {
    if (copy.map && copy.map !== material.map) copy.map.dispose();
    copy.dispose();
  }
  return binary ? result : JSON.stringify(result);
}

export function download(data, filename, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
