// Pixel art, drawn in code. People are one of three blank bodies painted with an outfit
// (shirt, sleeves, trousers or shorts, shoes, hair, hat, glasses), so a new townsperson is one line.
import { THREE, mulberry, pick } from './core.js';

const PUR = [0.28, 0.2, 0.42];
const EYE = [0.14, 0.1, 0.12];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dark = (c) => mix(c, PUR, 0.38);
export const light = (c) => mix(c, [1, 0.97, 0.9], 0.28);
export const css = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  // the sprite makers read pixels back over and over: keep these canvases in plain memory
  c.getContext('2d', { willReadFrequently: true });
  return c;
}

/** a dark one-pixel outline round everything drawn */
export function outline(c) {
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  const d = g.getImageData(0, 0, w, h);
  const a = d.data, src = new Uint8ClampedArray(a);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] > 128) continue;
      const on = (xx, yy) => xx >= 0 && yy >= 0 && xx < w && yy < h && src[(yy * w + xx) * 4 + 3] > 128;
      if (on(x + 1, y) || on(x - 1, y) || on(x, y + 1) || on(x, y - 1)) {
        a[i] = 30; a[i + 1] = 22; a[i + 2] = 44; a[i + 3] = 255;
      }
    }
  }
  g.putImageData(d, 0, 0);
  return c;
}

export function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Scale2x (EPX): doubles pixel art, rounding off its diagonals instead of just making the blocks bigger */
export function scale2x(src) {
  const w = src.width, h = src.height, sg = src.getContext('2d');
  const a = new Uint32Array(sg.getImageData(0, 0, w, h).data.buffer);
  const out = canvas(w * 2, h * 2), og = out.getContext('2d'), od = og.createImageData(w * 2, h * 2), o = new Uint32Array(od.data.buffer);
  const at = (x, y) => a[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const P = a[y * w + x], A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
    const i = y * 2 * w * 2 + x * 2;
    o[i] = C === A && C !== D && A !== B ? A : P;
    o[i + 1] = A === B && A !== C && B !== D ? B : P;
    o[i + w * 2] = D === C && D !== B && C !== A ? C : P;
    o[i + w * 2 + 1] = B === D && B !== A && D !== C ? D : P;
  }
  og.putImageData(od, 0, 0);
  return out;
}
const cache = new Map();
/** every texture is made at the render resolution: art drawn at 10 cm a pixel is doubled, plants are drawn at full detail */
function cached(key, make) {
  let t = cache.get(key);
  if (!t) {
    const c = make();
    t = tex(c.native ? c : scale2x(c));
    cache.set(key, t);
  }
  return t;
}
const hi = (c) => { c.native = true; return c; };

// --- people --------------------------------------------------------------------------------------
const SKIN = [[0.98, 0.84, 0.7], [0.93, 0.73, 0.56], [0.8, 0.57, 0.4], [0.62, 0.42, 0.28], [0.44, 0.29, 0.2]];
const HAIR = [[0.13, 0.1, 0.1], [0.38, 0.24, 0.15], [0.9, 0.76, 0.42], [0.68, 0.32, 0.15], [0.74, 0.74, 0.78], [0.95, 0.95, 0.95]];
const SHIRT = [[0.95, 0.95, 0.93], [0.85, 0.25, 0.25], [0.25, 0.55, 0.85], [0.98, 0.75, 0.2], [0.45, 0.75, 0.45], [0.95, 0.55, 0.7],
  [0.55, 0.4, 0.75], [0.2, 0.65, 0.65], [0.95, 0.6, 0.3], [0.3, 0.3, 0.35], [0.6, 0.8, 0.95], [0.9, 0.85, 0.55]];
const PANTS = [[0.78, 0.7, 0.52], [0.32, 0.42, 0.62], [0.2, 0.22, 0.3], [0.92, 0.92, 0.9], [0.45, 0.5, 0.32], [0.8, 0.3, 0.3], [0.3, 0.55, 0.75]];
const SHOES = [[0.95, 0.95, 0.95], [0.25, 0.2, 0.18], [0.5, 0.35, 0.25], [0.9, 0.3, 0.3], [0.15, 0.15, 0.2]];
const HATC = [[0.85, 0.25, 0.25], [0.95, 0.95, 0.95], [0.25, 0.35, 0.6], [0.88, 0.78, 0.5], [0.3, 0.55, 0.35]];

