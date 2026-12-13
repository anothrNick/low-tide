// Things in the world that break: street lamps and telephone poles that topple, hydrants that burst,
// bins, benches and paper boxes that go flying, and building windows and walls that crack and shatter.
import { THREE, S, Geo, vcMat, col, rnd, pick, clamp } from './core.js';
import { W, circle, query } from './world.js';

const CELL = 10;
const hkey = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
let scene = null;
export function initProps(sc) {
  scene = sc;
  W.props = []; W.windows = new Map(); W.spans = []; W.geysers = [];
}

// --- a growing pile of decals (broken windows, cracks, bullet holes), one draw call ----------------
class Decals {
  constructor(cap) {
    this.cap = cap; this.n = 0;
    this.g = new THREE.BufferGeometry();
    for (const [k, s] of [['position', 3], ['normal', 3], ['color', 3], ['pat', 1]]) this.g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(cap * s), s));
    this.g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.g, vcMat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }
  add(geo) {
    const m = geo.p.length / 3;
    if (this.n + m > this.cap) this.n = 0; // wrap round: the oldest marks go first
    const P = this.g.attributes.position, N = this.g.attributes.normal, C = this.g.attributes.color;
    P.array.set(geo.p, this.n * 3); N.array.set(geo.n, this.n * 3); C.array.set(geo.c, this.n * 3);
    this.n += m;
    this.g.setDrawRange(0, Math.max(this.n, this.g.drawRange.count));
    for (const a of [P, N, C]) a.needsUpdate = true;
  }
}
let decals = null;
export function finishProps() {
  decals = new Decals(60000);
  scene.add(decals.mesh);
  for (const sp of W.spans) writeSpan(sp);
  W.wireGeo.attributes.position.needsUpdate = true;
}

// --- props ---------------------------------------------------------------------------------------
// need: the speed a car must hit it at to knock it over. keep: how much of the car's speed survives.
const KINDS = {
  lamp: { need: 6.5, keep: 0.72, r: 0.25, topple: true, h: 7 },
  pole: { need: 8.5, keep: 0.66, r: 0.25, topple: true, h: 7.6 },
  hydrant: { need: 2.5, keep: 0.93, r: 0.24, fly: true },
  bin: { need: 1.5, keep: 0.97, r: 0.32, fly: true },
  bench: { need: 2.5, keep: 0.92, r: 0.55, fly: true },
  news: { need: 2, keep: 0.95, r: 0.3, fly: true },
  cone: { need: 0.5, keep: 0.99, r: 0.22, fly: true },
  meter: { need: 2, keep: 0.96, r: 0.15, fly: true },
};
function prop(kind, x, z, build, yaw = 0, extra = {}) {
  const k = KINDS[kind], g = new Geo();
  build(g);
  const mesh = g.mesh();
  const grp = new THREE.Group();
  grp.add(mesh);
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  scene.add(grp);
  const c = circle(x, z, k.r);
  const p = { kind, k, x, z, grp, c, state: 'up', th: 0, om: 0, ax: null, ...extra };
  c.prop = p;
  W.props.push(p);
  return p;
}

