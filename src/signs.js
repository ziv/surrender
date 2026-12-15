import * as THREE from 'three';

// Sign faces, painted on canvases. Traffic signs are drawn from their standard shapes;
// name signs carry lettering only. No image of a real sign or logo is used.

const FONT = '"Arial Hebrew", "Helvetica Neue", Arial, sans-serif';
const cache = new Map();

function face(key, w, h, draw) {
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0, name: `sign_${key.replace(/[^\w]+/g, '_').slice(0, 40)}` });
  cache.set(key, material);
  return material;
}

/** Text in the largest size that fits the given width. */
function fitText(ctx, text, x, y, maxWidth, size, weight = 'bold') {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${FONT}`;
    px -= 2;
  } while (ctx.measureText(text).width > maxWidth && px > 10);
  ctx.fillText(text, x, y);
}

function arrowHead(ctx, x, y, dx, dy, size) {
  ctx.beginPath();
  ctx.moveTo(x + dx * size, y + dy * size);
  ctx.lineTo(x - dy * size * 0.75, y + dx * size * 0.75);
  ctx.lineTo(x + dy * size * 0.75, y - dx * size * 0.75);
  ctx.closePath();
  ctx.fill();
}

/** White disc in a red ring with a black arrow struck through: the turn that is not allowed. */
function prohibition(turn) {
  return (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#f4f3ef';
    ctx.beginPath();
    ctx.arc(c, c, w * 0.39, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = '#17181a';
    ctx.lineWidth = w * 0.085;
    ctx.lineJoin = 'round';
    const k = turn === 'noRight' ? -1 : 1; // mirror for the right turn
    const X = (v) => c + k * (v - 0.5) * w;
    ctx.beginPath();
    if (turn === 'noU') {
      ctx.moveTo(X(0.63), w * 0.74);
      ctx.lineTo(X(0.63), w * 0.46);
      ctx.arc(X(0.5), w * 0.46, w * 0.13, 0, Math.PI, true);
      ctx.lineTo(X(0.37), w * 0.56);
      ctx.stroke();
      arrowHead(ctx, X(0.37), w * 0.56, 0, 1, w * 0.12);
    } else {
      ctx.moveTo(X(0.62), w * 0.76);
      ctx.lineTo(X(0.62), w * 0.45);
      ctx.lineTo(X(0.42), w * 0.45);
      ctx.stroke();
      arrowHead(ctx, X(0.42), w * 0.45, -k, 0, w * 0.12);
    }
    ctx.strokeStyle = '#c8102e';
    ctx.lineWidth = w * 0.075;
    ctx.beginPath();
    ctx.moveTo(c - w * 0.27, c - w * 0.27);
    ctx.lineTo(c + w * 0.27, c + w * 0.27);
    ctx.stroke();
  };
}

const PICTURES = {
  noEntry(ctx, w) {
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#f4f3ef';
    ctx.fillRect(w * 0.2, w * 0.42, w * 0.6, w * 0.16);
  },
  noLeft: prohibition('noLeft'),
  noRight: prohibition('noRight'),
  noU: prohibition('noU'),
  busStop(ctx, w, h) {
    ctx.fillStyle = '#f2c300';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#17181a';
    ctx.beginPath();
    ctx.roundRect(w * 0.2, h * 0.24, w * 0.6, h * 0.42, w * 0.06);
    ctx.fill();
    ctx.fillStyle = '#f2c300';
    ctx.fillRect(w * 0.26, h * 0.3, w * 0.48, h * 0.16);
    ctx.fillStyle = '#17181a';
    for (const x of [0.32, 0.68]) {
      ctx.beginPath();
      ctx.arc(w * x, h * 0.68, w * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
  },
};

/** Size in metres and shape of each kind of plate. */
export const PLATES = {
  noEntry: { w: 0.6, h: 0.6, round: true },
  noLeft: { w: 0.6, h: 0.6, round: true },
  noRight: { w: 0.6, h: 0.6, round: true },
  noU: { w: 0.6, h: 0.6, round: true },
  busStop: { w: 0.5, h: 0.62 },
  loading: { w: 0.55, h: 0.8 },
  street: { w: 1.05, h: 0.34, flag: true },
  tourist: { w: 1.25, h: 0.32, flag: true },
};

/** Material for the face of a traffic or name sign. */
export function plateFace(plate) {
  const { type, text = '', en = '' } = plate;
  if (PICTURES[type]) return face(type, 128, type === 'busStop' ? 160 : 128, PICTURES[type]);
  if (type === 'loading') {
    // The wording the city records for the sign, set small on a white panel.
    return face(`loading|${text}`, 220, 320, (ctx, w, h) => {
      ctx.fillStyle = '#1f4f9a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f4f3ef';
      ctx.fillRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#17181a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = text.split('\n');
      lines.forEach((line, i) => fitText(ctx, line, w / 2, 40 + (i * (h - 80)) / Math.max(1, lines.length - 1), w - 36, 24));
    });
  }
  const colour = type === 'tourist' ? '#6b4a2b' : '#1f4f9a';
  return face(`${type}|${text}|${en}|${plate.arrow || ''}`, 512, type === 'tourist' ? 132 : 166, (ctx, w, h) => {
    ctx.fillStyle = '#f4f3ef';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = colour;
    ctx.fillRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#f4f3ef';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const room = plate.arrow ? w - 150 : w - 40;
    const cx = plate.arrow === 'right' ? (w - 110) / 2 : plate.arrow === 'left' ? (w + 110) / 2 : w / 2;
    fitText(ctx, text, cx, h * (en ? 0.38 : 0.5), room, h * 0.42);
    if (en) fitText(ctx, en, cx, h * 0.76, room, h * 0.22, 'normal');
    if (plate.arrow) {
      const k = plate.arrow === 'right' ? 1 : -1;
      const x = k > 0 ? w - 70 : 70;
      ctx.fillRect(x - 34, h / 2 - 7, 68, 14);
      arrowHead(ctx, x + k * 22, h / 2, k, 0, 26);
    }
  });
}

/**
 * A shop's name on its sign: lettering in the sign's two colours. `height` is the plate's
 * height in metres, `maxWidth` the room there is for it. Returns the material and the
 * width the plate should have.
 */
export function nameSign(text, fg, bg, height, maxWidth, minWidth = 1.4) {
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = `bold 84px ${FONT}`;
  const natural = ((probe.measureText(text).width + 70) / 128) * height;
  const width = Math.max(Math.min(minWidth, maxWidth), Math.min(maxWidth, natural));
  const px = Math.max(64, Math.round((128 * width) / height));
  const material = face(`name|${text}|${fg}|${bg}|${px}`, px, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitText(ctx, text, w / 2, h / 2 + 4, w - 36, 84);
  });
  // Shop signs are lit after dark: the face shines with its own picture.
  if (!material.userData.glow) {
    material.emissive.set('#ffffff');
    material.emissiveMap = material.map;
    material.emissiveIntensity = 0;
    material.userData.glow = 0.6;
  }
  return { material, width };
}