/** a random townsperson, the same every time for the same seed: tourists, beachgoers, locals, workers, office staff, retirees */
const LOUD = [[0.95, 0.35, 0.3], [0.2, 0.7, 0.65], [0.98, 0.7, 0.2], [0.55, 0.45, 0.85], [0.3, 0.6, 0.9], [0.95, 0.5, 0.65], [0.45, 0.78, 0.4]];
const SWIM = [[0.9, 0.3, 0.3], [0.3, 0.6, 0.85], [0.35, 0.75, 0.45], [0.98, 0.72, 0.25], [0.95, 0.5, 0.7], [0.2, 0.25, 0.4]];
export function outfit(seed) {
  const r = mulberry(seed * 9973 + 17);
  const roll = r();
  const body = roll < 0.45 ? 'm' : roll < 0.82 ? 'f' : 'big';
  const fem = body === 'f';
  const kind = pick(['tourist', 'tourist', 'beach', 'beach', 'local', 'local', 'local', 'worker', 'office', 'retiree', 'retiree'], r);
  const o = {
    id: 'o' + seed, body, skin: pick(SKIN, r), hc: pick(HAIR.slice(0, 4), r),
    hair: pick(fem ? ['long', 'long', 'bob', 'pony', 'bun', 'afro'] : ['short', 'short', 'buzz', 'bald', 'afro'], r),
    top: 'tee', shirt: pick(SHIRT, r), pants: pick(PANTS, r), shorts: r() < 0.5, shoes: pick(SHOES, r),
    hat: '', hatC: pick(HATC, r), glasses: false, shades: false, beard: !fem && r() < 0.22, moustache: false, pat: null,
  };
  if (kind === 'tourist') {
    o.top = r() < 0.6 ? 'hawaii' : 'tee'; o.shirt = pick(LOUD, r); o.pat = o.top === 'hawaii' ? pick(SHIRT, r) : null;
    o.shorts = true; o.pants = pick([[0.85, 0.78, 0.6], [0.92, 0.92, 0.9], [0.45, 0.55, 0.7]], r);
    o.hat = pick(['straw', 'straw', 'bucket', 'cap', ''], r); o.hatC = pick([[0.9, 0.8, 0.52], [0.95, 0.95, 0.92], [0.88, 0.7, 0.45]], r);
    o.band = pick(LOUD, r); o.shades = r() < 0.4;
  } else if (kind === 'beach') {
    o.top = fem ? 'tank' : r() < 0.7 ? 'shirtless' : 'tank'; o.shirt = pick(SWIM, r);
    o.shorts = true; o.skirt = false; o.pants = pick(SWIM, r); o.shoes = pick([[0.95, 0.4, 0.3], [0.3, 0.5, 0.85], [0.95, 0.85, 0.3]], r);
    o.hat = r() < 0.3 ? 'visor' : ''; o.hatC = pick(LOUD, r); o.shades = r() < 0.5;
    if (r() < 0.3) o.hc = HAIR[2];
  } else if (kind === 'local') {
    o.top = pick(['tee', 'tee', 'tank', 'long', 'polo'], r);
    o.hat = pick(['cap', 'cap', '', '', 'beanie', 'cowboy'], r);
  } else if (kind === 'worker') {
    o.top = 'tee'; o.shirt = pick([[0.95, 0.55, 0.2], [0.98, 0.8, 0.25], [0.3, 0.55, 0.45], [0.35, 0.45, 0.65]], r);
    o.shorts = false; o.pants = [0.32, 0.42, 0.62]; o.shoes = [0.45, 0.32, 0.22];
    o.hat = r() < 0.6 ? 'hardhat' : 'cap'; o.hatC = o.hat === 'hardhat' ? [0.98, 0.78, 0.2] : pick(HATC, r);
    o.moustache = !fem && r() < 0.3;
  } else if (kind === 'office') {
    o.top = 'office'; o.shirt = pick([[0.95, 0.95, 0.95], [0.75, 0.85, 0.95], [0.95, 0.88, 0.88]], r);
    o.tie = pick([[0.8, 0.15, 0.15], [0.2, 0.3, 0.6], [0.3, 0.5, 0.35]], r);
    o.shorts = fem && r() < 0.5; o.pants = pick([[0.2, 0.22, 0.3], [0.35, 0.35, 0.4], [0.45, 0.4, 0.35]], r); o.shoes = [0.15, 0.13, 0.15];
    o.glasses = r() < 0.4; o.beard = false;
  } else {
    o.top = pick(['polo', 'hawaii', 'long'], r); o.shirt = pick([[0.6, 0.8, 0.95], [0.95, 0.9, 0.75], [0.75, 0.6, 0.85], [0.6, 0.85, 0.65]], r);
    o.pat = o.top === 'hawaii' ? pick(SHIRT, r) : null;
    o.hc = pick([HAIR[4], HAIR[5]], r); o.hair = fem ? pick(['bob', 'bun', 'afro'], r) : pick(['bald', 'short', 'buzz'], r);
    o.pants = pick([[0.85, 0.78, 0.6], [0.92, 0.92, 0.9], [0.55, 0.5, 0.45]], r); o.shorts = r() < 0.4; o.shoes = [0.95, 0.95, 0.95];
    o.hat = pick(['straw', 'bucket', 'visor', '', 'cowboy'], r); o.hatC = pick([[0.9, 0.8, 0.52], [0.95, 0.95, 0.92], [0.55, 0.6, 0.45]], r);
    o.glasses = r() < 0.6; o.moustache = !fem && !o.beard && r() < 0.4;
  }
  if (o.hair === 'afro' && o.hc[0] > 0.7) o.hc = HAIR[0]; // white afros read as helmets
  if (o.hair === 'afro' && o.hat && o.hat !== 'visor') o.hair = fem ? 'bob' : 'short';
  return o;
}
export function copOutfit(seed) {
  const r = mulberry(seed * 31 + 5);
  return {
    id: 'cop' + (seed % 6), body: r() < 0.7 ? 'm' : 'f', skin: pick(SKIN, r), hc: pick(HAIR, r), hair: 'short',
    shirt: [0.22, 0.32, 0.55], sleeves: 'short', pants: [0.14, 0.18, 0.3], shorts: false, shoes: [0.1, 0.1, 0.12],
    hat: 'police', hatC: [0.14, 0.18, 0.3], glasses: r() < 0.3, beard: false, pat: null,
  };
}
export const PLAYER = {
  id: 'player', body: 'm', skin: [0.86, 0.64, 0.47], hc: [0.36, 0.22, 0.14], hair: 'short',
  shirt: [0.2, 0.66, 0.66], sleeves: 'short', pants: [0.8, 0.72, 0.52], shorts: true, shoes: [0.96, 0.96, 0.96],
  hat: 'cap', hatC: [0.86, 0.24, 0.22], glasses: false, beard: false, pat: null,
};
export const DALE = {
  id: 'dale', body: 'big', skin: [0.95, 0.74, 0.6], hc: [0.8, 0.8, 0.82], hair: 'bald',
  shirt: [0.88, 0.3, 0.25], sleeves: 'short', pants: [0.8, 0.74, 0.58], shorts: true, shoes: [0.5, 0.35, 0.25],
  hat: 'straw', hatC: [0.9, 0.8, 0.52], glasses: true, beard: true, pat: [0.98, 0.85, 0.3],
};
export const WENDELL = {
  id: 'wendell', body: 'm', skin: [0.98, 0.84, 0.72], hc: [0.75, 0.42, 0.2], hair: 'bald',
  shirt: [0.97, 0.97, 0.95], sleeves: 'none', pants: [0.32, 0.42, 0.62], shorts: false, shoes: [0.25, 0.2, 0.18],
  hat: '', hatC: [0, 0, 0], glasses: true, beard: true, pat: null,
};

function gunArm(R, sx, sy, dx, dy, o, weapon) {
  const glen = { fist: 1, pistol: 3, smg: 5, shotgun: 7 }[weapon] ?? 3;
  const armLen = 4;
  for (let i = 0; i < armLen + glen; i++) {
    const x = Math.round(sx + dx * i), y = Math.round(sy + dy * i);
    let c;
    if (i < 2) c = o.sleeves === 'none' ? o.skin : o.shirt;
    else if (i < armLen) c = o.skin;
    else if (weapon === 'fist') c = o.skin;
    else if (weapon === 'shotgun' && i === armLen) c = [0.5, 0.32, 0.2];
    else c = [0.22, 0.22, 0.27];
    R(x, y, 1, 1, c);
    R(x, y + 1, 1, 1, dark(c));
  }
}

/** person canvas size, and where the 20×26 figure box sits inside it (feet on the bottom row) */
export const PW = 36, PH = 30, POX = 8, POY = 4;
/** people are shown at 0.8 of their drawn size (about 1.85 m tall), at one texture pixel to a screen pixel */
export const PSCALE = 0.8, PWT = Math.round(PW * 2 * PSCALE), PHT = Math.round(PH * 2 * PSCALE), DWT = Math.round(26 * 2 * PSCALE), DHT = Math.round(20 * 2 * PSCALE);
function shrink(src, w, h) {
  const c = canvas(w, h), g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, w, h);
  return c;
}
/** dir: 0 facing the camera, 1 right, 2 away, 3 left, 4 front-right, 5 back-right, 6 front-left, 7 back-left.
 *  frame: walk frame 0–3. aim: 0–15 or -1.
 *  Layout on the 20×26 canvas: hat 1–3, head 4–9, neck 10, torso 11–17, legs 18–23, shoes 24–25. */