export function lamp(x, z, arms) {
  const pools = [];
  const p = prop('lamp', x, z, (g) => {
    g.cyl(0, 0, 0, 0.13, 7, 0x4a4a55, 6);
    g.box(0, 0.3, 0, 0.4, 0.6, 0.4, 0x4a4a55);
    for (const a of arms) {
      g.box(a[0] * 1.1, 6.9, a[1] * 1.1, Math.abs(a[0]) * 2.2 + 0.12, 0.12, Math.abs(a[1]) * 2.2 + 0.12, 0x4a4a55);
      g.box(a[0] * 2.1, 6.75, a[1] * 2.1, 0.7, 0.2, 0.7, 0x4a4a55);
      g.box(a[0] * 2.1, 6.62, a[1] * 2.1, 0.5, 0.06, 0.5, 0xfff1c0);
    }
  });
  for (const a of arms) { pools.push(W.pools.length); W.pools.push([x + a[0] * 2.6, z + a[1] * 2.6]); }
  p.pools = pools;
  return p;
}
export function pole(x, z) {
  const p = prop('pole', x, z, (g) => {
    g.box(0, 3.8, 0, 0.3, 7.6, 0.3, 0x6b4a35);
    g.box(0, 7.2, 0, 0.15, 0.15, 2.2, 0x6b4a35);
    for (const dz of [-0.9, 0, 0.9]) g.box(0, 7.32, dz, 0.1, 0.12, 0.1, 0xd8d3c6);
    g.cyl(0.22, 6.2, 0, 0.18, 0.5, 0x8a8f98, 6);
  });
  return p;
}
export function hydrant(x, z) {
  return prop('hydrant', x, z, (g) => {
    g.cyl(0, 0, 0, 0.17, 0.62, 0xd2473f, 7);
    g.cyl(0, 0.62, 0, 0.13, 0.12, 0xd2473f, 7, 0.05);
    g.box(0, 0.42, 0, 0.5, 0.11, 0.11, 0xb83a33);
    g.box(0, 0.05, 0, 0.42, 0.1, 0.42, 0xb83a33);
  });
}
export function bin(x, z) {
  return prop('bin', x, z, (g) => {
    g.cyl(0, 0, 0, 0.3, 0.9, 0x3f6a55, 8);
    g.cyl(0, 0.9, 0, 0.33, 0.08, 0x2f5040, 8);
  });
}
export function bench(x, z, yaw) {
  return prop('bench', x, z, (g) => {
    g.box(0, 0.45, 0, 1.8, 0.08, 0.5, 0x9b6b43);
    g.box(0, 0.8, -0.24, 1.8, 0.35, 0.06, 0x9b6b43);
    for (const s of [-0.75, 0.75]) g.box(s, 0.4, 0, 0.08, 0.8, 0.5, 0x3a3744);
  }, yaw);
}
export function newsBox(x, z, c = 0x3f6fa3) {
  return prop('news', x, z, (g) => {
    g.box(0, 0.55, 0, 0.5, 0.75, 0.45, c);
    g.box(0, 0.75, 0.23, 0.36, 0.25, 0.02, 0xd8e4ee);
    for (const s of [-0.18, 0.18]) g.box(s, 0.09, 0, 0.06, 0.18, 0.4, 0x3a3744);
  });
}
export function cone(x, z) {
  return prop('cone', x, z, (g) => {
    g.box(0, 0.03, 0, 0.42, 0.06, 0.42, 0xf07a2a);
    g.cyl(0, 0.06, 0, 0.17, 0.6, 0xf07a2a, 6, 0.03);
    g.cyl(0, 0.3, 0, 0.12, 0.12, 0xf1efe8, 6, 0.1);
  });
}
export function meter(x, z) {
  return prop('meter', x, z, (g) => {
    g.box(0, 0.55, 0, 0.08, 1.1, 0.08, 0x5a5f66);
    g.box(0, 1.2, 0, 0.24, 0.3, 0.18, 0x8a8f98);
  });
}

// --- telephone wires between poles ---------------------------------------------------------------
const SEG = 6, DZ = [-0.9, 0, 0.9];
export function wire(a, b) { W.spans.push({ a, b, off: W.spans.length * DZ.length * SEG * 2 }); }
export function buildWireMesh() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(W.spans.length * DZ.length * SEG * 2 * 3), 3));
  W.wireGeo = g;
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1e1628 }));
  m.frustumCulled = false;
  scene.add(m);
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function writeSpan(sp) {
  const arr = W.wireGeo.attributes.position.array;
  let o = sp.off * 3;
  sp.a.grp.updateMatrixWorld(); sp.b.grp.updateMatrixWorld();
  for (const dz of DZ) {
    sp.a.grp.localToWorld(_a.set(0, 7.25, dz));
    sp.b.grp.localToWorld(_b.set(0, 7.25, dz));
    const sag = sp.a.state === 'up' && sp.b.state === 'up' ? 0.7 : 1.6;
    for (let s = 0; s < SEG; s++) for (const t of [s / SEG, (s + 1) / SEG]) {
      arr[o++] = _a.x + (_b.x - _a.x) * t;
      arr[o++] = Math.max(0.06, _a.y + (_b.y - _a.y) * t - Math.sin(t * Math.PI) * sag);
      arr[o++] = _a.z + (_b.z - _a.z) * t;
    }
  }
}

