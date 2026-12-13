// Shared bits: three.js, the fixed camera angle, maths helpers, materials and a geometry batcher.
import * as THREE from 'three';
export { THREE };

/** metres per screen texel: the whole game is drawn on this grid */
// a render pixel is 5 cm of world; sprite art is drawn at 10 cm a pixel and doubled up to match
export const T = 0.05, ART = 0.1;
export const YAW = 25 * Math.PI / 180;
export const PITCH = 52 * Math.PI / 180;

/** shared game state, filled in by main.js */
export const S = {};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rnd = (a, b, r = Math.random) => a + (b - a) * r();
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];
export const angWrap = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- the camera's fixed orientation --------------------------------------------------------------
export const camQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-PITCH, YAW, 0, 'YXZ'));
export const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
export const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
export const camBack = new THREE.Vector3(0, 0, 1).applyQuaternion(camQ);
/** "up the screen" and "right on screen", flattened onto the ground */
export const fwdG = (() => { const l = Math.hypot(camBack.x, camBack.z); return { x: -camBack.x / l, z: -camBack.z / l }; })();
export const rightG = (() => { const l = Math.hypot(camRight.x, camRight.z); return { x: camRight.x / l, z: camRight.z / l }; })();

/** the on-screen angle (radians, counter-clockwise from screen-right) of a direction on the ground */
export function screenAngle(dx, dz) {
  const sx = dx * rightG.x + dz * rightG.z;
  const sy = (dx * fwdG.x + dz * fwdG.z) * Math.sin(PITCH);
  return Math.atan2(sy, sx);
}

/** put obj at the point nearest (x, y, z) that lands exactly on a screen texel, so sprites never shimmer */
export function snapTo(obj, x, y, z) {
  const a = Math.round((x * camRight.x + y * camRight.y + z * camRight.z) / T) * T;
  const b = Math.round((x * camUp.x + y * camUp.y + z * camUp.z) / T) * T;
  const c = x * camBack.x + y * camBack.y + z * camBack.z;
  obj.position.set(
    camRight.x * a + camUp.x * b + camBack.x * c,
    camRight.y * a + camUp.y * b + camBack.y * c,
    camRight.z * a + camUp.z * b + camBack.z * c,
  );
}

// --- materials -----------------------------------------------------------------------------------
const _cols = new Map();
/** a hex colour as linear rgb, for vertex colours */
export function col(h) {
  let c = _cols.get(h);
  if (!c) {
    const k = new THREE.Color(h);
    c = [k.r, k.g, k.b];
    _cols.set(h, c);
  }
  return c;
}