function drawPerson(o, dir, frame, aim, weapon) {
  // the figure is drawn in a 20×26 box, inside a bigger canvas so an outstretched gun never runs off the edge
  const c = canvas(PW, PH), g = c.getContext('2d');
  g.translate(POX, POY);
  const R = (x, y, w, h, col) => { if (w <= 0 || h <= 0) return; g.fillStyle = css(col); g.fillRect(x, y, w, h); };
  const P = (x, y, col) => R(x, y, 1, 1, col);
  const flip = dir === 3 || dir === 6 || dir === 7, d = dir === 3 ? 1 : dir === 6 ? 4 : dir === 7 ? 5 : dir;
  const front = d === 0 || d === 4, back = d === 2 || d === 5, tq = d >= 4;
  const cx = 10, big = o.body === 'big', fem = o.body === 'f';
  const top = o.top ?? (o.sleeves === 'none' ? 'tank' : o.sleeves === 'long' ? 'long' : 'tee');
  const bare = top === 'shirtless';
  const skirt = fem && o.shorts && o.skirt !== false;
  const skin = o.skin, sl3 = [light(skin), skin, dark(skin)], hc = o.hc, bald = o.hair === 'bald';
  const shirt = bare ? skin : o.shirt;
  const S3 = (k) => [light(k), k, dark(k)];
  const aiming = aim >= 0;
  let adx = 0, ady = 0;
  if (aiming) {
    const an = (aim * Math.PI) / 8;
    adx = Math.cos(an); ady = -Math.sin(an);
    if (flip) adx = -adx;
  }
  // a run of pixels in three tones: lit edge on the left, shade on the right
  const band = (x, y, w, k, litL = 1, shR = 1) => {
    const [a, b, z] = S3(k);
    R(x, y, w, 1, b);
    if (w > 2) { R(x, y, litL, 1, a); R(x + w - shR, y, shR, 1, z); } else R(x + w - 1, y, 1, 1, z);
  };
  const sw = d === 1 ? (big ? 8 : fem ? 5 : 6) : big ? 12 : fem ? 8 : 10;
  const sl = d === 1 ? cx - 3 : cx - sw / 2;
  const sx = d === 1 ? cx : adx >= 0 ? sl + sw : sl - 1, sy = 12;
  if (aiming && back) gunArm(R, sx, sy, adx, ady, o, weapon);

  const pantsAt = (y) => (skirt ? (y >= 21 ? skin : o.pants) : o.shorts && y >= 21 ? skin : o.pants);
  const shoes = (x, w, y, shade) => {
    const k = o.shoes;
    R(x, y, w, 1, shade ? dark(k) : k); P(x, y, shade ? k : light(k));
    R(x, y + 1, w, 1, dark(dark(k)));
  };

  if (d !== 1) {
    // --- legs: two blocks with a shaded seam, the stepping foot lifted a pixel ---
    const lw = big ? 5 : fem ? 3 : 4, lx = cx - lw, rx = cx;
    const liftL = frame === 1 ? 1 : 0, liftR = frame === 3 ? 1 : 0;
    const sL = tq ? [0, 1, 0, -1][frame] : 0;
    for (let y = 18; y < 24; y++) {
      if (y < 24 - liftL) band(lx + (y > 19 ? sL : 0), y, lw, pantsAt(y), 1, 1);
      if (y < 24 - liftR) band(rx - (y > 19 ? sL : 0), y, lw, dark(pantsAt(y)), 0, 1);
    }
    shoes(lx + sL - (front ? 1 : 0), lw + 1, 24 - liftL, false);
    shoes(rx - sL, lw + 1, 24 - liftR, true);
    if (o.shorts && !skirt) { R(lx, 20, lw, 1, dark(o.pants)); R(rx, 20, lw, 1, dark(dark(o.pants))); }
    // --- torso ---
    const rows = big ? [12, 12, 12, 12, 12, 12, 12] : fem ? [8, 8, 8, 6, 6, 8, 8] : [10, 10, 10, 10, 9, 9, 9];
    rows.forEach((w, i) => {
      const y = 11 + i, x0 = cx - Math.ceil(w / 2);
      band(x0, y, w, shirt, 1, tq ? 3 : 2);
      if (i === 0 && !bare) R(x0 + 1, y, w - 2, 1, light(shirt));
    });
    const hip = rows[6], hx0 = cx - Math.ceil(hip / 2);
    if (skirt) { band(cx - 5, 17, 10, o.pants, 1, 2); band(cx - 5, 18, 10, o.pants, 1, 2); band(cx - 5, 19, 10, o.pants, 1, 2); R(cx - 5, 20, 10, 1, dark(o.pants)); }
    else { R(hx0, 17, hip, 1, dark(o.pants)); if (!bare && top !== 'tank') P(cx - 1, 17, [0.85, 0.75, 0.4]); }
    if (bare) { P(cx - 2, 13, dark(skin)); P(cx + 1, 13, dark(skin)); R(cx - 1, 15, 2, 1, dark(skin)); }
    if (o.pat && !bare) {
      const spots = [[-3, 12], [1, 12], [-1, 13], [3, 14], [-4, 15], [0, 15], [2, 16], [-2, 16], [4, 12]];
      for (const [px, py] of spots) if (Math.abs(px + 0.5) < rows[py - 11] / 2 - 0.5) { P(cx + px, py, o.pat); P(cx + px + 1, py, light(o.pat)); }
    }
    if (front && !bare) {
      if (o.hat === 'police') { P(cx - 3, 13, [0.95, 0.8, 0.3]); R(cx - 1, 12, 2, 4, [0.08, 0.08, 0.12]); P(cx + 2, 12, light(shirt)); }
      else if (top === 'office') { R(cx - 1, 11, 2, 1, [0.95, 0.95, 0.95]); R(cx - 1, 12, 2, 4, o.tie ?? [0.8, 0.15, 0.15]); P(cx - 1, 16, dark(o.tie ?? [0.8, 0.15, 0.15])); }
      else if (top === 'hawaii' || top === 'polo') { P(cx - 2, 11, light(shirt)); P(cx + 1, 11, light(shirt)); P(cx - 1, 11, skin); P(cx, 11, sl3[2]); for (let y = 12; y < 17; y += 2) P(cx, y, dark(shirt)); }
      else if (top === 'tank') { const w = rows[0], x0 = cx - Math.ceil(w / 2); R(x0, 11, 2, 1, skin); R(x0 + w - 2, 11, 2, 1, sl3[2]); R(cx - 2, 11, 4, 1, skin); }
      else { P(cx - 1, 11, skin); P(cx, 11, sl3[2]); }
    }
    // --- arms: square shoulders, a sleeve, a hand; they swing a pixel against the legs ---
    const arm = (ax, left, dy) => {
      for (let y = 11; y < 18; y++) {
        const sleeve = !bare && (top === 'long' || top === 'office' || ((top === 'tee' || top === 'hawaii' || top === 'polo') && y < 14));
        const k = sleeve ? shirt : skin;
        R(ax, y + dy, 2, 1, left ? k : dark(k));
        P(left ? ax : ax + 1, y + dy, left ? light(k) : dark(dark(k)));
      }
      R(ax, 18 + dy, 2, 1, left ? skin : sl3[2]);
    };
    if (!(aiming && adx < 0)) arm(sl - 2, true, frame === 3 ? -1 : 0);
    if (!(aiming && adx >= 0)) arm(sl + sw - (tq ? 1 : 0), false, frame === 1 ? -1 : 0);
    // --- head: a big square head with hair framing it ---
    const hx = cx - 4 + (d === 4 ? 1 : d === 5 ? 1 : 0);
    headFront(R, P, o, hx, d, front, tq, sl3);
    drawHat(R, P, o, hx, d);
  } else {
    // --- side view, facing right ---
    const st = [0, 1, 0, -1][frame];
    const legAt = (y) => Math.round(((y - 18) / 5) * 2);
    const leg = (dir2, shade) => {
      for (let y = 18; y < 24; y++) band(cx - 2 + dir2 * legAt(y), y, 3, shade ? dark(pantsAt(y)) : pantsAt(y), 1, 1);
      shoes(cx - 2 + dir2 * 2 * Math.abs(dir2), 5, 24, shade);
    };
    if (st) { leg(-st, true); leg(st, false); } else leg(0, false);
    for (let y = 11; y < 17; y++) band(sl, y, sw, shirt, 1, 1);
    if (skirt) for (let y = 17; y < 21; y++) band(cx - 4, y, 8, y === 20 ? dark(o.pants) : o.pants, 1, 1);
    else R(sl, 17, sw, 1, dark(o.pants));
    if (o.pat && !bare) for (const [px, py] of [[1, 12], [3, 14], [0, 15], [2, 16]]) P(sl + px, py, o.pat);
    if (o.hat === 'police') P(sl + sw - 2, 13, [0.95, 0.8, 0.3]);
    if (top === 'office') R(sl + sw - 1, 12, 1, 4, o.tie ?? [0.8, 0.15, 0.15]);
    if (!aiming) {
      for (let y = 11; y < 18; y++) {
        const sleeve = !bare && (top === 'long' || top === 'office' || ((top === 'tee' || top === 'hawaii' || top === 'polo') && y < 14));
        const k = sleeve ? shirt : skin;
        const x = cx - 1 + Math.round(st * 2 * ((y - 12) / 5));
        R(x, y, 2, 1, k); P(x + 1, y, dark(k));
      }
      R(cx - 1 + st * 2, 18, 2, 1, skin);
    }
    headSide(R, P, o, cx - 4, sl3);
    drawHat(R, P, o, cx - 4, 1);
  }
  if (aiming && d !== 2) gunArm(R, sx, sy, adx, ady, o, weapon);
  let out = c;
  if (flip) {
    out = canvas(PW, PH);
    const g2 = out.getContext('2d');
    g2.translate(PW, 0);
    g2.scale(-1, 1);
    g2.drawImage(c, 0, 0);
  }
  return out;
}