// --- knocking things over ------------------------------------------------------------------------
/** a car (or a blast) hits a prop: returns true if it gave way */
export function hitProp(p, vx, vz, speed, force = false) {
  if (p.state !== 'up') return true;
  if (!force && speed < p.k.need) return false;
  p.c.off = true;
  const l = Math.hypot(vx, vz) || 1, dx = vx / l, dz = vz / l;
  if (p.k.topple) {
    p.state = 'falling';
    p.dx = dx; p.dz = dz;
    p.ax = new THREE.Vector3(dz, 0, -dx).normalize();
    p.om = clamp(speed * 0.06, 0.25, 1.6);
    p.q0 = p.grp.quaternion.clone();
    S.sound?.('clang', p.x, p.z);
    S.fx.sparks(p.x, 0.6, p.z);
    if (p.kind === 'lamp') lampOff(p);
  } else {
    // small things go flying, as debris
    p.state = 'gone';
    W.props.splice(W.props.indexOf(p), 1);
    const up = p.kind === 'bench' ? 2 : 4;
    S.debris.push({ mesh: p.grp, vx: vx * rnd(0.7, 1.1) + rnd(-1, 1), vy: rnd(up * 0.6, up) + speed * 0.12, vz: vz * rnd(0.7, 1.1) + rnd(-1, 1), spin: rnd(-9, 9), life: rnd(25, 40) });
    S.sound?.(p.kind === 'hydrant' || p.kind === 'meter' ? 'clang' : 'punch', p.x, p.z);
    if (p.kind === 'hydrant') W.geysers.push({ x: p.x, z: p.z, t: rnd(14, 22) });
    if (p.kind === 'bin') for (let i = 0; i < 14; i++) S.fx.emit(p.x, 0.8, p.z, vx * 0.4 + rnd(-2, 2), rnd(1, 4), vz * 0.4 + rnd(-2, 2), rnd(0.6, 1.2), pick([[0.9, 0.9, 0.85], [0.55, 0.5, 0.4], [0.35, 0.55, 0.4]]), [0.4, 0.38, 0.34], 2, 2, 12);
    if (p.kind === 'news') for (let i = 0; i < 10; i++) S.fx.emit(p.x, 0.8, p.z, vx * 0.3 + rnd(-2, 2), rnd(2, 5), vz * 0.3 + rnd(-2, 2), rnd(1, 2), [0.95, 0.95, 0.92], [0.8, 0.8, 0.78], 2, 2, 5);
  }
  return true;
}
function lampOff(p) {
  const P = W.poolMesh.geometry.attributes.position;
  for (const i of p.pools) for (let v = 0; v < 6; v++) P.setY(i * 6 + v, -50);
  P.needsUpdate = true;
  p.dead = true;
}
/** everything near a blast is thrown outwards */
export function blastProps(x, z, r) {
  for (const p of W.props.slice()) {
    const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
    if (d > r || p.state !== 'up') continue;
    const s = (r - d) * 2.2 + 4;
    hitProp(p, (dx / (d || 1)) * s, (dz / (d || 1)) * s, s, true);
  }
  breakWindowsNear(x, 2, z, r + 2, 6);
}

export function updateProps(dt) {
  for (const p of W.props) {
    if (p.state !== 'falling') continue;
    // a pole pivoting on its foot: gravity pulls harder the further over it goes
    const lim = Math.PI / 2 - (p.kind === 'lamp' ? 0.08 : 0.04);
    p.om += (9.8 * 1.5 / p.k.h) * Math.sin(Math.max(p.th, 0.05)) * dt;
    p.th += p.om * dt;
    if (p.th >= lim) {
      p.th = lim;
      if (p.om > 0.6) { p.om *= -0.22; S.sound?.('clang', p.x + p.dx * p.k.h, p.z + p.dz * p.k.h); S.fx.sparks(p.x + p.dx * p.k.h * 0.9, 0.3, p.z + p.dz * p.k.h * 0.9); }
      else { p.om = 0; p.state = 'down'; }
      const d = Math.hypot(p.x - S.focus.x, p.z - S.focus.z);
      if (d < 30) S.shake = Math.max(S.shake, 0.18);
    }
    p.grp.quaternion.setFromAxisAngle(p.ax, p.th).multiply(p.q0);
    if (p.kind === 'pole') for (const sp of W.spans) if (sp.a === p || sp.b === p) { writeSpan(sp); W.wireGeo.attributes.position.needsUpdate = true; }
  }
  for (let i = W.geysers.length - 1; i >= 0; i--) {
    const g = W.geysers[i];
    g.t -= dt;
    if (g.t <= 0) { W.geysers.splice(i, 1); continue; }
    const n = Math.hypot(g.x - S.focus.x, g.z - S.focus.z) < 80 ? 3 : 0;
    for (let k = 0; k < n; k++) S.fx.emit(g.x + rnd(-0.1, 0.1), 0.4, g.z + rnd(-0.1, 0.1), rnd(-1.2, 1.2), rnd(8, 11) * Math.min(1, g.t / 4), rnd(-1.2, 1.2), rnd(0.8, 1.3), [0.85, 0.95, 1], [0.35, 0.65, 0.85], 3, 2, 12);
  }
}