/** three light bands: shadow, half lit, lit — like a pixel artist's three shades */
export const gradMap = (() => {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 150, 255]), 4, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();
export const vcMat = patterned(hexCut(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap })));
/** surface detail drawn in the shader from world position, so siding and roof ribs cost no geometry */
function patterned(m) {
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, rr) => {
    base(sh, rr);
    sh.vertexShader = 'attribute float pat;\nvarying float vPat;\nvarying vec3 vWP;\nvarying vec3 vWN;\n' +
      sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvPat = pat; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = 'varying float vPat;\nvarying vec3 vWP;\nvarying vec3 vWN;\nfloat hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
      sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float k = 1.0; int pt = int(vPat + 0.5);
    bool up = vWN.y > 0.35, side = abs(vWN.y) < 0.35;
    if (pt == 1 || ((pt == 2 || pt == 3 || pt == 5 || pt == 6) && side)) {
      if (side) { float f = fract(vWP.y / 0.55); k = f < 0.2 ? 0.86 : f > 0.85 ? 1.06 : 1.0; }
    } else if (pt == 2 && up) {
      vec2 d = normalize(vWN.xz + 1e-4); float u = dot(vWP.xz, vec2(-d.y, d.x));
      float f = fract(u / 0.5); k = f < 0.22 ? 0.84 : f < 0.44 ? 1.07 : 1.0;
    } else if (pt == 3 && up) {
      float row = floor(vWP.y / 0.28); vec2 d = normalize(vWN.xz + 1e-4); float u = dot(vWP.xz, vec2(-d.y, d.x)) + row * 0.37;
      float f = fract(vWP.y / 0.28); k = f < 0.3 ? 0.84 : 1.0;
      if (fract(u / 0.75) < 0.1) k = 0.88;
      k *= 0.97 + 0.06 * hsh(vec2(floor(u / 0.75), row));
    } else if (pt == 4 && up) {
      k = 0.94 + 0.08 * hsh(floor(vWP.xz * 10.0));
    } else if ((pt == 5 || pt == 6) && up) {
      float u = pt == 5 ? vWP.x : vWP.z, f = fract(u / 0.3);
      k = f < 0.25 ? 0.82 : 1.0;
      k *= 0.95 + 0.08 * hsh(vec2(floor(u / 0.3), floor((pt == 5 ? vWP.z : vWP.x) / 2.1)));
    }
    diffuseColor.rgb *= k;
  }`);
  };
  m.customProgramCacheKey = () => 'hexm-pat';
  return m;
}
const _toon = new Map();
export function toon(h) {
  let m = _toon.get(h);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color: h, gradientMap: gradMap });
    _toon.set(h, m);
  }
  return m;
}
/** an invisible material that still casts a shadow (used under sprites) */
// Sprites are flat cards facing the camera, and since the camera looks down, the top of a card leans
// back into whatever stands behind it. This gives each pixel the depth it would have on an upright
// figure standing at the card's foot, so heads stop sinking into walls and cars.
// (plus a hand's width toward the camera, so a figure standing flush against something is drawn in front of it)
const uprightGLSL = () => `mvPosition.z += 0.3 + max(rotatedPosition.y, 0.0) * ${Math.tan(PITCH).toFixed(5)};\n\tgl_Position = projectionMatrix * mvPosition;`;
export function upright(m) {
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', uprightGLSL()); };
  m.customProgramCacheKey = () => 'upright';
  return m;
}

// The see-through window: things in front of a hidden player are cut away inside a pixel hexagon.
// One set of uniforms is shared by every material that can hide the player.
export const HEX = { c: { value: new THREE.Vector2(-999, -999) }, r: { value: 0 }, depth: { value: 0 }, margin: { value: 0.5 } };
export function hexCut(m, sprite = false) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHexC = HEX.c; sh.uniforms.uHexR = HEX.r; sh.uniforms.uHexD = HEX.depth; sh.uniforms.uHexM = HEX.margin;
    sh.vertexShader = 'varying float vHexD;\nvarying float vHexY;\n' + (sprite
      ? sh.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', uprightGLSL() + '\n\tvHexD = -mvPosition.z; vHexY = 10.0;')
      : sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvHexD = -mvPosition.z; vHexY = (modelMatrix * vec4(transformed, 1.0)).y;'));
    sh.fragmentShader = 'uniform vec2 uHexC; uniform float uHexR; uniform float uHexD; uniform float uHexM;\nvarying float vHexD;\nvarying float vHexY;\n' +
      sh.fragmentShader.replace('void main() {', `void main() {
  if (uHexR > 0.5 && vHexY > 0.3 && vHexD < uHexD - uHexM) {
    vec2 hp = abs(floor(gl_FragCoord.xy) + 0.5 - uHexC);
    float hd = max(hp.x * 0.8660254 + hp.y * 0.5, hp.y);
    if (hd < uHexR - 2.0 || (hd < uHexR && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 1.0)) discard;
  }`);
  };
  m.customProgramCacheKey = () => (sprite ? 'hexs' : 'hexm');
  return m;
}

export const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

// Sprites can't cast shadows, so each one gets an invisible upright card with the same picture.
// The card is turned to face the sun every frame, which throws the sprite's own silhouette on the ground.
export function casterMat(tex) {
  const m = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  m.shadowSide = THREE.DoubleSide;
  return m;
}
const _cMats = new Map(), _cGeos = new Map();
export const casters = [];
export function casterGeo(w, h) {
  const k = w + 'x' + h;
  if (!_cGeos.has(k)) _cGeos.set(k, new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0));
  return _cGeos.get(k);
}
export function spriteCaster(tex, x, y, z) {
  if (!_cMats.has(tex)) _cMats.set(tex, casterMat(tex));
  const m = new THREE.Mesh(casterGeo(tex.image.width * T, tex.image.height * T), _cMats.get(tex));
  m.position.set(x, y, z);
  m.castShadow = true;
  casters.push(m);
  return m;
}

// --- geometry batcher ----------------------------------------------------------------------------
/** Collects boxes, quads, prisms and cylinders with vertex colours, then makes one mesh of them. */
export class Geo {
  static bend = false;
  // pat picks a surface pattern the shader draws: 0 plain, 1 lap siding, 2 metal ribs, 3 shingles, 4 tar and gravel, 5/6 boards (seams along x / z)
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; this.pat = 0; }
  with(pat, fn) { const o = this.pat; this.pat = pat; fn(); this.pat = o; return this; }
  tri(a, b, c, n, k) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { const t = b; b = c; c = t; }
    for (const v of [a, b, c]) {
      this.p.push(v[0], v[1], v[2]);
      this.n.push(n[0], n[1], n[2]);
      this.c.push(k[0], k[1], k[2]);
      this.f.push(this.pat);
    }
  }
  quad(a, b, c, d, n, k) {
    // while the town is being built, long quads are cut into strips so they can follow the bend
    if (Geo.bend && Math.abs(a[0]) < 330) {
      const sx = Math.max(Math.abs(b[0] - a[0]), Math.abs(c[0] - d[0])), sy = Math.max(Math.abs(d[0] - a[0]), Math.abs(c[0] - b[0]));
      const L = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      if (sx > 8 && sx >= sy) {
        const m = Math.ceil(sx / 6);
        for (let i = 0; i < m; i++) this.quad(L(a, b, i / m), L(a, b, (i + 1) / m), L(d, c, (i + 1) / m), L(d, c, i / m), n, k);
        return;
      }
      if (sy > 8) {
        const m = Math.ceil(sy / 6);
        for (let i = 0; i < m; i++) this.quad(L(a, d, i / m), L(b, c, i / m), L(b, c, (i + 1) / m), L(a, d, (i + 1) / m), n, k);
        return;
      }
    }
    this.tri(a, b, c, n, k); this.tri(a, c, d, n, k);
  }
  /** an axis-aligned box cut into a grid on every face, so it can be bent later (car bodies) */
  boxSub(cx, cy, cz, sx, sy, sz, h, nx, ny, nz) {
    const k = Array.isArray(h) ? h : col(h), X = sx / 2, Y = sy / 2, Z = sz / 2;
    const face = (o, u, v, n, nu, nv) => {
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const at = (a, b) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
        this.quad(at(i / nu, j / nv), at((i + 1) / nu, j / nv), at((i + 1) / nu, (j + 1) / nv), at(i / nu, (j + 1) / nv), n, k);
      }
    };
    face([cx - X, cy + Y, cz - Z], [sx, 0, 0], [0, 0, sz], [0, 1, 0], nx, nz);
    face([cx + X, cy - Y, cz - Z], [0, sy, 0], [0, 0, sz], [1, 0, 0], ny, nz);
    face([cx - X, cy - Y, cz - Z], [0, sy, 0], [0, 0, sz], [-1, 0, 0], ny, nz);
    face([cx - X, cy - Y, cz + Z], [sx, 0, 0], [0, sy, 0], [0, 0, 1], nx, ny);
    face([cx - X, cy - Y, cz - Z], [sx, 0, 0], [0, sy, 0], [0, 0, -1], nx, ny);
  }
  box(cx, cy, cz, sx, sy, sz, h, yaw = 0, bottom = false) {
    if (Geo.bend && Math.abs(cx) < 320) {
      const c0 = Math.cos(yaw), s0 = Math.sin(yaw), ax = Math.abs(sx * c0), az = Math.abs(sz * s0);
      if (Math.max(ax, az) > 8) {
        if (ax >= az) { const n = Math.ceil(ax / 6), w = sx / n; for (let i = 0; i < n; i++) { const l = -sx / 2 + w * (i + 0.5); this.box(cx + l * c0, cy, cz - l * s0, w, sy, sz, h, yaw, bottom); } }
        else { const n = Math.ceil(az / 6), d = sz / n; for (let i = 0; i < n; i++) { const l = -sz / 2 + d * (i + 0.5); this.box(cx + l * s0, cy, cz + l * c0, sx, sy, d, h, yaw, bottom); } }
        return;
      }
    }
    const k = col(h), cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    const N = (x, y, z) => [x * cs + z * sn, y, -x * sn + z * cs];
    const X = sx / 2, Y = sy / 2, Z = sz / 2;
    this.quad(P(-X, Y, -Z), P(X, Y, -Z), P(X, Y, Z), P(-X, Y, Z), [0, 1, 0], k);
    if (bottom) this.quad(P(-X, -Y, -Z), P(X, -Y, -Z), P(X, -Y, Z), P(-X, -Y, Z), [0, -1, 0], k);
    this.quad(P(X, -Y, -Z), P(X, Y, -Z), P(X, Y, Z), P(X, -Y, Z), N(1, 0, 0), k);
    this.quad(P(-X, -Y, -Z), P(-X, Y, -Z), P(-X, Y, Z), P(-X, -Y, Z), N(-1, 0, 0), k);
    this.quad(P(-X, -Y, Z), P(X, -Y, Z), P(X, Y, Z), P(-X, Y, Z), N(0, 0, 1), k);
    this.quad(P(-X, -Y, -Z), P(X, -Y, -Z), P(X, Y, -Z), P(-X, Y, -Z), N(0, 0, -1), k);
  }
  /** a flat rectangle facing up */
  flat(cx, cz, sx, sz, y, h, yaw = 0) {
    if (Geo.bend && Math.abs(cx) < 320) {
      const c0 = Math.cos(yaw), s0 = Math.sin(yaw), ax = Math.abs(sx * c0), az = Math.abs(sz * s0);
      if (Math.max(ax, az) > 8) {
        if (ax >= az) { const n = Math.ceil(ax / 6), w = sx / n; for (let i = 0; i < n; i++) { const l = -sx / 2 + w * (i + 0.5); this.flat(cx + l * c0, cz - l * s0, w, sz, y, h, yaw); } }
        else { const n = Math.ceil(az / 6), d = sz / n; for (let i = 0; i < n; i++) { const l = -sz / 2 + d * (i + 0.5); this.flat(cx + l * s0, cz + l * c0, sx, d, y, h, yaw); } }
        return;
      }
    }
    const k = col(h), cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x, z) => [cx + x * cs + z * sn, y, cz - x * sn + z * cs];
    this.quad(P(-sx / 2, -sz / 2), P(sx / 2, -sz / 2), P(sx / 2, sz / 2), P(-sx / 2, sz / 2), [0, 1, 0], col(h));
  }
  /** a pitched roof on a w×d base at height y0; ridge along x if alongX */
  prism(cx, y0, cz, w, d, rh, h, alongX, gable) {
    const k = col(h), g = col(gable ?? h);
    if (alongX) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + rh;
      const l = Math.hypot(d / 2, rh);
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, cz], [x0, y1, cz], [0, d / 2 / l, rh / l], k);
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, cz], [x0, y1, cz], [0, d / 2 / l, -rh / l], k);
      this.tri([x0, y0, z0], [x0, y0, z1], [x0, y1, cz], [-1, 0, 0], g);
      this.tri([x1, y0, z0], [x1, y0, z1], [x1, y1, cz], [1, 0, 0], g);
    } else {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + rh;
      const l = Math.hypot(w / 2, rh);
      this.quad([x1, y0, z0], [x1, y0, z1], [cx, y1, z1], [cx, y1, z0], [rh / l, w / 2 / l, 0], k);
      this.quad([x0, y0, z0], [x0, y0, z1], [cx, y1, z1], [cx, y1, z0], [-rh / l, w / 2 / l, 0], k);
      this.tri([x0, y0, z1], [x1, y0, z1], [cx, y1, z1], [0, 0, 1], g);
      this.tri([x0, y0, z0], [x1, y0, z0], [cx, y1, z0], [0, 0, -1], g);
    }
  }
  /** an upright cylinder (or cone, if r2 is 0) */
  cyl(cx, y0, cz, r, hgt, h, n = 8, r2 = r) {
    const k = col(h);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const p = (a, rr, y) => [cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr];
      const nn = [Math.cos(am), (r - r2) / hgt * 0.5, Math.sin(am)];
      this.quad(p(a0, r, y0), p(a1, r, y0), p(a1, r2, y0 + hgt), p(a0, r2, y0 + hgt), nn, k);
      if (r2 > 0) this.tri([cx, y0 + hgt, cz], p(a0, r2, y0 + hgt), p(a1, r2, y0 + hgt), [0, 1, 0], k);
    }
  }
  /** a flat disc */
  disc(cx, cz, r, y, h, n = 16) {
    const k = col(h);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      this.tri([cx, y, cz], [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r], [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r], [0, 1, 0], k);
    }
  }
  /** copy another Geo's triangles in, turned by yaw and moved to (cx, cz); returns the first new vertex */
  append(src, cx, cz, yaw = 0) {
    const v0 = this.p.length / 3, cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (let i = 0; i < src.p.length; i += 3) {
      const x = src.p[i], y = src.p[i + 1], z = src.p[i + 2];
      this.p.push(cx + x * cs + z * sn, y, cz - x * sn + z * cs);
      const nx = src.n[i], ny = src.n[i + 1], nz = src.n[i + 2];
      this.n.push(nx * cs + nz * sn, ny, -nx * sn + nz * cs);
      this.c.push(src.c[i], src.c[i + 1], src.c[i + 2]);
      this.f.push(src.f[i / 3] ?? 0);
    }
    return v0;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('pat', new THREE.Float32BufferAttribute(this.f, 1));
    g.computeBoundingSphere();
    return g;
  }
  mesh(mat = vcMat, shadows = true) {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = shadows;
    m.receiveShadow = true;
    return m;
  }
}