/** an 8-wide head on rows 3–10, seen from the front, back or three-quarters */
function headFront(R, P, o, x, d, front, tq, sl3) {
  const hc = o.hc, hl = light(hc), hd = dark(hc), [sa, sb, sz] = sl3, bald = o.hair === 'bald', hair = o.hair;
  const long = hair === 'long' || hair === 'bob' || hair === 'pony';
  // hair that hangs behind the head goes down first
  if (hair === 'long') { R(x - 1, 6, 10, 7, hd); }
  if (hair === 'bob') { R(x - 1, 5, 10, 5, hd); }
  if (front) {
    R(x + 1, 3, 6, 1, sb); R(x, 4, 8, 6, sb); R(x + 1, 10, 6, 1, sb);
    R(x, 4, 1, 6, sa); R(x + 7, 4, 1, 6, sz); R(x + 6, 5, 1, 5, sz); R(x + 1, 10, 6, 1, sz);
    // ears
    P(x - 1, 7, sb); P(x + 8, 7, sz);
    const ex = tq ? [x + 3, x + 6] : [x + 2, x + 5];
    for (const e of ex) { R(e, 6, 1, 2, EYE); }
    P(ex[0] + 1, 8, sz);
    if (tq) { R(x, 5, 1, 4, hc); P(x + 1, 9, sz); }
    if (o.moustache) R(ex[0], 8, 4, 1, hc);
    if (o.beard) { R(x, 8, 1, 2, hc); R(x + 7, 8, 1, 2, hd); R(x, 9, 8, 1, hc); R(x + 1, 10, 6, 1, hc); R(x + 6, 9, 2, 2, hd); P(ex[0] + 1, 8, hc); P(ex[0] + 2, 8, hc); }
    else P(ex[0] + 1, 9, [0.6, 0.3, 0.3]);
    // hair over the brow
    if (hair === 'afro') { R(x - 1, 1, 10, 4, hc); R(x - 2, 2, 12, 2, hc); R(x - 1, 5, 2, 3, hc); R(x + 7, 5, 2, 3, hd); R(x, 1, 4, 1, hl); P(x + 1, 2, hl); }
    else if (bald) { R(x + 2, 3, 3, 1, sa); R(x - 1, 6, 1, 2, hc); R(x + 8, 6, 1, 2, hd); }
    else if (hair === 'buzz') { R(x + 1, 3, 6, 1, hd); R(x, 4, 8, 1, hd); }
    else {
      R(x + 1, 2, 6, 1, hc); R(x, 3, 8, 2, hc); R(x - 1, 4, 1, 3, hc); R(x + 8, 4, 1, 3, hd);
      R(x + 1, 2, 3, 1, hl); P(x + 1, 3, hl);
      if (hair === 'short') { P(x + 2, 5, hc); P(x + 3, 5, hc); }
      else if (long) { R(x, 5, 1, 4, hc); R(x + 7, 5, 1, 4, hd); R(x - 1, 7, 1, 5, hc); R(x + 8, 7, 1, 5, hd); R(x + 1, 5, 3, 1, hc); }
      if (hair === 'bun') { R(x + 2, 0, 4, 2, hc); P(x + 2, 0, hl); }
    }
    if (o.shades) { R(x + 1, 6, 6, 2, [0.1, 0.1, 0.14]); P(x + 1, 6, [0.5, 0.65, 0.8]); P(x + 5, 6, [0.5, 0.65, 0.8]); }
    else if (o.glasses) { R(x + 1, 6, 6, 1, [0.12, 0.1, 0.14]); P(ex[0], 7, [0.55, 0.75, 0.85]); P(ex[1], 7, [0.55, 0.75, 0.85]); P(ex[0] + 1, 6, [0.12, 0.1, 0.14]); }
  } else {
    // from behind: the back of the head, mostly hair
    const t = bald ? sb : hc;
    R(x + 1, 3, 6, 1, t); R(x, 4, 8, 6, t); R(x + 1, 10, 6, 1, bald ? sz : hd);
    R(x, 4, 1, 6, bald ? sa : hl); R(x + 7, 4, 1, 6, bald ? sz : hd);
    P(x - 1, 7, sb); P(x + 8, 7, sz);
    if (bald) { R(x, 7, 8, 2, hc); R(x + 2, 3, 3, 1, sa); }
    else if (hair === 'buzz') { R(x, 4, 8, 6, hd); P(x + 2, 4, hc); }
    else { R(x + 1, 2, 6, 1, hc); R(x + 1, 2, 3, 1, hl); }
    if (hair === 'afro') { R(x - 1, 1, 10, 8, hc); R(x - 2, 2, 12, 5, hc); R(x, 1, 4, 1, hl); }
    if (hair === 'long') R(x, 9, 8, 4, hc);
    if (hair === 'pony') { R(x + 3, 9, 2, 4, hc); P(x + 3, 9, hl); }
    if (hair === 'bun') { R(x + 2, 1, 4, 2, hd); }
    if (tq) { R(x + 7, 6, 1, 3, sb); P(x + 6, 7, sz); if (o.beard) P(x + 7, 9, hc); }
  }
}
/** the head side on, facing right */
function headSide(R, P, o, x, sl3) {
  const hc = o.hc, hl = light(hc), hd = dark(hc), [sa, sb, sz] = sl3, bald = o.hair === 'bald', hair = o.hair;
  if (hair === 'long') R(x - 1, 5, 4, 8, hd);
  if (hair === 'bob') R(x - 1, 5, 4, 5, hd);
  if (hair === 'pony') R(x - 2, 6, 2, 5, hd);
  R(x + 1, 3, 6, 1, sb); R(x, 4, 8, 6, sb); R(x + 1, 10, 6, 1, sz); R(x, 4, 1, 6, sa);
  P(x + 8, 7, sb); P(x + 8, 8, sz); // nose
  R(x + 6, 6, 1, 2, EYE);
  P(x + 3, 7, sz); P(x + 3, 6, sb);
  if (o.beard) { R(x + 3, 8, 5, 2, hc); R(x + 4, 10, 3, 1, hd); P(x + 7, 8, sb); }
  else if (o.moustache) R(x + 5, 8, 3, 1, hc);
  if (hair === 'afro') { R(x - 2, 1, 10, 5, hc); R(x - 2, 6, 5, 3, hd); R(x, 1, 4, 1, hl); }
  else if (bald) { R(x, 6, 3, 2, hc); R(x + 2, 3, 3, 1, sa); }
  else if (hair === 'buzz') { R(x + 1, 3, 6, 1, hd); R(x, 4, 4, 2, hd); }
  else { R(x + 1, 2, 6, 1, hc); R(x, 3, 8, 2, hc); R(x, 5, 3, 4, hc); P(x + 7, 5, hc); R(x + 2, 2, 3, 1, hl); }
  if (hair === 'bun') R(x - 1, 2, 3, 3, hc);
  if (o.shades) R(x + 5, 6, 3, 2, [0.1, 0.1, 0.14]);
  else if (o.glasses) R(x + 4, 6, 4, 1, [0.12, 0.1, 0.14]);
}