// --- buildings: windows that shatter, walls that crack -------------------------------------------
/** remember a window pane just added to geo `g` (from vertex v0), facing (nx, nz) */
export function bendWindows(f) {
  const all = [...W.windows.values()].flat();
  W.windows.clear();
  for (const w of all) { w.z += f(w.x); const k = hkey(w.x, w.z); if (!W.windows.has(k)) W.windows.set(k, []); W.windows.get(k).push(w); }
  for (const p of W.props) p.z += f(p.x);
}
export function regWindow(g, v0, x, y, z, nx, nz, w = 1.1, h = 1.0, v1 = g.p.length / 3) {
  const k = hkey(x, z);
  if (!W.windows.has(k)) W.windows.set(k, []);
  W.windows.get(k).push({ g, v0, v1, x, y, z, nx, nz, w, h, broken: false });
}
function windowsNear(x, z, r, fn) {
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
    for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      const l = W.windows.get(i * 100003 + j);
      if (l) for (const w of l) if (!w.broken) fn(w);
    }
}
export function breakWindowsNear(x, y, z, r, maxY = 3) {
  let n = 0;
  windowsNear(x, z, r, (w) => {
    if (w.y > maxY + 1 || Math.hypot(w.x - x, w.z - z) > r) return;
    breakWindow(w); n++;
  });
  return n;
}
function breakWindow(w) {
  w.broken = true;
  const geo = w.g.built;
  if (geo) {
    const P = geo.attributes.position;
    for (let i = w.v0; i < w.v1; i++) P.setXYZ(i, w.x, -60, w.z);
    P.needsUpdate = true;
  }
  // the dark hole, with a few teeth of glass left round the frame
  const g = new Geo(), tx = -w.nz, tz = w.nx, o = 0.02;
  const at = (u, v, out = o) => [w.x + tx * u * w.w / 2 + w.nx * out, w.y + v * w.h / 2, w.z + tz * u * w.w / 2 + w.nz * out];
  const n = [w.nx, 0, w.nz];
  g.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), n, col(0x15121c));
  const glass = col(0x9fc8de);
  for (let i = 0; i < 5; i++) {
    const side = Math.floor(Math.random() * 4), t = rnd(-0.8, 0.6), l = rnd(0.2, 0.45), d = rnd(0.25, 0.6);
    const pts = side === 0 ? [at(t, -1, 0.03), at(t + l, -1, 0.03), at(t + l * 0.4, -1 + d, 0.03)]
      : side === 1 ? [at(t, 1, 0.03), at(t + l, 1, 0.03), at(t + l * 0.6, 1 - d, 0.03)]
      : side === 2 ? [at(-1, t, 0.03), at(-1, t + l, 0.03), at(-1 + d, t + l * 0.5, 0.03)]
      : [at(1, t, 0.03), at(1, t + l, 0.03), at(1 - d, t + l * 0.5, 0.03)];
    g.tri(pts[0], pts[1], pts[2], n, glass);
  }
  decals?.add(g);
  for (let i = 0; i < 12; i++) S.fx.emit(w.x + w.nx * 0.2 + rnd(-0.4, 0.4), w.y + rnd(-0.4, 0.4), w.z + w.nz * 0.2 + rnd(-0.4, 0.4), w.nx * rnd(1, 3) + rnd(-1, 1), rnd(0, 2), w.nz * rnd(1, 3) + rnd(-1, 1), rnd(0.4, 0.9), [0.85, 0.95, 1], [0.5, 0.7, 0.8], 2, 1, 14);
  S.sound?.('glass', w.x, w.z);
}
/** a bullet hits a wall at (x, y, z), the wall facing (nx, nz) */
export function wallShot(x, y, z, nx, nz) {
  let hit = null;
  windowsNear(x, z, 1.5, (w) => {
    if (hit) return;
    const along = (x - w.x) * -w.nz + (z - w.z) * w.nx, off = (x - w.x) * w.nx + (z - w.z) * w.nz;
    if (Math.abs(along) < w.w / 2 + 0.15 && Math.abs(off) < 0.6 && Math.abs(y - w.y) < w.h / 2 + 0.3) hit = w;
  });
  if (hit) { breakWindow(hit); return; }
  const g = new Geo(), tx = -nz, tz = nx, s = 0.07;
  const at = (u, v) => [x + tx * u + nx * 0.03, y + v, z + tz * u + nz * 0.03];
  g.quad(at(-s, -s), at(s, -s), at(s, s), at(-s, s), [nx, 0, nz], col(0x2a2630));
  decals?.add(g);
}
/** a car slams into a building: cracks, chunks of wall, and any windows near the hit go */
export function wallCrash(x, z, nx, nz, speed, wallCol = 0xd8d0c0) {
  if (speed < 7) return;
  const n = breakWindowsNear(x, 1.5, z, 1.2 + speed * 0.12, 2.5);
  const g = new Geo(), tx = -nz, tz = nx, k = col(0x3a3440), cy = rnd(0.7, 1.2);
  const arms = 4 + Math.floor(speed / 6);
  for (let i = 0; i < arms; i++) {
    // a zig-zag crack out from the impact
    let u = 0, v = 0, a = rnd(0, Math.PI * 2);
    const len = rnd(0.6, 0.9) + speed * 0.05;
    for (let s = 0; s < 4; s++) {
      a += rnd(-0.7, 0.7);
      const l = len / 4, u2 = u + Math.cos(a) * l, v2 = Math.max(-cy + 0.05, v + Math.sin(a) * l), wdt = 0.05 * (1 - s / 5);
      const P = (uu, vv, ww) => [x + tx * uu + nx * 0.035, cy + vv + ww, z + tz * uu + nz * 0.035];
      g.quad(P(u, v, -wdt), P(u2, v2, -wdt), P(u2, v2, wdt), P(u, v, wdt), [nx, 0, nz], k);
      u = u2; v = v2;
    }
  }
  g.quad([x + tx * -0.35 + nx * 0.04, cy - 0.3, z + tz * -0.35 + nz * 0.04], [x + tx * 0.35 + nx * 0.04, cy - 0.3, z + tz * 0.35 + nz * 0.04], [x + tx * 0.35 + nx * 0.04, cy + 0.3, z + tz * 0.35 + nz * 0.04], [x + tx * -0.35 + nx * 0.04, cy + 0.3, z + tz * -0.35 + nz * 0.04], [nx, 0, nz], col(0x5a5260));
  decals?.add(g);
  const chunks = Math.min(8, 2 + Math.floor(speed / 5));
  for (let i = 0; i < chunks; i++) {
    const s = rnd(0.15, 0.4), cg = new Geo();
    cg.box(0, 0, 0, s, s * rnd(0.5, 1), s, Math.random() < 0.7 ? wallCol : 0x8a8490);
    const m = cg.mesh();
    m.position.set(x + nx * 0.3, rnd(0.4, 1.6), z + nz * 0.3);
    scene.add(m);
    S.debris.push({ mesh: m, vx: nx * rnd(1, 4) + tx * rnd(-3, 3), vy: rnd(1, 4), vz: nz * rnd(1, 4) + tz * rnd(-3, 3), spin: rnd(-8, 8), life: rnd(20, 30) });
  }
  for (let i = 0; i < 16; i++) S.fx.emit(x + nx * 0.3, rnd(0.3, 1.8), z + nz * 0.3, nx * rnd(0.5, 2) + rnd(-1, 1), rnd(0, 1.5), nz * rnd(0.5, 2) + rnd(-1, 1), rnd(0.8, 1.6), [0.85, 0.82, 0.76], [0.7, 0.68, 0.64], 4, 7, 0);
  return n;
}
export { query };