function drawHat(R, P, o, x, d) {
  const k = o.hatC, kl = light(k), kd = dark(k), side = d === 1, frontish = d === 0 || d === 4, backish = d === 2 || d === 5;
  const BL = [0.08, 0.08, 0.1];
  if (o.hat === 'cap') {
    R(x + 1, 1, 6, 1, k); R(x, 2, 8, 3, k); R(x + 1, 1, 3, 1, kl); R(x + 7, 2, 1, 3, kd); P(x + 3, 1, kd);
    if (d === 0) R(x - 1, 5, 10, 1, kd);
    if (d === 4) R(x + 1, 5, 9, 1, kd);
    if (side) R(x + 6, 4, 4, 1, kd);
    if (backish) { R(x + 2, 4, 4, 1, kd); P(x + 3, 5, kd); }
  } else if (o.hat === 'straw') {
    R(x + 1, 0, 6, 3, k); R(x + 1, 0, 3, 1, kl); R(x + 1, 3, 6, 1, o.band ?? [0.55, 0.3, 0.2]);
    R(x - 3, 4, 14, 1, k); R(x - 2, 5, 12, 1, kd); P(x - 3, 4, kl); P(x + 10, 4, kd);
  } else if (o.hat === 'bucket') {
    R(x + 1, 1, 6, 1, k); R(x, 2, 8, 3, k); R(x + 1, 1, 3, 1, kl); R(x + 7, 2, 1, 3, kd); R(x - 1, 5, 10, 1, kd);
  } else if (o.hat === 'cowboy') {
    R(x + 1, 0, 6, 3, k); P(x + 3, 0, kd); P(x + 4, 0, kd); R(x + 1, 0, 2, 1, kl); R(x + 1, 3, 6, 1, kd);
    R(x - 3, 4, 14, 1, k); P(x - 3, 3, k); P(x + 10, 3, kd); R(x - 2, 5, 12, 1, kd);
  } else if (o.hat === 'hardhat') {
    R(x + 1, 1, 6, 1, k); R(x, 2, 8, 3, k); R(x + 3, 1, 2, 3, kl); R(x + 7, 2, 1, 3, kd); R(x - 1, 5, 10, 1, kd);
  } else if (o.hat === 'visor') {
    R(x, 4, 8, 1, k); if (frontish) R(x - 1, 5, 10, 1, kd); if (side) R(x + 6, 5, 4, 1, kd);
  } else if (o.hat === 'beanie') {
    R(x + 1, 1, 6, 1, k); R(x, 2, 8, 3, k); R(x + 1, 1, 3, 1, kl); R(x, 4, 8, 1, kd); R(x + 7, 2, 1, 2, kd);
  } else if (o.hat === 'police') {
    R(x, 1, 8, 4, k); R(x + 1, 1, 3, 1, kl); if (!backish) R(x, 4, 8, 1, [0.3, 0.36, 0.55]);
    if (frontish) { P(x + 3, 2, [0.95, 0.8, 0.3]); P(x + 4, 2, [0.95, 0.8, 0.3]); R(x - 1, 5, 10, 1, BL); }
    if (side) R(x + 6, 5, 4, 1, BL);
  }
}

export function person(o, dir, frame, aim = -1, weapon = '') {
  return cached(`${o.id}|${dir}|${frame}|${aim}|${weapon}`, () => hi(outline(shrink(scale2x(drawPerson(o, dir, frame, aim, weapon)), PWT, PHT))));
}
export function deadPerson(o) {
  return cached(`${o.id}|dead`, () => {
    const src = drawPerson(o, 0, 0, -1, '');
    const c = canvas(26, 20), g = c.getContext('2d');
    g.translate(26, 0);
    g.rotate(Math.PI / 2);
    g.drawImage(src, -POX, -POY);
    return hi(outline(shrink(scale2x(c), DWT, DHT)));
  });
}

// --- plants --------------------------------------------------------------------------------------
// four leaf tones, highlight to deep shade, and a flame-tree bloom set
const LEAF = [[0.66, 0.84, 0.36], [0.46, 0.7, 0.3], [0.3, 0.54, 0.27], [0.17, 0.36, 0.26]];
const LEAF2 = [[0.58, 0.8, 0.4], [0.38, 0.64, 0.34], [0.24, 0.48, 0.3], [0.14, 0.32, 0.27]];
const BLOOM = [[1, 0.58, 0.3], [0.94, 0.36, 0.18], [0.76, 0.22, 0.16], [0.5, 0.15, 0.17]];
const BARK = [[0.6, 0.44, 0.3], [0.46, 0.32, 0.22], [0.32, 0.22, 0.18]];

const K = 2; // plants are drawn at the full render resolution: K pixels to an art pixel
/** leafy puffs: each one shaded round from the upper left, darker underneath, with a leafy rim (sizes in canvas pixels) */
function puffs(g, r, list, cols, ink = null) {
  for (const b of list) {
    const [cx, cy, rad] = b;
    for (let y = Math.floor(cy - rad - 2); y <= cy + rad + 2; y++) {
      for (let x = Math.floor(cx - rad - 2); x <= cx + rad + 2; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d2 = dx * dx + dy * dy;
        const ang = Math.atan2(dy, dx);
        const edge = rad * (0.88 + 0.12 * Math.sin(ang * 5 + cx) + 0.07 * Math.sin(ang * 13 + cy) + (r() - 0.5) * 0.1);
        if (d2 > edge * edge) continue;
        // leaf-sized blotches of tone, so the shading breaks up into clusters rather than smooth bands
        const lx = Math.floor(x / 3), ly = Math.floor(y / 2);
        const n = ((Math.sin(lx * 12.9898 + ly * 78.233 + cx) * 43758.5453) % 1 + 1) % 1;
        let t = (-dx * 0.6 - dy * 0.8) / rad + (n - 0.5) * 0.7;
        if (dy > rad * 0.45) t -= 0.5;
        const k = t > 0.55 ? 0 : t > 0.0 ? 1 : t > -0.55 ? 2 : 3;
        g.fillStyle = css(cols[k]);
        g.fillRect(x, y, 1, 1);
        if (ink && n > 0.9 && k < 3) { g.fillStyle = css(ink[k < 2 ? 1 : 2]); g.fillRect(x, y, 1, 1); }
      }
    }
    // small sunlit leaf clusters along the top of the puff
    for (let i = 0; i < rad * 1.6; i++) {
      const a = -Math.PI * (0.2 + r() * 0.8), rr = rad * (0.3 + r() * 0.55);
      const x = Math.round(cx + Math.cos(a) * rr), y = Math.round(cy + Math.sin(a) * rr);
      g.fillStyle = css(cols[0]); g.fillRect(x, y, 3, 1); g.fillRect(x + 1, y - 1, 1, 1);
      g.fillStyle = css(cols[1]); g.fillRect(x, y + 1, 3, 1);
    }
  }
}
function branch(g, x0, y0, x1, y1, w, cols) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = Math.round(x0 + (x1 - x0) * t), y = Math.round(y0 + (y1 - y0) * t), ww = Math.max(1, Math.round(w * (1 - t * 0.6)));
    g.fillStyle = css(cols[1]); g.fillRect(x - (ww >> 1), y, ww, 1);
    g.fillStyle = css(cols[2]); g.fillRect(x - (ww >> 1) + ww - 1, y, 1, 1);
    if (ww > 2) { g.fillStyle = css(cols[0]); g.fillRect(x - (ww >> 1), y, 1, 1); }
  }
}

export function tree(v, flower = false) {
  return cached(`tree${v}${flower}`, () => {
    const r = mulberry(v * 7919 + (flower ? 3 : 1));
    const W = 64 * K, H = 64 * K, c = canvas(W, H), g = c.getContext('2d');
    const cx = (32 + (r() - 0.5) * 4) * K, base = H - K, crown = (40 + r() * 4) * K;
    for (let y = Math.round(crown); y <= base; y++) {
      const t = (y - crown) / (base - crown), w = Math.round((4 + t * 2 + (y > base - 3 * K ? 2 : 0)) * K);
      const x = Math.round(cx + Math.sin(t * 3 + v) * K - w / 2);
      g.fillStyle = css(BARK[1]); g.fillRect(x, y, w, 1);
      g.fillStyle = css(BARK[0]); g.fillRect(x, y, K, 1);
      g.fillStyle = css(BARK[2]); g.fillRect(x + w - K, y, K, 1);
      if (r() < 0.2) { g.fillStyle = css(BARK[2]); g.fillRect(x + K + Math.floor(r() * (w - 2 * K)), y, 1, 2); }
    }
    const limbs = 3 + Math.floor(r() * 3);
    for (let i = 0; i < limbs; i++) {
      const s = i % 2 ? 1 : -1, len = (9 + r() * 9) * K;
      branch(g, cx, crown + (2 + r() * 4) * K, cx + s * len, crown - (10 + r() * 10) * K, 3 * K, BARK);
    }
    const cols = flower ? BLOOM : r() < 0.5 ? LEAF : LEAF2;
    const list = [];
    const n = 13 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      list.push([cx + Math.cos(a) * d * 19 * K, crown + (-17 + Math.sin(a) * d * 12) * K, (6 + r() * 5) * K]);
    }
    list.push([cx, crown - 19 * K, (10 + r() * 2) * K]);
    list.sort((a, b) => a[1] - b[1]);
    puffs(g, r, list.map(([x, y, rr]) => [x, y + 2 * K, rr * 0.95]), [cols[3], cols[3], cols[3], cols[3]]);
    puffs(g, r, list, cols, flower ? LEAF : null);
    for (let i = 0; i < 3; i++) branch(g, cx + (r() - 0.5) * 6 * K, crown + K, cx + (r() - 0.5) * 26 * K, crown - (3 + r() * 3) * K, 2 * K, BARK);
    return hi(outline(c));
  });
}

export function palm(v) {
  return cached(`palm${v}`, () => {
    const r = mulberry(v * 4517 + 9);
    const W = 60 * K, H = 92 * K, c = canvas(W, H), g = c.getContext('2d');
    const lean = (r() - 0.5) * 18 * K, curve = (r() - 0.5) * 8 * K, x0 = 30 * K, y0 = H - K, len = (58 + r() * 8) * K;
    const top = [Math.round(x0 + lean), Math.round(y0 - len)];
    const trunk = [[0.68, 0.54, 0.36], [0.55, 0.42, 0.28], [0.4, 0.3, 0.22]];
    for (let i = 0; i <= len; i++) {
      const t = i / len, x = Math.round(x0 + lean * t * t + Math.sin(t * Math.PI) * curve), y = Math.round(y0 - len * t);
      const w = Math.round((t < 0.08 ? 4.5 : 3.2 - t * 0.6) * K), ring = i % (4 * K) < 2;
      g.fillStyle = css(ring ? trunk[2] : trunk[1]); g.fillRect(x - K, y, w, 1);
      if (!ring) { g.fillStyle = css(trunk[0]); g.fillRect(x - K, y, K, 1); g.fillStyle = css(trunk[2]); g.fillRect(x - K + w - K, y, K, 1); }
      else { g.fillStyle = css(trunk[1]); g.fillRect(x - K + 1, y, 1, 1); }
    }
    const fronds = 11 + Math.floor(r() * 4);
    const order = [];
    for (let f = 0; f < fronds; f++) order.push({ a: (f / fronds) * Math.PI * 2 + r() * 0.3, len: (17 + r() * 8) * K });
    order.sort((p, q) => Math.sin(p.a) - Math.sin(q.a));
    for (const fr of order) {
      const back = Math.sin(fr.a) < -0.2, dx = Math.cos(fr.a), dz = Math.sin(fr.a);
      const cols = back ? [LEAF[2], LEAF[2], LEAF[3]] : [LEAF[0], LEAF[1], LEAF[2]];
      for (let s = 0; s < fr.len; s++) {
        const t = s / fr.len;
        const x = top[0] + dx * s, y = top[1] + dz * s * 0.45 - 3 * K * Math.sin(t * Math.PI * 0.7) + t * t * 9 * K;
        g.fillStyle = css(cols[2]); g.fillRect(Math.round(x), Math.round(y), 2, 1);
        if (s > K && s % 2 === 0) {
          const ll = Math.max(1, Math.round((1 - t * 0.85) * 5 * K));
          for (let k = 1; k <= ll; k++) {
            const droop = k * 0.55;
            g.fillStyle = css(cols[0]); g.fillRect(Math.round(x - dz * k * 0.5 + k * 0.1), Math.round(y - 1 + droop), 1, 1);
            g.fillStyle = css(cols[1]); g.fillRect(Math.round(x + dz * k * 0.5 + k * 0.1), Math.round(y + 1 + droop), 1, 1);
          }
        }
      }
    }
    g.fillStyle = css([0.42, 0.3, 0.18]);
    for (const [ox, oy] of [[-2, 2], [1, 3], [-1, 4]]) g.fillRect(top[0] + ox * K, top[1] + oy * K, 2 * K, 2 * K);
    g.fillStyle = css([0.55, 0.42, 0.26]);
    for (const [ox, oy] of [[-2, 2], [1, 3], [-1, 4]]) g.fillRect(top[0] + ox * K, top[1] + oy * K, K, 1);
    return hi(outline(c));
  });
}

export function bush(v) {
  return cached(`bush${v}`, () => {
    const r = mulberry(v * 211 + 3);
    const c = canvas(26 * K, 18 * K), g = c.getContext('2d');
    const list = [];
    const n = 5 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) list.push([(7 + r() * 12) * K, (10 + r() * 3) * K, (3.2 + r() * 2.2) * K]);
    list.sort((a, b) => a[1] - b[1]);
    const cols = r() < 0.5 ? LEAF : LEAF2;
    puffs(g, r, list.map(([x, y, rr]) => [x, y + K, rr]), [cols[3], cols[3], cols[3], cols[3]]);
    puffs(g, r, list, cols);
    if (v % 4 === 0) {
      const fl = pick([[[1, 0.75, 0.85], [0.92, 0.45, 0.62]], [[1, 0.92, 0.5], [0.95, 0.7, 0.25]], [[1, 1, 1], [0.85, 0.85, 0.9]], [[0.95, 0.4, 0.35], [0.75, 0.2, 0.25]]], r);
      for (let i = 0; i < 18; i++) { const x = Math.floor((5 + r() * 16) * K), y = Math.floor((5 + r() * 8) * K); g.fillStyle = css(fl[0]); g.fillRect(x, y, 2, 1); g.fillRect(x, y + 1, 1, 1); g.fillStyle = css(fl[1]); g.fillRect(x + 1, y + 1, 1, 1); }
    }
    return hi(outline(c));
  });
}

// --- mainland plants ----------------------------------------------------------------------------
const PINE = [[0.5, 0.66, 0.34], [0.33, 0.52, 0.3], [0.2, 0.38, 0.27], [0.11, 0.25, 0.22]];
const CYP = [[0.62, 0.72, 0.34], [0.45, 0.58, 0.3], [0.3, 0.44, 0.26], [0.18, 0.3, 0.22]];
const MOSS = [[0.74, 0.76, 0.66], [0.58, 0.62, 0.54]];
const GREY = [[0.72, 0.68, 0.62], [0.55, 0.5, 0.46], [0.38, 0.34, 0.33]];
/** a trunk from (x, y0) up to y1, w canvas pixels wide at the base, shaded from the left */
function trunk(g, cx, y0, y1, w0, w1, cols, wob = 0, seed = 0) {
  for (let y = Math.round(y1); y <= y0; y++) {
    const t = (y0 - y) / (y0 - y1), w = Math.max(2, Math.round(w0 + (w1 - w0) * t)), x = Math.round(cx + Math.sin(t * 4 + seed) * wob - w / 2);
    g.fillStyle = css(cols[1]); g.fillRect(x, y, w, 1);
    g.fillStyle = css(cols[0]); g.fillRect(x, y, Math.max(1, w >> 2), 1);
    g.fillStyle = css(cols[2]); g.fillRect(x + w - Math.max(1, w >> 2), y, Math.max(1, w >> 2), 1);
  }
}
/** a tall flatwoods pine: a long bare trunk with a few stubs and a puffy crown on top */
export function pine(v) {
  return cached(`pine${v}`, () => {
    const r = mulberry(v * 3119 + 5);
    const W = 52 * K, H = 124 * K, c = canvas(W, H), g = c.getContext('2d');
    const cx = 26 * K, base = H - K, top = (22 + r() * 14) * K;
    trunk(g, cx, base, top + 10 * K, 5 * K, 2.6 * K, BARK, K * 0.6, v);
    for (let i = 0; i < 4; i++) { const y = base - (30 + r() * 40) * K, s = r() < 0.5 ? -1 : 1; branch(g, cx, y, cx + s * (4 + r() * 4) * K, y - 3 * K, K, BARK); }
    const list = [];
    for (let i = 0; i < 9 + Math.floor(r() * 4); i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      list.push([cx + Math.cos(a) * d * 16 * K, top + (6 + Math.sin(a) * d * 9) * K, (5 + r() * 4) * K]);
    }
    for (let i = 0; i < 3; i++) { const s = i - 1; branch(g, cx, top + 16 * K, cx + s * 12 * K, top + (6 + r() * 4) * K, 1.6 * K, BARK); }
    list.sort((a, b) => a[1] - b[1]);
    puffs(g, r, list.map(([x, y, rr]) => [x, y + 2 * K, rr]), [PINE[3], PINE[3], PINE[3], PINE[3]]);
    puffs(g, r, list, PINE);
    // needle tufts poking out of the crown
    for (let i = 0; i < 40; i++) { const x = Math.round(cx + (r() - 0.5) * 34 * K), y = Math.round(top + (r() * 16 - 2) * K); g.fillStyle = css(PINE[r() < 0.5 ? 0 : 1]); g.fillRect(x, y, 1, 2 * K); }
    return hi(outline(c));
  });
}
/** a bald cypress standing in the swamp: flared base, knees, a narrow feathery crown hung with moss */
export function cypress(v) {
  return cached(`cyp${v}`, () => {
    const r = mulberry(v * 911 + 17);
    const W = 48 * K, H = 108 * K, c = canvas(W, H), g = c.getContext('2d');
    const cx = 24 * K, base = H - K, top = (8 + r() * 10) * K;
    trunk(g, cx, base, top + 20 * K, 3.2 * K, 1.8 * K, GREY, 0, v);
    for (let y = base - 12 * K; y <= base; y++) { const t = (base - y) / (12 * K), w = Math.round((9 - t * 6) * K); g.fillStyle = css(GREY[1]); g.fillRect(cx - (w >> 1), y, w, 1); g.fillStyle = css(GREY[0]); g.fillRect(cx - (w >> 1), y, K, 1); g.fillStyle = css(GREY[2]); g.fillRect(cx + (w >> 1) - K, y, K, 1); }
    for (const s of [-1, 1]) { const kx = cx + s * (8 + r() * 6) * K; g.fillStyle = css(GREY[1]); g.fillRect(kx, base - 3 * K, 2 * K, 3 * K); g.fillStyle = css(GREY[0]); g.fillRect(kx, base - 3 * K, K, K); }
    const list = [];
    for (let i = 0; i < 14; i++) {
      const t = r(), y = top + t * 64 * K, spread = (6 + t * 12) * K;
      list.push([cx + (r() - 0.5) * 2 * spread, y, (4 + r() * 3.5) * K]);
    }
    list.sort((a, b) => a[1] - b[1]);
    puffs(g, r, list.map(([x, y, rr]) => [x, y + 2 * K, rr]), [CYP[3], CYP[3], CYP[3], CYP[3]]);
    puffs(g, r, list, CYP);
    // spanish moss hanging off the lower crown
    for (let i = 0; i < 12; i++) {
      const p = list[Math.floor(r() * list.length)], x = Math.round(p[0] + (r() - 0.5) * p[2]), y0 = Math.round(p[1] + p[2] * 0.4), l = (4 + r() * 8) * K;
      for (let y = 0; y < l; y++) { g.fillStyle = css(MOSS[y % 3 ? 0 : 1]); g.fillRect(x + Math.round(Math.sin(y * 0.4 + i) * 1.2), y0 + y, K, 1); }
    }
    return hi(outline(c));
  });
}
/** a round citrus tree from a grove, with fruit */
export function orange(v) {
  return cached(`orange${v}`, () => {
    const r = mulberry(v * 577 + 23);
    const W = 44 * K, H = 46 * K, c = canvas(W, H), g = c.getContext('2d');
    const cx = 22 * K, base = H - K;
    trunk(g, cx, base, base - 10 * K, 3 * K, 2 * K, BARK, 0, v);
    const list = [];
    for (let i = 0; i < 10; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()); list.push([cx + Math.cos(a) * d * 11 * K, base - (22 + Math.sin(a) * d * 8) * K, (6 + r() * 3) * K]); }
    list.sort((a, b) => a[1] - b[1]);
    puffs(g, r, list.map(([x, y, rr]) => [x, y + 2 * K, rr]), [LEAF[3], LEAF[3], LEAF[3], LEAF[3]]);
    puffs(g, r, list, LEAF2);
    for (let i = 0; i < 26; i++) {
      const p = list[Math.floor(r() * list.length)], a = r() * Math.PI * 2, d = r() * p[2] * 0.8;
      const x = Math.round(p[0] + Math.cos(a) * d), y = Math.round(p[1] + Math.sin(a) * d);
      g.fillStyle = css([1, 0.62, 0.15]); g.fillRect(x, y, K + 1, K + 1);
      g.fillStyle = css([1, 0.84, 0.45]); g.fillRect(x, y, 1, 1);
    }
    return hi(outline(c));
  });
}
/** a saw palmetto: fans of stiff fronds low to the ground */
export function palmetto(v) {
  return cached(`palmetto${v}`, () => {
    const r = mulberry(v * 263 + 41);
    const W = 34 * K, H = 20 * K, c = canvas(W, H), g = c.getContext('2d');
    const fans = 6 + Math.floor(r() * 4), cols = r() < 0.5 ? LEAF : LEAF2;
    const order = [];
    for (let i = 0; i < fans; i++) order.push({ x: (8 + r() * 18) * K, y: (13 + r() * 5) * K, a: -Math.PI / 2 + (r() - 0.5) * 2.2, len: (6 + r() * 4) * K });
    order.sort((a, b) => a.y - b.y);
    for (const f of order) {
      const tx = f.x + Math.cos(f.a) * f.len * 0.6, ty = f.y + Math.sin(f.a) * f.len * 0.6;
      g.fillStyle = css(cols[2]);
      for (let s = 0; s < f.len * 0.6; s++) g.fillRect(Math.round(f.x + Math.cos(f.a) * s), Math.round(f.y + Math.sin(f.a) * s), 1, 1);
      for (let k = -6; k <= 6; k++) {
        const a = f.a + k * 0.16;
        for (let s = 0; s < f.len * 0.55; s++) {
          g.fillStyle = css(cols[s < f.len * 0.15 ? 2 : k < 0 ? 0 : 1]);
          g.fillRect(Math.round(tx + Math.cos(a) * s), Math.round(ty + Math.sin(a) * s * 0.8), 1, 1);
        }
      }
    }
    return hi(outline(c));
  });
}
/** a clump of reeds and cattails at the water's edge */
export function reeds(v) {
  return cached(`reeds${v}`, () => {
    const r = mulberry(v * 97 + 3);
    const W = 22 * K, H = 26 * K, c = canvas(W, H), g = c.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const x0 = (5 + r() * 12) * K, h = (10 + r() * 14) * K, lean = (r() - 0.5) * 6 * K;
      for (let y = 0; y < h; y++) { const t = y / h; g.fillStyle = css(r() < 0.5 ? LEAF2[1] : LEAF2[2]); g.fillRect(Math.round(x0 + lean * t * t), H - 1 - y, 1, 1); }
      if (r() < 0.4) { const x = Math.round(x0 + lean), y = H - h; g.fillStyle = css([0.48, 0.3, 0.18]); g.fillRect(x - 1, y, 3, 3 * K); g.fillStyle = css([0.62, 0.42, 0.26]); g.fillRect(x - 1, y, 1, 3 * K); }
    }
    return hi(outline(c));
  });
}
/** a dead tree, grey and bare */
export function snag(v) {
  return cached(`snag${v}`, () => {
    const r = mulberry(v * 1301 + 7);
    const W = 44 * K, H = 74 * K, c = canvas(W, H), g = c.getContext('2d');
    const cx = 22 * K, base = H - K, top = (10 + r() * 10) * K;
    trunk(g, cx, base, top, 4 * K, 1.4 * K, GREY, K, v);
    for (let i = 0; i < 5; i++) { const y = base - (20 + r() * 40) * K, s = i % 2 ? 1 : -1; branch(g, cx, y, cx + s * (6 + r() * 12) * K, y - (6 + r() * 10) * K, 1.6 * K, GREY); }
    return hi(outline(c));
  });
}

// --- signs and small things ----------------------------------------------------------------------
/** shop sign text, drawn in a pixel font and snapped to two colours so it stays crisp */
export function signTex(text, bg, fg) {
  return cached(`sign|${text}|${bg}|${fg}`, () => {
    const font = '8px Silkscreen';
    const m = canvas(1, 1).getContext('2d');
    m.font = font;
    let w = Math.ceil(m.measureText(text).width) + 8;
    if (w % 2) w++;
    const h = 14;
    const c = canvas(w, h), g = c.getContext('2d');
    g.fillStyle = css(dark(bg)); g.fillRect(0, 0, w, h);
    g.fillStyle = css(bg); g.fillRect(1, 1, w - 2, h - 2);
    g.font = font; g.textBaseline = 'top'; g.fillStyle = css(fg);
    g.fillText(text, 4, 3);
    const d = g.getImageData(0, 0, w, h), a = d.data;
    const B = bg.map((v) => v * 255), F = fg.map((v) => v * 255);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      const db = Math.abs(a[i] - B[0]) + Math.abs(a[i + 1] - B[1]) + Math.abs(a[i + 2] - B[2]);
      const df = Math.abs(a[i] - F[0]) + Math.abs(a[i + 1] - F[1]) + Math.abs(a[i + 2] - F[2]);
      const k = df < db ? F : B;
      a[i] = k[0]; a[i + 1] = k[1]; a[i + 2] = k[2]; a[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    return c;
  });
}

/** a soft pool of light, in three hard steps */
export function poolTex() {
  return cached('pool', () => {
    const n = 32, c = canvas(n, n), g = c.getContext('2d');
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const v = d < 0.45 ? 0.55 : d < 0.75 ? 0.32 : d < 1 ? 0.14 : 0;
      g.fillStyle = `rgba(255,214,140,${v})`;
      g.fillRect(x, y, 1, 1);
    }
    return c;
  });
}
export function coneTex() {
  return cached('cone', () => {
    const w = 16, h = 32, c = canvas(w, h), g = c.getContext('2d');
    // texture top lands at the far end of the beam, so distance from the car runs bottom to top
    for (let y = 0; y < h; y++) {
      const d = h - 1 - y;
      const half = 1.5 + (d / h) * 6.5;
      const v = d < h * 0.35 ? 0.5 : d < h * 0.7 ? 0.3 : 0.14;
      g.fillStyle = `rgba(255,236,190,${v})`;
      g.fillRect(Math.round(w / 2 - half), y, Math.round(half * 2), 1);
    }
    return c;
  });
}
/** the dark patch right under a car: solid in the middle, a dithered pixel rim */
export function aoTex() {
  return cached('ao', () => {
    const w = 12, h = 24, c = canvas(w, h), g = c.getContext('2d');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ex = Math.min(x, w - 1 - x), ey = Math.min(y, h - 1 - y), e = Math.min(ex, ey);
      if (ex + ey < 2) continue;
      if (e === 0 && (x + y) % 2) continue;
      g.fillStyle = e === 0 ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,1)';
      g.fillRect(x, y, 1, 1);
    }
    return c;
  });
}
export function flashTex() {
  return cached('flash', () => {
    const c = canvas(9, 9), g = c.getContext('2d');
    g.fillStyle = '#fff6a0';
    g.fillRect(3, 0, 3, 9); g.fillRect(0, 3, 9, 3);
    g.fillStyle = '#ffffff'; g.fillRect(3, 3, 3, 3);
    g.fillStyle = '#ffb030'; g.fillRect(1, 1, 1, 1); g.fillRect(7, 1, 1, 1); g.fillRect(1, 7, 1, 1); g.fillRect(7, 7, 1, 1);
    return c;
  });
}

/** small weapon pictures, for pickups and the HUD */
export function gunCanvas(w) {
  const c = canvas(16, 9), g = c.getContext('2d');
  const R = (x, y, ww, hh, k) => { g.fillStyle = k; g.fillRect(x, y, ww, hh); };
  if (w === 'pistol') { R(3, 2, 8, 3, '#3a3a44'); R(4, 5, 3, 3, '#5a3b28'); R(10, 2, 1, 1, '#777'); }
  else if (w === 'smg') { R(2, 2, 12, 3, '#3a3a44'); R(5, 5, 2, 3, '#3a3a44'); R(9, 5, 2, 4, '#26262c'); R(0, 3, 2, 2, '#26262c'); }
  else if (w === 'shotgun') { R(0, 3, 5, 3, '#6b4630'); R(5, 2, 11, 2, '#3a3a44'); R(6, 4, 7, 1, '#6b4630'); }
  else if (w === 'health') { R(3, 0, 10, 9, '#f4f4f4'); R(7, 1, 2, 7, '#e23a3a'); R(4, 3, 8, 2, '#e23a3a'); }
  else { R(4, 2, 7, 5, '#e0b090'); R(4, 2, 7, 1, '#c09070'); }
  return outline(c);
}
export function gunTex(w) { return cached('gun' + w, () => gunCanvas(w)); }
