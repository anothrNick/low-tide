// Pelican Key: a long thin island with a highway down the middle, businesses along it, houses on the
// back streets, a beach on one side and docks on the other. Built once, in code.
import { THREE, T, Geo, vcMat, shadowOnly, spriteCaster, hexCut, snapTo, mulberry, rnd, pick, clamp, camQ } from './core.js';
import * as PIX from './pix.js';
import * as P from './props.js';
import { mainLand, mainF, buildMainland, drawMainlandMap } from './mainland.js';

export const XS = [-225, -135, -45, 45, 135, 225];
export const HWH = 8, STH = 4, NZ = -48, SZ = 42, BR = 430;
const XB = [-300, -225, -135, -45, 45, 135, 225, 300];
export const SANDBAR = { x: 300, z: 185, r: 22 };

const C = {
  grass: 0x7db552, grass2: 0x64993f, grass3: 0x8fc460, sand: 0xead59b, sand2: 0xd4b97c, road: 0x5f5b6b,
  lot: 0xc8bc9f, walk: 0xd9d1bd, line: 0xf2f0e6, yellow: 0xe9c54a, water: 0x30b4b0, shallow: 0x5cccc0,
  wood: 0x9b6b43, wood2: 0x7c5233, white: 0xf1efe8, metal: 0x9aa3ad, dark: 0x3a3744, window: 0x2d3a52,
};
const WALLS = [0xf0e3c4, 0xa9cbe0, 0xf3d6c8, 0xc8e2c3, 0xf6f1e4, 0xd9c8e8, 0xf4e08f, 0xb8d8d0, 0xe8b9a0];
const ROOFS = [0xa65a3e, 0x8f969f, 0x5f8c82, 0x7a5a48, 0xb0704c, 0x6b7a8f];
const DOORS = [0x6b4a35, 0xd2473f, 0x3f6fa3, 0x2f7a62, 0xf1efe8];

export const W = {
  nodes: {}, kind: {}, edges: [], cols: [], grid: new Map(), walk: [], loops: [], cross: new Map(),
  parking: [], police: [], places: {}, footprints: [], tint: [], signs: [], pools: [], occ: new Set(), stuff: [], parks: [],
};
let G, WG, PG, scene, r;

// --- the land ------------------------------------------------------------------------------------
const cap = (x) => { const a = Math.abs(x) - 280; return a <= 0 ? 0 : (a * a) / 2500 * 90; };
export const coastN = (x) => -90 + 5 * Math.sin(0.021 * x) + 4 * Math.sin(0.053 * x + 1.3) + cap(x);
export const coastS = (x) => 82 + 4 * Math.sin(0.017 * x + 2) + 3 * Math.sin(0.061 * x) - cap(x);
// the mainland across the east bridge, where the city is
export const CITY = { x0: 438, x1: 820, z0: -190, z1: 190 };
export const cityShore = (z) => CITY.x0 + 2 * Math.sin(z * 0.07);
export function isLand(x, z) {
  if (W.warped) z -= TW(x);
  if (Math.abs(x) < 345 && z > coastN(x) && z < coastS(x)) return true;
  if (x > cityShore(z) && x < CITY.x1 && z > CITY.z0 && z < CITY.z1) return true;
  if (mainLand(x, z)) return true;
  return Math.hypot(x - SANDBAR.x, z - SANDBAR.z) < SANDBAR.r;
}
export function walkable(x, z) {
  if (isLand(x, z)) return true;
  if (W.warped) z -= TW(x);
  const list = walkCell(x, z);
  if (list) for (const w of list) if (x >= w[0] && x <= w[2] && z >= w[1] && z <= w[3]) return true;
  return false;
}
// walkways (docks, piers, bridge decks) looked up by a 20 m grid
let _wn = -1;
const _wg = new Map();
function walkCell(x, z) {
  if (_wn !== W.walk.length) {
    _wn = W.walk.length;
    _wg.clear();
    for (const w of W.walk) for (let i = Math.floor(w[0] / 20); i <= Math.floor(w[2] / 20); i++) for (let j = Math.floor(w[1] / 20); j <= Math.floor(w[3] / 20); j++) {
      const k = i * 7919 + j;
      if (!_wg.has(k)) _wg.set(k, []);
      _wg.get(k).push(w);
    }
  }
  return _wg.get(Math.floor(x / 20) * 7919 + Math.floor(z / 20));
}
export const isBeach = (x, z) => (W.warped ? z - TW(x) : z) > beachZ(x) && isLand(x, z);

// --- static colliders ----------------------------------------------------------------------------
const CELL = 10;
const key = (i, j) => i * 100003 + j;
function addCol(c, x0, z0, x1, z1) {
  const id = W.cols.length;
  W.cols.push(c);
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = key(i, j);
      if (!W.grid.has(k)) W.grid.set(k, []);
      W.grid.get(k).push(id);
    }
}
export function rect(x0, z0, x1, z1) { const c = { t: 0, x0, z0, x1, z1, s: 0 }; addCol(c, x0, z0, x1, z1); return c; }
/** a box turned by yaw (the same turn Geo.box uses): half sizes hx along its own x, hz along its own z */
export function obb(cx, cz, hx, hz, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw), ex = Math.abs(hx * cs) + Math.abs(hz * sn), ez = Math.abs(hx * sn) + Math.abs(hz * cs);
  const c = { t: 2, cx, cz, hx, hz, cs, sn, yaw, s: 0 };
  addCol(c, cx - ex, cz - ez, cx + ex, cz + ez);
  return c;
}
export function circle(x, z, rr) { const c = { t: 1, x, z, r: rr, s: 0 }; addCol(c, x - rr, z - rr, x + rr, z + rr); return c; }
let stamp = 0;
const _q = [];
export function query(x, z, rad) {
  stamp++;
  _q.length = 0;
  for (let i = Math.floor((x - rad) / CELL); i <= Math.floor((x + rad) / CELL); i++)
    for (let j = Math.floor((z - rad) / CELL); j <= Math.floor((z + rad) / CELL); j++) {
      const l = W.grid.get(key(i, j));
      if (!l) continue;
      for (const id of l) {
        const c = W.cols[id];
        if (c.s !== stamp) { c.s = stamp; if (!c.off) _q.push(c); }
      }
    }
  return _q;
}
/** contacts of a circle with the statics: [{nx, nz, pen, c}] */
export function contacts(x, z, rad) {
  const out = [];
  for (const c of query(x, z, rad)) {
    if (c.t === 1) {
      const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), rr = rad + c.r;
      if (d < rr && d > 1e-6) out.push({ nx: dx / d, nz: dz / d, pen: rr - d, c });
      continue;
    }
    if (c.t === 2) {
      // into the box's own frame, push out as for a plain rect, and turn the normal back
      const ox = x - c.cx, oz = z - c.cz, lx = ox * c.cs - oz * c.sn, lz = ox * c.sn + oz * c.cs;
      const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz), dx = lx - qx, dz = lz - qz, d2 = dx * dx + dz * dz;
      if (d2 > rad * rad) continue;
      let nlx, nlz, pen;
      if (d2 > 1e-9) { const d = Math.sqrt(d2); nlx = dx / d; nlz = dz / d; pen = rad - d; }
      else {
        const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
        if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; pen = px + rad; } else { nlx = 0; nlz = Math.sign(lz) || 1; pen = pz + rad; }
      }
      out.push({ nx: nlx * c.cs + nlz * c.sn, nz: -nlx * c.sn + nlz * c.cs, pen, c });
      continue;
    }
    const cx = clamp(x, c.x0, c.x1), cz = clamp(z, c.z0, c.z1);
    const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
    if (d2 > rad * rad) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      out.push({ nx: dx / d, nz: dz / d, pen: rad - d, c });
    } else {
      const l = x - c.x0, rgt = c.x1 - x, t = z - c.z0, b = c.z1 - z, m = Math.min(l, rgt, t, b);
      if (m === l) out.push({ nx: -1, nz: 0, pen: l + rad, c });
      else if (m === rgt) out.push({ nx: 1, nz: 0, pen: rgt + rad, c });
      else if (m === t) out.push({ nx: 0, nz: -1, pen: t + rad, c });
      else out.push({ nx: 0, nz: 1, pen: b + rad, c });
    }
  }
  return out;
}
export function insideCol(c, x, z) {
  if (c.t === 0) return x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1;
  if (c.t === 2) { const ox = x - c.cx, oz = z - c.cz; return Math.abs(ox * c.cs - oz * c.sn) < c.hx && Math.abs(ox * c.sn + oz * c.cs) < c.hz; }
  return Math.hypot(x - c.x, z - c.z) < c.r;
}
/** is the straight line from a to b clear of buildings? */
/** a walking route round buildings and fences on a one-metre grid (A*), or null; for cops on foot */
export function footPath(ax, az, bx, bz, blockedAt = null) {
  const x0 = Math.floor(Math.min(ax, bx) - 24), z0 = Math.floor(Math.min(az, bz) - 24);
  const nx = Math.min(110, Math.ceil(Math.max(ax, bx) + 24 - x0)), nz = Math.min(110, Math.ceil(Math.max(az, bz) + 24 - z0));
  const pass = new Int8Array(nx * nz).fill(-1);
  const ok = (i, j) => {
    const k = j * nx + i;
    if (pass[k] < 0) { const x = x0 + i + 0.5, z = z0 + j + 0.5; pass[k] = walkable(x, z) && !contacts(x, z, 0.4).some((c) => !c.c.prop) && !(blockedAt && blockedAt(x, z)) ? 1 : 0; }
    return pass[k] === 1;
  };
  const si = clampI(Math.floor(ax - x0), nx), sj = clampI(Math.floor(az - z0), nz);
  let gi = clampI(Math.floor(bx - x0), nx), gj = clampI(Math.floor(bz - z0), nz);
  // someone pressed up against a wall stands in a 'blocked' cell: aim for the nearest open one
  if (!ok(gi, gj)) {
    let best = null;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const a = gi + di, b = gj + dj;
      if (a >= 0 && b >= 0 && a < nx && b < nz && ok(a, b) && (!best || di * di + dj * dj < best[2])) best = [a, b, di * di + dj * dj];
    }
    if (!best) return null;
    [gi, gj] = best;
  }
  const g = new Float32Array(nx * nz).fill(1e9), from = new Int32Array(nx * nz).fill(-1);
  const heap = [], push = (k, f) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const s = sj * nx + si, goal = gj * nx + gi;
  g[s] = 0; push(s, 0);
  let steps = 0;
  while (heap.length && steps++ < 9000) {
    const [, k] = pop();
    if (k === goal) break;
    const i = k % nx, j = (k - i) / nx;
    for (const [di, dj, w] of NB8) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz || !ok(a, b)) continue;
      if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue; // no cutting corners
      const kk = b * nx + a, ng = g[k] + w;
      if (ng < g[kk]) { g[kk] = ng; from[kk] = k; push(kk, ng + Math.hypot(a - gi, b - gj)); }
    }
  }
  if (from[goal] < 0) return null;
  const pts = [];
  for (let k = goal; k !== s && k >= 0; k = from[k]) pts.push([x0 + (k % nx) + 0.5, z0 + Math.floor(k / nx) + 0.5]);
  return pts.reverse().filter((_, i, a) => i % 3 === 2 || i === a.length - 1);
}
const NB8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
const clampI = (v, n) => Math.max(0, Math.min(n - 1, v));
export function clearLine(ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 2);
  for (let i = 1; i < n; i++) {
    const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
    for (const c of query(x, z, 0)) if (c.tall && insideCol(c, x, z)) return false;
  }
  return true;
}

function occupy(x0, z0, x1, z1) {
  for (let i = Math.floor(x0 / 2); i <= Math.floor(x1 / 2); i++)
    for (let j = Math.floor(z0 / 2); j <= Math.floor(z1 / 2); j++) W.occ.add(i * 10007 + j);
}
const free = (x, z) => !W.occ.has(Math.floor(x / 2) * 10007 + Math.floor(z / 2));

// --- road graph ----------------------------------------------------------------------------------
function node(id, x, z) { W.nodes[id] = { id, x, z, nbrs: [] }; }
function link(a, b, k) {
  W.nodes[a].nbrs.push(b);
  W.nodes[b].nbrs.push(a);
  W.kind[a + '>' + b] = k;
  W.kind[b + '>' + a] = k;
  W.edges.push({ a, b, k });
}
// hw four-lane highway, st town street, rd rural two-lane, dt dirt road
const HALF = { hw: HWH, st: STH, rd: 4.5, dt: 3.2 }, LANES = { hw: [2.75, 6.25], st: [2], rd: [2.2], dt: [1.5] }, SPEED = { hw: 17, st: 11, rd: 15, dt: 8 };
export const half = (k) => HALF[k] ?? STH;
export const lanes = (a, b) => LANES[W.kind[a + '>' + b]] ?? [2];
export const speedOf = (a, b) => SPEED[W.kind[a + '>' + b]] ?? 11;
export function dir(a, b) {
  const A = W.nodes[a], B = W.nodes[b], l = Math.hypot(B.x - A.x, B.z - A.z);
  return { x: (B.x - A.x) / l, z: (B.z - A.z) / l };
}
/** how far from a junction's centre a lane on the edge towards `other` starts */
export function clearAt(id, other) {
  const n = W.nodes[id];
  if (n.nbrs.length === 1) return 16;
  const d = dir(id, other);
  let m = 0;
  for (const o of n.nbrs) {
    if (o === other) continue;
    const e = dir(id, o);
    if (Math.abs(e.x * d.x + e.z * d.z) < 0.5) m = Math.max(m, half(W.kind[id + '>' + o]));
  }
  return m + 1;
}
export function nearestNode(x, z, filter) {
  let best = null, bd = 1e9;
  for (const id in W.nodes) {
    const n = W.nodes[id];
    if (filter && !filter(n)) continue;
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}
/** shortest road route from node a to node b, as node ids (not including a) */
export function route(a, b) {
  const dist = new Map([[a, 0]]), prev = new Map(), done = new Set(), h = [[0, a]];
  const push = (e) => { h.push(e); let i = h.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (h[q][0] <= h[i][0]) break; [h[q], h[i]] = [h[i], h[q]]; i = q; } };
  const pop = () => {
    const top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      for (let i = 0; ;) { const l = 2 * i + 1, rr = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (rr < h.length && h[rr][0] < h[m][0]) m = rr; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; }
    }
    return top;
  };
  while (h.length) {
    const [d, u] = pop();
    if (done.has(u)) continue;
    done.add(u);
    if (u === b) break;
    const U = W.nodes[u];
    for (const v of U.nbrs) {
      const V = W.nodes[v], nd = d + Math.hypot(U.x - V.x, U.z - V.z);
      if (!dist.has(v) || nd < dist.get(v)) { dist.set(v, nd); prev.set(v, u); push([nd, v]); }
    }
  }
  const out = [];
  let c = b;
  while (c !== a && c !== undefined) { out.unshift(c); c = prev.get(c); }
  return c === a ? out : [];
}
/** the road edge nearest a point, directed the way the heading (fx, fz) points */
export function nearestEdge(x, z, fx, fz) {
  let best = null, bd = 1e9;
  for (const e of W.edges) {
    const A = W.nodes[e.a], B = W.nodes[e.b];
    const ex = B.x - A.x, ez = B.z - A.z, l2 = ex * ex + ez * ez;
    const t = clamp(((x - A.x) * ex + (z - A.z) * ez) / l2, 0, 1);
    const d = Math.hypot(A.x + ex * t - x, A.z + ez * t - z);
    if (d < bd) { bd = d; best = { e, t, d }; }
  }
  const d = dir(best.e.a, best.e.b);
  return d.x * fx + d.z * fz >= 0 ? { a: best.e.a, b: best.e.b, d: best.d } : { a: best.e.b, b: best.e.a, d: best.d };
}

// --- helpers for building things -----------------------------------------------------------------
const _sm = new Map();
function spriteMat(t) {
  let m = _sm.get(t);
  if (!m) {
    m = hexCut(new THREE.SpriteMaterial({ map: t, alphaTest: 0.5, transparent: false }), true);
    _sm.set(t, m);
    W.tint.push(m);
  }
  return m;
}
export function addSprite(t, x, z, y = 0) {
  const s = new THREE.Sprite(spriteMat(t));
  s.scale.set(t.image.width * T, t.image.height * T, 1);
  s.center.set(0.5, 0);
  snapTo(s, x, y, z);
  scene.add(s, spriteCaster(t, x, y, z));
  return s;
}

function sign(text, x, y, z, bg = [0.17, 0.24, 0.42], fg = [1, 0.89, 0.48], postFrom = null, postGeo = null) {
  const t = PIX.signTex(text, bg, fg);
  const m = hexCut(new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.5 }));
  W.signs.push(m); // lit after dark
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(t.image.width * T, t.image.height * T), m);
  mesh.quaternion.copy(camQ);
  snapTo(mesh, x, y, z);
  scene.add(mesh);
  if (postFrom !== null) (postGeo ?? G).box(x, (postFrom + y) / 2, z, 0.25, y - postFrom, 0.25, C.dark);
  return mesh;
}

const METAL = new Set([0x8f969f, 0x5f8c82, 0x6b7a8f, 0xc9c9cc]);
const TRIM = 0xf4efe4;
const roofPat = (roof) => (METAL.has(roof) ? 2 : 3);
/** a white frame and sill behind a window; ax 'x' for a window in a wall facing ±z */
function frame(g, x, y, z, ax, s) {
  if (ax === 'x') { g.box(x, y, z - s * 0.01, 1.36, 1.26, 0.06, TRIM); g.box(x, y - 0.6, z + s * 0.06, 1.5, 0.1, 0.2, TRIM); }
  else { g.box(x - s * 0.01, y, z, 0.06, 1.26, 1.36, TRIM); g.box(x + s * 0.06, y - 0.6, z, 0.2, 0.1, 1.5, TRIM); }
}
/** corner boards and the fascia under the eaves of a box building centred at the origin of g */
function trims(g, x, z, w, d, h, pitched, alongX) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(x + sx * (w / 2 + 0.02), h / 2, z + sz * (d / 2 + 0.02), 0.22, h, 0.22, TRIM);
  g.box(x, 0.12, z, w + 0.1, 0.24, d + 0.1, 0x8d8a94);
  if (!pitched) { lip(g, x, z, w, d, h + 0.36); return; }
  if (alongX) for (const s of [-1, 1]) g.box(x, h - 0.02, z + s * (d / 2 + 0.42), w + 0.84, 0.16, 0.1, TRIM);
  else for (const s of [-1, 1]) g.box(x + s * (w / 2 + 0.42), h - 0.02, z, 0.1, 0.16, d + 0.84, TRIM);
}
/** a parapet lip round the edge of a flat roof */
function lip(g, x, z, w, d, y) {
  for (const s of [-1, 1]) { g.box(x, y, z + s * (d / 2 + 0.12), w + 0.46, 0.2, 0.22, TRIM); g.box(x + s * (w / 2 + 0.12), y, z, 0.22, 0.2, d + 0.02, TRIM); }
}
/** a striped canvas awning sloping away from a wall */
function awning(g, x, y, z, w, face, colr, yaw = 0) {
  const n = Math.max(3, Math.round(w / 0.7)), sw = w / n;
  for (let i = 0; i < n; i++) g.box(x - w / 2 + (i + 0.5) * sw, y, z, sw + 0.01, 0.16, 1.8, i % 2 ? TRIM : colr, yaw);
  g.box(x, y - 0.22, z + face * 0.88, w, 0.3, 0.06, colr, yaw);
}

function bld(x, z, w, d, h, wall, roof, o = {}) {
  if (o.inside) return room(x, z, w, d, h, wall, roof, o);
  const face = o.face ?? 1;
  G.with(1, () => G.box(x, h / 2, z, w, h, d, wall));
  let top = h;
  if (o.flat) {
    G.with(4, () => G.box(x, h + 0.15, z, w + 0.3, 0.3, d + 0.3, roof));
    top = h + 0.3;
    if (!o.noac) acUnit(G, x + w * 0.22, h + 0.3, z - d * 0.1);
    if (w > 8 && !o.noac) for (const k of [-1, 1]) G.cyl(x - w * 0.25 + k * 1.2, h + 0.3, z + d * 0.15, 0.22, 0.45, 0x9aa3ad, 6);
  } else {
    const rh = Math.min(w, d) * 0.3;
    G.with(roofPat(roof), () => G.prism(x, h, z, w + 0.8, d + 0.8, rh, roof, w >= d, wall));
    top = h + rh * 0.6;
  }
  trims(G, x, z, w, d, h, !o.flat, w >= d);
  const floors = Math.max(1, Math.floor(h / 3));
  for (let f = 0; f < floors; f++) {
    const wy = 1.6 + f * 3;
    const nw = Math.max(1, Math.floor(w / 3.2));
    for (let i = 0; i < nw; i++) {
      const wx = x - w / 2 + ((i + 0.5) * w) / nw;
      for (const s of [-1, 1]) {
        if (f === 0 && s === face && i === Math.floor(nw / 2)) continue;
        const v0 = WG.p.length / 3;
        WG.box(wx, wy, z + s * (d / 2 + 0.03), 1.1, 1.0, 0.08, C.window);
        P.regWindow(WG, v0, wx, wy, z + s * (d / 2 + 0.07), 0, s);
        frame(G, wx, wy, z + s * (d / 2 + 0.01), 'x', s);
      }
    }
    const nd = Math.max(1, Math.floor(d / 3.4));
    for (let i = 0; i < nd; i++) {
      const wz = z - d / 2 + ((i + 0.5) * d) / nd;
      for (const s of [-1, 1]) {
        const v0 = WG.p.length / 3;
        WG.box(x + s * (w / 2 + 0.03), wy, wz, 0.08, 1.0, 1.1, C.window);
        P.regWindow(WG, v0, x + s * (w / 2 + 0.07), wy, wz, s, 0);
        frame(G, x + s * (w / 2 + 0.01), wy, wz, 'z', s);
      }
    }
  }
  const dx = x + (o.doorX ?? 0);
  G.box(dx, 1.12, z + face * (d / 2 + 0.03), 1.6, 2.34, 0.06, TRIM);
  G.box(dx, 1.05, z + face * (d / 2 + 0.05), 1.3, 2.1, 0.1, o.door ?? 0x6b4a35);
  G.box(dx + 0.42, 1.05, z + face * (d / 2 + 0.11), 0.1, 0.1, 0.06, 0xe9c54a);
  if (o.awning) awning(G, x, 2.8, z + face * (d / 2 + 0.9), Math.max(2, w * 0.8), face, o.awning);
  if (o.sign) sign(o.sign, x, top + 1.6, z + face * d * 0.2, o.bg, o.fg, top - 0.2);
  rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  W.cols[W.cols.length - 1].tall = true;
  W.cols[W.cols.length - 1].h = top + (o.sign ? 2.6 : 0.3);
  W.cols[W.cols.length - 1].col = wall;
  occupy(x - w / 2 - 1.5, z - d / 2 - 1.5, x + w / 2 + 1.5, z + d / 2 + 1.5);
  W.footprints.push([x - w / 2, z - d / 2, w, d]);
  return { x: dx, z: z + face * (d / 2 + 1.0) };
}

function house(x, z, face, edgeZ) {
  const w = rnd(8, 10, r), d = rnd(7, 8, r), wall = pick(WALLS, r), roof = pick(ROOFS, r);
  bld(x, z, w, d, 3.1, wall, roof, { face, door: pick(DOORS, r) });
  G.box(x, 0.15, z + face * (d / 2 + 0.9), 3, 0.3, 1.8, 0xcfc6b4);
  const side = r() < 0.5 ? -1 : 1, dx = x + side * (w / 2 + 2.3);
  const z0 = z - face * d / 2, z1 = edgeZ;
  G.flat(dx, (z0 + z1) / 2, 3.2, Math.abs(z1 - z0), 0.025, C.lot);
  occupy(dx - 1.8, Math.min(z0, z1), dx + 1.8, Math.max(z0, z1));
  W.parking.push({ x: dx, z: z + face * 0.5, yaw: face > 0 ? Math.PI : 0, p: 0.55 });
  const mx = dx + side * 2.3, mz = edgeZ - face * 0.6;
  G.box(mx, 0.5, mz, 0.12, 1.0, 0.12, C.wood2);
  G.box(mx, 1.05, mz, 0.4, 0.3, 0.55, pick([0xd2473f, 0x3a3a44, 0xf1efe8], r));
  if (r() < 0.4) for (let i = -3; i <= 3; i++) G.box(x + i * 1.2, 0.45, edgeZ - face * 0.4, 0.15, 0.9, 0.15, C.white);
  if (r() < 0.4) G.box(x, 0.45, edgeZ - face * 0.4, 8.4, 0.12, 0.08, C.white);
  for (let i = 0; i < 2; i++) addSprite(PIX.bush(Math.floor(r() * 9)), x - side * (w / 2 - 1 - i * 2.2), z + face * (d / 2 + 0.6));
}

function trailer(x, z, stripe) {
  bld(x, z, 11, 3.4, 2.8, 0xf3eee2, 0xc9c9cc, { flat: true, noac: true, face: 1, doorX: -2.5 });
  G.box(x, 1.7, z, 11.06, 0.35, 3.46, stripe);
  G.box(x + 1.5, 2.6, z + 2.6, 5, 0.12, 1.9, stripe);
  for (const px of [x - 0.6, x + 3.6]) G.box(px, 1.3, z + 3.4, 0.1, 2.6, 0.1, C.white);
  G.box(x - 2.5, 0.2, z + 2.2, 1.4, 0.4, 0.9, 0xb5ab98);
  return { x: x - 2.5, z: z + 2.9 };
}

function lot(x0, z0, x1, z1, spotYaw, spotZ) {
  G.flat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.02, C.lot);
  occupy(x0, z0, x1, z1);
  for (let x = x0 + 1.5; x <= x1 - 1.5; x += 2.8) G.flat(x, spotZ, 0.12, 5, 0.035, C.line);
  for (let x = x0 + 2.9; x <= x1 - 2.9; x += 2.8) W.parking.push({ x, z: spotZ, yaw: spotYaw, p: 0.45 });
}

const lamp = (x, z, arms) => P.lamp(x, z, arms);
function acUnit(g, x, y, z) {
  g.box(x, y + 0.45, z, 1.6, 0.9, 1.3, 0xc4c8ce);
  g.box(x, y + 0.92, z, 1.5, 0.04, 1.2, 0x9aa0a8);
  g.cyl(x + 0.3, y + 0.94, z, 0.42, 0.03, 0x4a4a55, 10);
  for (let i = -2; i <= 2; i++) g.box(x - 0.81, y + 0.45, z + i * 0.22, 0.02, 0.7, 0.08, 0x8a9098);
}

function boat(x, z, yaw, c = 0xf4f4f0) {
  G.box(x, -0.1, z, 2.2, 0.9, 5.2, c, yaw);
  G.box(x, 0.38, z, 1.8, 0.08, 4.6, 0xe0d6c0, yaw);
  G.box(x + Math.sin(yaw) * -0.6, 0.75, z + Math.cos(yaw) * -0.6, 1.4, 0.7, 1.5, pick([0x3f6fa3, 0xd2473f, 0x5f8c82], r), yaw);
}

function dock(x, len) {
  const z0 = coastN(x) + 3, z1 = z0 - len;
  G.with(6, () => G.box(x, 0.3, (z0 + z1) / 2, 2.6, 0.18, len, C.wood));
  for (let z = z0 - 1.5; z > z1 + 1; z -= 6) G.cyl(x + 1.15, 0.39, z, 0.18, 0.5, 0x8a6a4a, 6);
  if (r() < 0.6) { G.box(x - 0.7, 0.62, z1 + 1.4, 0.7, 0.45, 0.7, 0x9b6b43); G.box(x - 0.7, 0.86, z1 + 1.4, 0.74, 0.04, 0.74, 0x7c5233); }
  for (let z = z0; z >= z1; z -= 3) for (const s of [-1, 1]) G.cyl(x + s * 1.3, -0.8, z, 0.15, 1.6, C.wood2, 5);
  W.walk.push([x - 1.4, z1, x + 1.4, z0]);
  if (r() < 0.8) boat(x + 3, z0 - len * 0.6, 0);
  if (r() < 0.5) boat(x - 3, z0 - len * 0.4, 0, pick([0xd9e6f0, 0xf4e4c0], r));
}

// --- building it ---------------------------------------------------------------------------------
export function buildWorld(sc) {
  scene = sc;
  const n0 = scene.children.length;
  Geo.bend = true;
  r = mulberry(20260612);
  G = new Geo(); WG = new Geo(); PG = new Geo();
  P.initProps(sc);
  W.windowMat = hexCut(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: vcMat.gradientMap, emissive: 0x000000 }));
  W.interiors = [];
  buildLand();
  buildRoads();
  buildBlocks();
  buildStreetProps();
  buildCity();
  buildMainland({ W, G, WG, C, WALLS, ROOFS, DOORS, chain, ribbon, lineAlong, wallAlong, occupy, free, rect, obb, circle, addSprite, bld, houseAt, trailer, lot, boat, sign, lamp, palmAt, ring, half });
  buildWaterfront();
  buildBeach();
  buildTrees();
  buildLoops();
  buildWires();

  const ground = G.mesh();
  scene.add(ground);
  G.p = G.n = G.c = G.f = [];
  const wm = WG.mesh(W.windowMat, false);
  WG.built = wm.geometry;
  scene.add(wm);
  const proxies = PG.mesh(shadowOnly);
  proxies.receiveShadow = false;
  scene.add(proxies);
  PG.p = PG.n = PG.c = PG.f = [];
  // pools of lamp light, switched on at night
  const pg = new THREE.BufferGeometry(), pos = [], uv = [];
  for (const [x, z] of W.pools) {
    const s = 5.5, y = 0.09;
    pos.push(x - s, y, z - s, x - s, y, z + s, x + s, y, z + s, x - s, y, z - s, x + s, y, z + s, x + s, y, z - s);
    uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  }
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  W.poolMat = new THREE.MeshBasicMaterial({ map: PIX.poolTex(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  W.poolMesh = new THREE.Mesh(pg, W.poolMat);
  W.poolMesh.renderOrder = 2;
  scene.add(W.poolMesh);
  Geo.bend = false;
  bendWorld(n0);
  // the world is big now: cut the merged meshes into tiles so only what's near the camera is drawn
  tileMesh(ground); tileMesh(proxies);
  P.finishProps();
  W.minimap = makeMinimap();
  return W;
}

function tileMesh(mesh, size = 128) {
  const g = mesh.geometry, Pa = g.attributes.position.array, Na = g.attributes.normal.array, Ca = g.attributes.color.array, Fa = g.attributes.pat.array;
  const buckets = new Map();
  for (let t = 0; t < Pa.length / 9; t++) {
    const cx = (Pa[t * 9] + Pa[t * 9 + 3] + Pa[t * 9 + 6]) / 3, cz = (Pa[t * 9 + 2] + Pa[t * 9 + 5] + Pa[t * 9 + 8]) / 3;
    const k = Math.floor(cx / size) * 1000 + Math.floor(cz / size);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(t);
  }
  scene.remove(mesh);
  for (const tris of buckets.values()) {
    const n = tris.length * 3, p = new Float32Array(n * 3), nn = new Float32Array(n * 3), c = new Float32Array(n * 3), f = new Float32Array(n);
    tris.forEach((t, i) => { p.set(Pa.subarray(t * 9, t * 9 + 9), i * 9); nn.set(Na.subarray(t * 9, t * 9 + 9), i * 9); c.set(Ca.subarray(t * 9, t * 9 + 9), i * 9); f.set(Fa.subarray(t * 3, t * 3 + 3), i * 3); });
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    bg.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    bg.setAttribute('color', new THREE.BufferAttribute(c, 3));
    bg.setAttribute('pat', new THREE.BufferAttribute(f, 1));
    bg.computeBoundingSphere();
    const m = new THREE.Mesh(bg, mesh.material);
    m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow;
    scene.add(m);
  }
  g.dispose();
}

function buildLand() {
  // water and the shallows
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshToonMaterial({ color: C.water, gradientMap: vcMat.gradientMap }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.45;
  water.receiveShadow = true;
  scene.add(water);
  const step = 4;
  let prev = null;
  for (let x = -344; x <= 344; x += step) {
    const n = coastN(x), s = coastS(x);
    if (n >= s) { prev = null; continue; }
    if (prev) {
      const [px, pn, ps] = prev;
      G.quad([px, 0, pn], [x, 0, n], [x, 0, s], [px, 0, ps], [0, 1, 0], colA(C.grass));
      // sand skirt down to the water, and the light shallows round the shore
      G.quad([px, 0, pn], [x, 0, n], [x, -1.2, n], [px, -1.2, pn], [0, 0, -1], colA(C.sand2));
      G.quad([px, 0, ps], [x, 0, s], [x, -1.2, s], [px, -1.2, ps], [0, 0, 1], colA(C.sand2));
      G.quad([px, -0.4, pn - 1], [x, -0.4, n - 1], [x, -0.4, n - 9], [px, -0.4, pn - 9], [0, 1, 0], colA(C.shallow));
      G.quad([px, -0.4, ps + 1], [x, -0.4, s + 1], [x, -0.4, s + 9], [px, -0.4, ps + 9], [0, 1, 0], colA(C.shallow));
      // the beach
      const bz = beachZ(x), pbz = beachZ(px);
      if (ps > pbz + 1 && s > bz + 1) G.quad([px, 0.01, pbz], [x, 0.01, bz], [x, 0.01, s], [px, 0.01, ps], [0, 1, 0], colA(C.sand));
      // the north shore is a strip of sand too
      G.quad([px, 0.01, pn], [x, 0.01, n], [x, 0.01, n + 2.5], [px, 0.01, pn + 2.5], [0, 1, 0], colA(C.sand));
    }
    prev = [x, n, s];
  }
  G.cyl(SANDBAR.x, -1.2, SANDBAR.z, SANDBAR.r, 1.22, C.sand, 24);
  G.disc(SANDBAR.x, SANDBAR.z, SANDBAR.r + 8, -0.4, C.shallow, 24);
  // grass: leafy clumps (dark leaves, a lit top), single tufts, and a few flowers
  for (let i = 0; i < 11000; i++) {
    const x = rnd(-330, 330, r), z = rnd(-95, 48, r);
    if (!isLand(x, z) || z < coastN(x) + 3 || z > beachZ(x) - 0.5) continue;
    const k = r();
    if (k < 0.45) {
      const n = 5 + Math.floor(r() * 4), sz = 0.8 + r() * 0.6;
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2 + r(), d = sz * (0.3 + r() * 0.5);
        G.flat(x + Math.cos(a) * d, z + Math.sin(a) * d * 0.8, 0.5, 0.3, 0.012, j % 3 ? C.grass2 : 0x4f8436, a);
      }
      G.flat(x - 0.1, z - 0.15, 0.4, 0.3, 0.014, C.grass3);
      G.flat(x + 0.2, z - 0.1, 0.3, 0.2, 0.015, 0xa6d670);
    } else if (k < 0.92) G.flat(x, z, 0.3, 0.2, 0.012, r() < 0.8 ? C.grass2 : C.grass3);
    else { const fc = pick([0xf3d24c, 0xf1efe8, 0xe9789a], r); G.flat(x, z, 0.2, 0.2, 0.014, fc); G.flat(x + 0.25, z + 0.1, 0.2, 0.2, 0.014, fc); }
  }
}
const colA = (h) => new THREE.Color(h).toArray();

function buildRoads() {
  XS.forEach((x, i) => { node('H' + i, x, 0); node('N' + i, x, NZf(x)); node('S' + i, x, SZf(x)); });
  const mouths = CRES.flatMap((q) => [q.xc - q.a, q.xc + q.a]);
  for (let i = 0; i < 5; i++) { hwChain('H' + i, 'H' + (i + 1), `Ht${i}_`); backStreetNodes('N', NZf, i, mouths); backStreetNodes('S', SZf, i, []); }
  for (const q of CRES) crescentNodes(q);
  highwayNodes();
  cityRoads();
  for (let i = 0; i < 6; i++) { link('N' + i, 'H' + i, 'st'); link('H' + i, 'S' + i, 'st'); }

  for (const e of W.edges) if (!e.curve) drawEdge(e);
  for (const e of HWV) drawEdge(e);
  // junction pads and crossings
  padsAndCrossings();
  drawCurves();
  drawHighwayCurves();
  streetLamps(mouths);
}
// the town highway is drawn as straight runs and bent afterwards with everything else; cars follow a chain of nodes
const HWV = [];
function hwChain(a, b, pre) {
  const A = W.nodes[a], B = W.nodes[b], n = Math.max(2, Math.round(Math.abs(B.x - A.x) / 12));
  const ids = [a], pts = [[A.x, A.z]];
  for (let k = 1; k < n; k++) { const x = A.x + ((B.x - A.x) * k) / n; ids.push(pre + k); pts.push([x, 0]); }
  ids.push(b); pts.push([B.x, B.z]);
  chain(ids, pts, 'hw');
  HWV.push({ a, b, k: 'hw' });
}
function drawEdge(e) {
  {
    const A = W.nodes[e.a], B = W.nodes[e.b], h = half(e.k);
    const len = Math.hypot(B.x - A.x, B.z - A.z), d = dir(e.a, e.b), cx = (A.x + B.x) / 2, cz = (A.z + B.z) / 2;
    const yaw = Math.atan2(d.x, d.z);
    G.flat(cx, cz, h * 2, len, 0.03, C.road, yaw);
    occupy(Math.min(A.x, B.x) - h - 3, Math.min(A.z, B.z) - h - 3, Math.max(A.x, B.x) + h + 3, Math.max(A.z, B.z) + h + 3);
    const ca = clearAt(e.a, e.b), cb = clearAt(e.b, e.a);
    const along = (t, off) => [A.x + d.x * t - d.z * off, A.z + d.z * t + d.x * off];
    const dash = (off, colr, solid = false) => {
      if (solid) { const [mx, mz] = along((ca + len - cb) / 2, off); G.flat(mx, mz, 0.18, len - ca - cb, 0.045, colr, yaw); return; }
      for (let t = ca + 1; t < len - cb - 2; t += 6) { const [mx, mz] = along(t + 1.5, off); G.flat(mx, mz, 0.18, 3, 0.045, colr, yaw); }
    };
    if (e.k === 'hw') {
      dash(4.5, C.line); dash(-4.5, C.line); dash(7.5, C.line, true); dash(-7.5, C.line, true);
      const [mx, mz] = along((ca + len - cb) / 2, 0);
      if (len - ca - cb > 4) {
        G.box(mx, 0.1, mz, 2.2, 0.2, len - ca - cb - 2, 0xd8d3c6, yaw);
        G.flat(mx, mz, 1.8, len - ca - cb - 2.4, 0.205, C.grass, yaw);
      }
    } else dash(0, C.yellow);
  }
}
function padsAndCrossings() {
  for (const id in W.nodes) {
    const n = W.nodes[id];
    if (n.curve) { if (n.nbrs.length > 2) G.disc(n.x, n.z, 5.4, 0.032, C.road, 14); continue; }
    let h = 0;
    for (const o of n.nbrs) h = Math.max(h, half(W.kind[id + '>' + o]));
    G.flat(n.x, n.z, h * 2, h * 2, 0.03, C.road);
    if (id[0] === 'H' && id.length === 2) {
      for (const s of [-1, 1]) for (let k = -3; k <= 3; k++) G.flat(n.x + k * 1.1, s * 9.25, 0.55, 2.4, 0.045, C.line);
      for (const s of [-1, 1]) for (let k = -6; k <= 6; k++) G.flat(n.x + s * 5.25, k * 1.15, 2.4, 0.55, 0.045, C.line);
    }
  }
}
function streetLamps(mouths) {
  for (let x = -270; x <= 270; x += 50) {
    if (XS.some((xs) => Math.abs(xs - x) < 14)) continue;
    lamp(x, 0, [[0, 1], [0, -1]]);
  }
  for (let x = -220; x <= 220; x += 45) {
    if (!mouths.some((m) => Math.abs(m - x - 8) < 9)) lamp(x + 8, NZf(x + 8) - 5.6, [[0, 1]]);
    lamp(x + 8, SZf(x + 8) + 5.6, [[0, -1]]);
  }
}

function blockRect(i, north) {
  const x0 = XB[i] + (i > 0 ? STH : 0), x1 = XB[i + 1] - (i < 6 ? STH : 0);
  return north ? [x0, NZ + STH, x1, -HWH] : [x0, HWH, x1, SZ - STH];
}
function ring(x0, z0, x1, z1) {
  const w = 2.5, y = 0.06;
  G.flat((x0 + x1) / 2, z0 + w / 2, x1 - x0, w, y, C.walk);
  G.flat((x0 + x1) / 2, z1 - w / 2, x1 - x0, w, y, C.walk);
  G.flat(x0 + w / 2, (z0 + z1) / 2, w, z1 - z0 - w * 2, y, C.walk);
  G.flat(x1 - w / 2, (z0 + z1) / 2, w, z1 - z0 - w * 2, y, C.walk);
  W.loops.push({ pts: [[x0 + 1.25, z0 + 1.25], [x1 - 1.25, z0 + 1.25], [x1 - 1.25, z1 - 1.25], [x0 + 1.25, z1 - 1.25]], closed: true });
}

function buildBlocks() {

  for (let i = 0; i < 7; i++) {
    for (const north of [true, false]) {
      const [x0, z0, x1, z1] = blockRect(i, north);
      if (i >= 1 && i <= 5) curvedBlock(i, north);
      else {
        ring(x0, z0, x1, z1);
        occupy(x0, z0, x1, z0 + 2.5); occupy(x0, z1 - 2.5, x1, z1);
        occupy(x0, z0, x0 + 2.5, z1); occupy(x1 - 2.5, z0, x1, z1);
      }
      const ix0 = x0 + 2.5, ix1 = x1 - 2.5;
      if (north) northBlock(i, ix0, ix1); else southBlock(i, ix0, ix1);
    }
  }
}

function backHouses(ix0, ix1, north) {
  if (north) housesAlong(NZf, ix0, ix1, 1, 12.5, 6);
  else housesAlong(SZf, ix0, ix1, -1, 10.7, 4.2);
}

// front lot and shops of a block on the north side of the highway (fronts face the highway, +z)
function northShops(ix0, ix1, shops) {
  lot(ix0, -18.5, ix1, -10.5, 0, -15.8);
  for (const s of shops) {
    const [name, x, w, h, wall, roof, o = {}] = s;
    const p = bld(x, -23.5, w, 10, h, wall, roof, { face: 1, sign: name, ...o });
    W.places[name] = p;
  }
}
function southShops(ix0, ix1, shops) {
  lot(ix0, 10.5, ix1, 18.5, Math.PI, 15.8);
  for (const s of shops) {
    const [name, x, w, h, wall, roof, o = {}] = s;
    const p = bld(x, 22.75, w, 8.5, h, wall, roof, { face: -1, sign: name, ...o });
    W.places[name] = p;
  }
}

function northBlock(i, ix0, ix1) {
  const f = { flat: true };
  if (i === 0) {
    // Gully's Boat Yard: a fenced yard of containers and boats on stands
    for (let x = ix0 + 1; x <= ix1 - 1; x += 2.4) { G.box(x, 1, -41, 0.1, 2, 0.1, 0x8a8f98); G.box(x, 1, -14, 0.1, 2, 0.1, 0x8a8f98); }
    G.box((ix0 + ix1) / 2, 1, -41, ix1 - ix0 - 2, 1.9, 0.05, 0x9aa0aa);
    G.box((ix0 + ix0 + 30) / 2, 1, -14, 28, 1.9, 0.05, 0x9aa0aa);
    G.box((ix1 - 15 + ix1) / 2, 1, -14, 14, 1.9, 0.05, 0x9aa0aa);
    rect(ix0, -41.2, ix1, -40.8); rect(ix0, -14.2, ix0 + 29, -13.8); rect(ix1 - 15, -14.2, ix1, -13.8);
    G.flat((ix0 + ix1) / 2, -27.5, ix1 - ix0, 27, 0.02, 0xbcb29e);
    occupy(ix0, -42, ix1, -12);
    const cont = [0xb8553a, 0x3f6fa3, 0x5f8c82, 0xd09a3a];
    for (let k = 0; k < 5; k++) {
      const x = ix0 + 5 + k * 6.3, c = pick(cont, r);
      G.box(x, 1.3, -35, 2.4, 2.6, 6, c); rect(x - 1.2, -38, x + 1.2, -32);
      if (k % 2 === 0) G.box(x, 3.9, -35, 2.4, 2.6, 6, pick(cont, r));
    }
    for (let k = 0; k < 3; k++) { const x = ix1 - 8 - k * 9; G.box(x, 0.6, -24, 0.4, 1.2, 4, C.wood2); boat(x, -24, 0); G.box(x, 1.2, -24, 2.3, 0.1, 5.3, 0xe6e2d8); rect(x - 1.2, -26.6, x + 1.2, -21.4); }
    W.places.crate = { x: ix0 + 12, z: -24 };
    W.places.shotgun = { x: ix0 + 5, z: -20 };
    bld(ix1 - 6, -36, 9, 7, 3.6, 0xc9c2b2, 0x8f969f, { face: 1, sign: "GULLY'S BOAT YARD", flat: true });
  } else if (i === 1) {
    lot(ix0, -18.5, ix1, -10.5, 0, -15.8);
    // a gas station: canopy over the pumps, the store behind
    G.box(-198, 4.6, -14.5, 15, 0.45, 7.6, 0xece7dc);
    G.box(-198, 4.6, -10.68, 15, 0.5, 0.08, 0xd2473f);
    for (const [px, pz] of [[-204, -12], [-192, -12], [-204, -17], [-192, -17]]) { G.box(px, 2.2, pz, 0.35, 4.4, 0.35, 0xd8d3c6); circle(px, pz, 0.3); }
    for (const px of [-201, -195]) { G.box(px, 0.8, -14.5, 0.8, 1.6, 1.4, 0xd2473f); circle(px, -14.5, 0.8); }
    W.places['KWIK GAS'] = bld(-198, -24, 14, 9, 3.8, 0xf3eee2, 0xd2473f, { face: 1, flat: true, inside: 'store', sign: 'KWIK GAS', bg: [0.82, 0.24, 0.22], fg: [1, 1, 1] });
    sign('GAS 3.19', -182, 6, -12, [0.15, 0.15, 0.2], [1, 0.85, 0.3], 0);
    W.places['TIRE TOWN'] = bld(-157, -23.5, 18, 10, 4.6, 0xd9c8a8, 0x6b7a8f, { face: 1, flat: true, sign: 'TIRE TOWN', bg: [0.2, 0.2, 0.22], fg: [1, 0.8, 0.2] });
    for (let k = 0; k < 6; k++) G.cyl(-146 + (k % 3) * 0.9, 0, -17 + Math.floor(k / 3) * 0.9, 0.42, 0.9, 0x24242a, 8);
    backHouses(ix0, ix1, true);
  } else if (i === 2) {
    northShops(ix0, ix1, [
      ["GULL'S DINER", -108, 18, 4, 0xf3f0e6, 0x5f8c82, { ...f, inside: 'diner', awning: 0x5fb3b0, bg: [0.95, 0.95, 0.9], fg: [0.85, 0.25, 0.3] }],
      ['RUSTY ANCHOR', -70, 15, 4.2, 0x8c5a40, 0x5a4636, { inside: 'bar', awning: 0x2f5a4a, bg: [0.15, 0.25, 0.2], fg: [0.95, 0.8, 0.45] }],
    ]);
    backHouses(ix0, ix1, true);
  } else if (i === 3) {
    northShops(ix0, ix1, [
      ['PELICAN PAWN', -27, 14, 4, 0xf0e3c4, 0xa65a3e, { inside: 'pawn', bg: [0.95, 0.78, 0.25], fg: [0.4, 0.15, 0.1] }],
      ['CLIP JOINT', -9, 13, 4, 0xa9cbe0, 0x8f969f, { awning: 0xd2473f, bg: [0.95, 0.95, 0.92], fg: [0.8, 0.2, 0.25] }],
      ['SECOND WAVE', 9, 13, 4, 0xb8d8d0, 0x8f969f, { awning: 0xe9789a, bg: [0.25, 0.6, 0.6], fg: [1, 1, 1] }],
      ['KEY JEWELERS', 27, 14, 4, 0xd9c8e8, 0x6b7a8f, { inside: 'jewel', bg: [0.2, 0.2, 0.35], fg: [0.95, 0.85, 0.5] }],
    ]);
    W.places.pistol = { x: 2, z: -16 };
    backHouses(ix0, ix1, true);
  } else if (i === 4) {
    northShops(ix0, ix1, [['SEA BREEZE MOTEL', 90, 48, 6.2, 0xf4e08f, 0x5f8c82, { ...f, bg: [0.2, 0.55, 0.6], fg: [1, 0.95, 0.75] }]]);
    G.box(90, 3.1, -18.2, 48, 0.25, 1.4, 0xe9e2cc);
    backHouses(ix0, ix1, true);
  } else if (i === 5) {
    northShops(ix0, ix1, [['KWIK GULL MART', 180, 36, 5, 0xf6f1e4, 0x3f6fa3, { ...f, inside: 'store', awning: 0x3f6fa3, bg: [0.95, 0.4, 0.2], fg: [1, 1, 1] }]]);
    backHouses(ix0, ix1, true);
  } else {
    // the water tower and a little park
    const tx = 262, tz = -28;
    for (const [dx, dz] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) { G.box(tx + dx, 5, tz + dz, 0.4, 10, 0.4, 0x3f7a7a); circle(tx + dx, tz + dz, 0.4); }
    G.box(tx, 4, tz, 5.4, 0.25, 5.4, 0x3f7a7a);
    G.cyl(tx, 10, tz, 3.6, 4.6, 0xd8dde2, 12);
    G.cyl(tx, 14.6, tz, 3.8, 1.6, 0xb8bec6, 12, 0.3);
    sign('PELICAN KEY', tx, 12.6, tz + 3.7, [0.85, 0.88, 0.9], [0.2, 0.45, 0.5]);
    W.places['VISITOR CENTER'] = bld(245, -18, 12, 7, 3.6, 0xf3d6c8, 0xa65a3e, { face: 1, sign: 'VISITOR CENTER', bg: [0.3, 0.55, 0.35], fg: [1, 1, 1] });
    occupy(tx - 4, tz - 4, tx + 4, tz + 4);
  }
}

function southBlock(i, ix0, ix1) {
  const f = { flat: true };
  if (i === 0) {
    // the Palms trailer park
    G.flat((ix0 + ix1) / 2, 23, ix1 - ix0, 8, 0.02, 0xbcb29e);
    occupy(ix0, 19, ix1, 27);
    const stripes = [0x5fb3b0, 0xe9789a, 0xd09a3a, 0x3f6fa3, 0x8fb35a];
    let k = 0;
    for (const z of [15.2, 31]) for (const x of [-286, -270, -254, -238]) {
      const door = trailer(x, z, stripes[k++ % stripes.length]);
      if (x === -254 && z === 15.2) W.places.wendell = door;
    }
    W.places.van = { x: -246, z: 23, yaw: 0 };
    W.places.smg = { x: ix0 + 3, z: 33 };
    sign('PALMS TRAILER PARK', -264, 3.2, 11.4, [0.3, 0.5, 0.35], [1, 0.95, 0.7], 0);
  } else if (i === 1) {
    southShops(ix0, ix1, [
      ['ISLAND CHAPEL', -196, 14, 6, 0xf6f1e4, 0x8f969f, { bg: [0.95, 0.95, 0.92], fg: [0.25, 0.3, 0.5] }],
      ['SHELL SHACK', -160, 14, 3.8, 0xf3d6c8, 0xb0704c, { awning: 0xe9789a, bg: [0.98, 0.6, 0.55], fg: [1, 1, 1] }],
    ]);
    G.box(-196, 7.5, 24, 2.4, 6, 2.4, 0xf6f1e4);
    G.prism(-196, 10.5, 24, 2.8, 2.8, 2.5, 0x8f969f, true, 0xf6f1e4);
    backHouses(ix0, ix1, false);
  } else if (i === 2) {
    southShops(ix0, ix1, [
      ["FROSTY'S", -112, 12, 3.6, 0xf9e8ef, 0xe9789a, { ...f, awning: 0xe9789a, bg: [0.95, 0.5, 0.7], fg: [1, 1, 1] }],
      ['TACO SHACK', -75, 12, 3.6, 0xf4e08f, 0xb0704c, { inside: 'diner', awning: 0x5f8c82, bg: [0.3, 0.6, 0.35], fg: [1, 0.9, 0.3] }],
    ]);
    G.cyl(-108, 3.9, 23, 0.1, 2.3, 0xd09a5a, 8, 0.9);
    G.box(-108, 6.6, 23, 1.6, 1.4, 1.6, 0xf3b8cf);
    backHouses(ix0, ix1, false);
  } else if (i === 3) {
    southShops(ix0, ix1, [
      ['HURRICANE HARDWARE', -14, 28, 5, 0xe0d2b8, 0x6b7a8f, { ...f, inside: 'hardware', bg: [0.85, 0.25, 0.2], fg: [1, 1, 1] }],
      ['SUDS LAUNDRY', 24, 14, 3.8, 0xa9cbe0, 0x8f969f, { ...f, inside: 'laundry', bg: [0.25, 0.45, 0.75], fg: [1, 1, 1] }],
    ]);
    W.places.start = { x: 0, z: 9.25 };
    backHouses(ix0, ix1, false);
  } else if (i === 4) {
    const before = W.parking.length;
    lot(ix0, 10.5, ix1, 18.5, Math.PI, 15.8);
    W.police = W.parking.splice(before).filter((_, k) => k % 3 === 0);
    W.places.police = bld(90, 22.75, 32, 8.5, 6.5, 0xeef0f4, 0x2c3a5c, { face: -1, flat: true, sign: 'POLICE', bg: [0.15, 0.22, 0.42], fg: [1, 1, 1] });
    G.box(90, 3.4, 18.2, 32.2, 0.5, 0.06, 0x2c3a5c);
    G.box(70, 4, 14, 0.12, 8, 0.12, 0xd8d3c6);
    G.box(70.9, 7.4, 14, 1.6, 1, 0.05, 0x3f6fa3);
    backHouses(ix0, ix1, false);
  } else if (i === 5) {
    southShops(ix0, ix1, [
      ['KEY MEDICAL', 165, 26, 5, 0xf6f6f2, 0x8f969f, { ...f, inside: 'medical', bg: [0.95, 0.95, 0.95], fg: [0.85, 0.2, 0.2] }],
      ['HARBOR BOOKS', 200, 13, 3.8, 0xc8e2c3, 0x7a5a48, { inside: 'books', awning: 0x2f5a4a, bg: [0.2, 0.35, 0.3], fg: [1, 0.95, 0.8] }],
    ]);
    W.places.health = { x: 150, z: 14 };
    backHouses(ix0, ix1, false);
  } else {
    southShops(ix0, ix1, [['SUNSET GIFTS', 262, 20, 4.2, 0xf6c8d8, 0x5fb3b0, { ...f, awning: 0xf4e08f, bg: [0.98, 0.55, 0.3], fg: [1, 1, 1] }]]);
  }
}

function buildWaterfront() {
  const zs = NZ - STH - 2.5; // the edge of the sidewalk along the north street
  // Pruitt's Bait & Tackle, where Dale works
  lot(-118, zs - 7, -62, zs, 0, zs - 3.5);
  W.places.pruitt = bld(-90, -68, 22, 12, 6, 0x9fc0d4, 0x8f969f, { face: 1, sign: "PRUITT'S BAIT & TACKLE", bg: [0.8, 0.22, 0.2], fg: [1, 1, 1], door: 0x5a4636 });
  W.places.dale = { x: -86.5, z: -60.6 };
  for (let k = 0; k < 3; k++) {
    for (const px of [-112, -104]) G.box(px, 2.5 + k * 0, -70, 0.3, 5 + 0, 0.3, 0x4a4a55);
    G.box(-108, 1.4 + k * 1.7, -70, 9, 0.15, 6, 0x4a4a55);
    boat(-108, -70, Math.PI / 2, pick([0xf4f4f0, 0xd9e6f0], r));
  }
  rect(-113, -73, -103, -67);
  occupy(-114, -76, -101, -64);
  dock(-90, 16);
  dock(-118, 12);
  // the crescents off the north street, houses round them on the water
  buildCrescents();
  // a park with a boat ramp
  for (let k = 0; k < 4; k++) { const x = -30 + k * 9; G.box(x, 0.4, -61, 2, 0.08, 0.9, C.wood); G.box(x, 0.2, -61, 1.9, 0.4, 0.1, C.wood2); }
  G.flat(10, -74, 6, 30, 0.025, C.lot);
  W.walk.push([7, coastN(10) - 6, 13, coastN(10) + 2]);
  for (let k = 0; k < 3; k++) { const x = 25 + k * 6; G.box(x, 0.45, -66, 2.2, 0.12, 1.2, C.wood); G.box(x, 0.25, -65.2, 2.2, 0.08, 0.4, C.wood); G.box(x, 0.25, -66.8, 2.2, 0.08, 0.4, C.wood); }
  // the marina
  lot(140, zs - 7, 220, zs, 0, zs - 3.5);
  W.places.marina = bld(158, -66, 16, 9, 6.4, 0xf6f1e4, 0x5f8c82, { face: 1, flat: true, sign: 'PELICAN MARINA', bg: [0.2, 0.45, 0.6], fg: [1, 1, 1] });
  W.places.seafood = bld(196, -66, 18, 10, 4, 0xa9cbe0, 0x8f969f, { face: 1, sign: 'CATCH OF THE DAY', bg: [0.15, 0.3, 0.45], fg: [0.95, 0.95, 0.95], awning: 0x2f5a6a });
  for (const x of [142, 152, 172, 182, 208, 218]) dock(x, 20);
}

function buildBeach() {
  // the long pier, with the seaplane at the end of it
  const px = -90;
  G.with(6, () => G.box(px, 0.55, 100, 4, 0.25, 104, C.wood));
  for (let z = 50; z <= 152; z += 4) for (const s of [-1, 1]) { G.cyl(px + s * 1.9, -1, z, 0.18, 2.6, C.wood2, 5); G.box(px + s * 1.9, 1.1, z, 0.12, 0.9, 0.12, C.wood2); }
  G.box(px - 1.95, 1.4, 100, 0.08, 0.1, 104, C.wood2);
  G.box(px + 1.95, 1.4, 100, 0.08, 0.1, 104, C.wood2);
  W.walk.push([px - 2, 47, px + 2, 152.5]);
  rect(px - 2.3, 48, px - 1.9, 152); rect(px + 1.9, 48, px + 2.3, 152);
  W.places.plane = { x: px + 0.5, z: 158 };
  W.places.drop = { x: SANDBAR.x, z: SANDBAR.z };
  // lifeguard towers, umbrellas and towels
  for (const x of [-210, -20, 150, 260]) {
    const z = coastS(x) - 12;
    for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) G.box(x + dx, 1.2, z + dz, 0.15, 2.4, 0.15, C.white);
    G.box(x, 2.6, z, 2.2, 1.2, 2, 0xf1efe8);
    G.prism(x, 3.2, z, 2.6, 2.4, 0.8, 0xd2473f, true);
    circle(x, z, 1.1);
  }
  const UMB = [0xd2473f, 0x5fb3b0, 0xf4c84a, 0xe9789a, 0xf09040];
  for (let i = 0; i < 70; i++) {
    const x = rnd(-300, 300, r), z = rnd(Math.max(54, beachZ(x) + 5), coastS(x) - 6, r);
    if (Math.abs(x - px) < 6 || !isLand(x, z)) continue;
    if (r() < 0.5) {
      G.cyl(x, 0, z, 0.05, 2.2, C.white, 4);
      G.cyl(x, 2.0, z, 1.4, 0.5, pick(UMB, r), 8, 0.05);
      G.flat(x + 1.2, z + 0.6, 0.9, 1.8, 0.02, pick(UMB, r));
    } else G.flat(x, z, 1, 1.9, 0.02, pick(UMB, r), r() * 0.6);
  }
  // palms along the top of the beach
  for (let x = -296; x <= 296; x += rnd(7, 13, r)) {
    if (Math.abs(x - px) < 4) continue;
    const z = beachZ(x) + rnd(1.5, 7.5, r);
    palmAt(x, z);
  }
  for (let k = 0; k < 6; k++) palmAt(SANDBAR.x + rnd(-14, 14, r), SANDBAR.z + rnd(-14, -4, r));
}

function palmAt(x, z) {
  addSprite(PIX.palm(Math.floor(r() * 8)), x, z);
  circle(x, z, 0.3);
  W.cols[W.cols.length - 1].spr = [6.0, 9.2];
  occupy(x - 1, z - 1, x + 1, z + 1);
}

function buildTrees() {
  let n = 0;
  for (let i = 0; i < 9000 && n < 560; i++) {
    const x = rnd(-330, 330, r), z = rnd(-92, 47, r);
    if (!isLand(x, z) || z < coastN(x) + 4 || !free(x, z)) continue;
    const k = r();
    if (k < 0.55) {
      addSprite(PIX.tree(Math.floor(r() * 10), r() < 0.14), x, z);
      circle(x, z, 0.4);
      W.cols[W.cols.length - 1].spr = [6.4, 6.4];
      occupy(x - 1.5, z - 1.5, x + 1.5, z + 1.5);
    } else if (k < 0.78) palmAt(x, z);
    else {
      addSprite(PIX.bush(Math.floor(r() * 10)), x, z);
      occupy(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
    }
    n++;
  }
}

function buildLoops() {
  const corners = [];
  W.loops.forEach((l, li) => l.pts.forEach((p, k) => corners.push([li, k, p])));
  for (const [li, k, p] of corners) {
    const list = [];
    for (const [lj, m, q] of corners) {
      if (lj === li) continue;
      const dx = Math.abs(p[0] - q[0]), dz = Math.abs(p[1] - q[1]);
      if ((dx < 1.5 && dz < 20) || (dz < 1.5 && dx < 20)) list.push([lj, m]);
    }
    if (list.length) W.cross.set(li * 1000 + k, list);
  }
}

function buildWires() {
  const z = 10.2;
  let prev = null;
  for (let x = -330; x <= 330; x += 32) {
    if (XS.some((xs) => Math.abs(xs - x) < 7)) continue;
    const p = P.pole(x, z);
    if (prev) P.wire(prev, p);
    prev = p;
  }
  P.buildWireMesh();
}
const lerpN = (a, b, t) => a + (b - a) * t;

// --- shops you can walk into ---------------------------------------------------------------------
// The walls are real walls with a doorway. The walls that face the camera (+x, +z) and the roof come
// away while the player is inside, so you can see the room.
function room(x, z, w, d, h, wall, roof, o) {
  const face = o.face ?? 1, t = 0.3, stub = 0.7, gap = 1.9;
  const B = new Geo(), CUT = new Geo(), RF = new Geo(), CW = new Geo();
  const inner = o.inner ?? 0xf3ecdc, floor = o.floor ?? 0xbfae94;
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  const doorX = x + (o.doorX ?? 0);
  const R = { x0, z0, x1, z1, open: false, meshes: [] };
  B.flat(x, z, w - 0.2, d - 0.2, 0.05, floor);
  const walls = [['z', z0, x0, x1, -1], ['z', z1, x0, x1, 1], ['x', x0, z0, z1, -1], ['x', x1, z0, z1, 1]];
  for (const [ax, c, a, b, sg] of walls) {
    const cut = sg === 1, front = ax === 'z' && sg === face, wc = c - (sg * t) / 2;
    const box = (g, p0, p1, y0, y1, k, th = t, off = 0) => {
      const m = (p0 + p1) / 2, L = p1 - p0, cc = wc - sg * off;
      if (L <= 0.01) return;
      if (ax === 'z') g.box(m, (y0 + y1) / 2, cc, L, y1 - y0, th, k); else g.box(cc, (y0 + y1) / 2, m, th, y1 - y0, L, k);
    };
    const segs = front ? [[a, doorX - gap / 2], [doorX + gap / 2, b]] : [[a, b]];
    for (const [p0, p1] of segs) {
      if (p1 - p0 < 0.05) continue;
      const q0 = p0 === a ? p0 + t : p0, q1 = p1 === b ? p1 - t : p1;
      if (cut) {
        B.pat = CUT.pat = 1; box(B, p0, p1, 0, stub, wall); box(CUT, p0, p1, stub, h, wall); B.pat = CUT.pat = 0;
        box(B, q0, q1, 0.05, stub, inner, 0.04, t / 2 + 0.02); box(CUT, q0, q1, stub, h - 0.05, inner, 0.04, t / 2 + 0.02);
      } else {
        B.pat = 1; box(B, p0, p1, 0, h, wall); B.pat = 0;
        box(B, q0, q1, 0.05, h - 0.05, inner, 0.04, t / 2 + 0.02);
      }
      const r = ax === 'z' ? rect(p0, wc - t / 2, p1, wc + t / 2) : rect(wc - t / 2, p0, wc + t / 2, p1);
      r.tall = true; r.h = h + 0.3; r.col = wall;
      if (cut) r.room = R;
    }
    if (front) {
      box(cut ? CUT : B, doorX - gap / 2, doorX + gap / 2, 2.4, h, wall);
      B.flat(doorX, c + sg * 0.75, 1.6, 0.9, 0.06, 0x8a5a40);
    }
    // windows, on the outside face
    const floors = Math.max(1, Math.floor(h / 3)), L = b - a;
    for (let f = 0; f < floors; f++) {
      const wy = 1.6 + f * 3, nw = Math.max(1, Math.floor(L / 3.2));
      for (let i = 0; i < nw; i++) {
        const p = a + ((i + 0.5) * L) / nw;
        if (front && f === 0 && Math.abs(p - doorX) < 1.6) continue;
        const g = cut ? CW : WG, v0 = g.p.length / 3;
        const fg = cut ? CUT : B;
        if (ax === 'z') { g.box(p, wy, c + sg * 0.03, 1.1, 1.0, 0.08, C.window); P.regWindow(g, v0, p, wy, c + sg * 0.07, 0, sg); frame(fg, p, wy, c + sg * 0.01, 'x', sg); }
        else { g.box(c + sg * 0.03, wy, p, 0.08, 1.0, 1.1, C.window); P.regWindow(g, v0, c + sg * 0.07, wy, p, sg, 0); frame(fg, c + sg * 0.01, wy, p, 'z', sg); }
      }
    }
  }
  let top = h;
  if (o.flat || o.tower) {
    RF.with(4, () => RF.box(x, h + 0.15, z, w + 0.3, 0.3, d + 0.3, roof));
    lip(RF, x, z, w, d, h + 0.36);
    top = h + 0.3;
    if (!o.noac) acUnit(RF, x - w * 0.22, h + 0.3, z - d * 0.1);
  } else {
    const rh = Math.min(w, d) * 0.3;
    RF.with(roofPat(roof), () => RF.prism(x, h, z, w + 0.8, d + 0.8, rh, roof, w >= d, wall));
    top = h + rh * 0.6;
  }
  const SH = new Geo();
  SH.box(x, h + 0.15, z, w, 0.3, d, 0xffffff);
  if (o.awning) awning(RF, x, 2.8, z + face * (d / 2 + 0.9), Math.max(2, w * 0.8), face, o.awning);
  if (o.sign) R.meshes.push(sign(o.sign, x, top + 1.6, z + face * d * 0.2, o.bg, o.fg, top - 0.2, RF));
  // a lit OPEN plate under the name, and a lamp over the doorway: these are the shops you can walk into
  R.meshes.push(sign('OPEN', x, top + 3.25, z + face * d * 0.2, [0.08, 0.07, 0.12], [0.45, 1, 0.55], top + 1.6, RF));
  RF.box(doorX, 2.55, z + face * (d / 2 + 0.12), 0.5, 0.14, 0.22, 0xfff1c0);
  R.name = o.sign ?? ''; R.door = { x: doorX, z: z + face * (d / 2 + 1.0) };
  furnish(B, o.inside, x0 + t, z0 + t, x1 - t, z1 - t, face, doorX);
  // the lights: pendant lamps over the room, and a warm glow on the floor under them
  const BL = new Geo(), nL = Math.max(1, Math.round(w / 6)), nD = d > 11 ? 2 : 1;
  for (let i = 0; i < nL; i++) for (let j = 0; j < nD; j++) {
    const lx = x0 + (w * (i + 0.5)) / nL, lz = z0 + (d * (j + 0.5)) / nD;
    B.box(lx, h - 0.3, lz, 0.04, 0.6, 0.04, 0x2a2630);
    B.cyl(lx, h - 0.85, lz, 0.34, 0.3, 0x3a3744, 8, 0.12);
    BL.box(lx, h - 0.87, lz, 0.4, 0.05, 0.4, 0xfff1c0);
  }
  if (!W.bulbMat) {
    W.bulbMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    W.roomGlowMat = new THREE.MeshBasicMaterial({ map: PIX.poolTex(), color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  }
  scene.add(BL.mesh(W.bulbMat, false));
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.8, d - 0.8).rotateX(-Math.PI / 2), W.roomGlowMat);
  glow.position.set(x, 0.08, z);
  glow.renderOrder = 2;
  scene.add(glow);
  R.light = { x, z, y: h - 1.1, r: Math.hypot(w, d) / 2 + 4 };
  scene.add(B.mesh());
  const cm = CUT.mesh(), rm = RF.mesh(), wm = CW.mesh(W.windowMat, false);
  CW.built = wm.geometry;
  scene.add(cm, rm, wm);
  // the roof's shadow goes too when the roof does, so the room is lit while you're in it
  const sh = SH.mesh(shadowOnly);
  sh.receiveShadow = false;
  scene.add(sh);
  R.meshes.push(cm, rm, wm, sh);
  W.interiors.push(R);
  occupy(x0 - 1.5, z0 - 1.5, x1 + 1.5, z1 + 1.5);
  W.footprints.push([x0, z0, w, d]);
  return { x: doorX, z: z + face * (d / 2 + 1.0) };
}

const GOODS = [0xd2473f, 0x3f6fa3, 0xf4c84a, 0x5f8c82, 0xe9789a, 0xf09040, 0x8fb35a, 0xf1efe8, 0x7d3f8c];
/** fill a room: (ax0, az0)-(ax1, az1) is the inside; the door is on the `face` side at doorX */
function furnish(g, type, ax0, az0, ax1, az1, face, doorX) {
  const back = face > 0 ? az0 : az1, D = az1 - az0, W2 = ax1 - ax0;
  const Z = (v) => back + face * v; // v: metres out from the back wall towards the door
  const solid = (cx, v, sx, sv, h, k, y0 = 0) => {
    g.box(cx, y0 + h / 2, Z(v), sx, h, sv, k);
    const zz = Z(v);
    rect(cx - sx / 2, zz - sv / 2, cx + sx / 2, zz + sv / 2);
  };
  const goods = (cx, v, sx, sv, rows, y0, dy) => {
    for (let r2 = 0; r2 < rows; r2++) for (let k = 0; k < Math.floor(sx / 0.32); k++)
      if (Math.random() < 0.85) g.box(cx - sx / 2 + 0.16 + k * 0.32, y0 + r2 * dy + 0.12, Z(v), 0.24, 0.24, sv * 0.8, pick(GOODS, r));
  };
  const backShelf = (k = 0x8a6a4a) => { solid((ax0 + ax1) / 2, 0.25, W2 - 0.4, 0.4, 2.2, k); goods((ax0 + ax1) / 2, 0.25, W2 - 0.8, 0.4, 4, 0.5, 0.45); };
  const counter = (k, v = 1.4, len = Math.min(W2 - 3, 8)) => { const cx = ax0 + 1 + len / 2; solid(cx, v, len, 0.7, 1.0, k); g.box(cx, 1.03, Z(v), len + 0.1, 0.06, 0.8, 0xe8e0d0); return cx; };
  if (type === 'diner' || type === 'bar') {
    backShelf(type === 'bar' ? 0x4a3628 : 0xb8bcc4);
    const len = Math.min(W2 - 3, 9), cx = counter(type === 'bar' ? 0x6b4a35 : 0xd2473f, 1.5, len);
    for (let k = 0; k < Math.floor(len / 1.2); k++) g.cyl(cx - len / 2 + 0.6 + k * 1.2, 0, Z(2.3), 0.2, 0.7, type === 'bar' ? 0x3a3744 : 0xd2473f, 6);
    for (let tx = ax0 + 1.6; tx < ax1 - 1.2; tx += 3.2) {
      if (Math.abs(tx - doorX) < 1.8) continue;
      const v = D - 1.6;
      if (type === 'bar') { g.cyl(tx, 0, Z(v), 0.55, 0.85, 0x6b4a35, 8); circle(tx, Z(v), 0.55); }
      else { solid(tx, v, 1.2, 0.8, 0.78, 0xf1efe8); g.box(tx, 0.45, Z(v - 0.75), 1.2, 0.9, 0.45, 0x5fb3b0); g.box(tx, 0.45, Z(v + 0.75), 1.2, 0.9, 0.45, 0x5fb3b0); }
    }
    if (type === 'bar' && W2 > 9) { solid(ax1 - 2.2, D / 2, 1.4, 2.4, 0.85, 0x2f7a42); g.box(ax1 - 2.2, 0.88, Z(D / 2), 1.2, 0.04, 2.2, 0x3f9a52); }
  } else if (type === 'store' || type === 'hardware' || type === 'books') {
    backShelf(type === 'books' ? 0x6b4a35 : 0xb8bcc4);
    for (let sx = ax0 + 2; sx < ax1 - 2.6; sx += 2.8) {
      const len = D - 4.6;
      if (len < 1.5 || Math.abs(sx - doorX) < 1.4) continue;
      const v = 1.6 + len / 2, zz = Z(v);
      g.box(sx, 0.8, zz, 0.7, 1.6, len, type === 'books' ? 0x7a5a48 : 0xd8d3c6);
      rect(sx - 0.35, Math.min(zz - len / 2, zz + len / 2), sx + 0.35, Math.max(zz - len / 2, zz + len / 2));
      for (const s of [-1, 1]) for (let r2 = 0; r2 < 3; r2++) for (let k = 0; k < Math.floor(len / 0.35); k++)
        if (r() < 0.8) g.box(sx + s * 0.38, 0.35 + r2 * 0.5, zz - len / 2 + 0.18 + k * 0.35, 0.06, 0.3, 0.26, pick(GOODS, r));
    }
    const cx = doorX + (doorX > (ax0 + ax1) / 2 ? -2.2 : 2.2);
    solid(cx, D - 1.4, 1.8, 0.7, 1.0, 0x6b7a8f);
    g.box(cx, 1.2, Z(D - 1.4), 0.4, 0.35, 0.3, 0x3a3744);
  } else if (type === 'pawn' || type === 'jewel') {
    backShelf(0x5a4636);
    for (let k = 0; k < 3; k++) g.box(ax0 + 1.5 + k * 1.2, 1.6, Z(0.5), 0.35, 1.3, 0.1, pick([0xb0704c, 0xd09a3a, 0x3a3744], r));
    const len = W2 - 2.4;
    solid((ax0 + ax1) / 2, 2.0, len, 0.7, 0.95, 0x3a3744);
    g.box((ax0 + ax1) / 2, 0.97, Z(2.0), len, 0.05, 0.7, 0x9fc8de);
    for (let k = 0; k < Math.floor(len / 0.5); k++) g.box(ax0 + 1.45 + k * 0.5, 0.93, Z(2.0), 0.18, 0.06, 0.18, pick([0xf4c84a, 0xd8dde2, 0xd2473f], r));
  } else if (type === 'laundry') {
    for (let k = 0; k < Math.floor((W2 - 1) / 1.0); k++) {
      const cx = ax0 + 0.9 + k * 1.0;
      g.box(cx, 0.5, Z(0.5), 0.85, 1.0, 0.8, 0xf1efe8);
      g.box(cx, 0.55, Z(0.92), 0.5, 0.5, 0.04, 0x3a3a48);
    }
    rect(ax0, Math.min(Z(0.1), Z(0.9)), ax1, Math.max(Z(0.1), Z(0.9)));
    solid((ax0 + ax1) / 2, D / 2 + 0.6, Math.min(W2 - 4, 6), 1.0, 0.85, 0xd8d3c6);
    for (let k = 0; k < 4; k++) g.box(ax0 + 1.5 + k * 0.9, 0.25, Z(D - 1.2), 0.6, 0.5, 0.6, 0xe9789a);
  } else if (type === 'bank' || type === 'office' || type === 'medical') {
    const cx = (ax0 + ax1) / 2, len = W2 - 3;
    solid(cx, 2.0, len, 0.8, 1.1, 0x6b5a4a);
    g.box(cx, 1.6, Z(2.0), len, 0.9, 0.04, 0x9fc8de);
    for (let tx = ax0 + 2; tx < ax1 - 2; tx += 3) { solid(tx, 0.9, 1.4, 0.7, 0.75, 0x8a6a4a); g.box(tx, 0.95, Z(0.9), 0.5, 0.35, 0.05, 0x3a3a48); }
    for (let k = 0; k < 3; k++) g.box(ax0 + 1 + k * 0.7, 0.25, Z(D - 1.0), 0.55, 0.5, 0.55, 0x3f6fa3);
    g.cyl(ax1 - 0.8, 0, Z(D - 0.8), 0.25, 0.6, 0xb0704c, 6); g.cyl(ax1 - 0.8, 0.6, Z(D - 0.8), 0.45, 0.9, 0x5f9a4a, 6, 0.1);
  } else if (type === 'arcade') {
    for (let k = 0; k < Math.floor((W2 - 1) / 1.1); k++) {
      const cx = ax0 + 0.9 + k * 1.1;
      g.box(cx, 0.9, Z(0.5), 0.8, 1.8, 0.8, pick([0x3f6fa3, 0x7d3f8c, 0xd2473f, 0x2f2a3a], r));
      g.box(cx, 1.25, Z(0.92), 0.6, 0.45, 0.04, pick([0x5fe0d0, 0xf4c84a, 0xe9789a], r));
    }
    rect(ax0, Math.min(Z(0.05), Z(0.95)), ax1, Math.max(Z(0.05), Z(0.95)));
    solid(ax0 + W2 * 0.35, D / 2 + 0.4, 1.0, 2.0, 0.9, 0x2f7a42);
    solid(ax0 + W2 * 0.7, D / 2 + 0.4, 1.0, 2.0, 1.0, 0x3a3744);
  }
}

// --- the furniture along the highway sidewalks ---------------------------------------------------
function streetRow(x0, x1, z, avoid, spacing = 13) {
  let k = 0;
  for (let x = x0; x <= x1; x += spacing) {
    if (avoid(x)) continue;
    const j = (k++ + Math.floor(r() * 3)) % 6;
    if (j === 0) P.hydrant(x, z);
    else if (j === 1) P.bin(x, z);
    else if (j === 2) P.newsBox(x, z, pick([0x3f6fa3, 0xd2473f, 0x2f7a62], r));
    else if (j === 3) P.meter(x, z);
    else if (j === 4) P.bench(x, z, z > 0 ? Math.PI : 0);
    else if (r() < 0.5) P.cone(x, z);
  }
}
function buildStreetProps() {
  const near = (x) => XS.some((xs) => Math.abs(xs - x) < 13) || Math.abs(((x + 330 + 16) % 32) - 16) < 1.6;
  for (const zz of [-8.55, 8.55]) streetRow(-292, 292, zz, near, 11);
}

// --- the city on the mainland --------------------------------------------------------------------
export const CA = [460, 530, 600, 670, 740], CZ = [-130, -65, 0, 65, 130];
function cityRoads() {
  CA.forEach((x, i) => CZ.forEach((z, j) => node(`C${i}_${j}`, x, z)));
  link('HE', 'C0_2', 'hw');
  for (let i = 0; i < CA.length; i++) for (let j = 0; j < CZ.length; j++) {
    if (i < CA.length - 1) link(`C${i}_${j}`, `C${i + 1}_${j}`, j === 2 ? 'hw' : 'st');
    if (j < CZ.length - 1) link(`C${i}_${j}`, `C${i}_${j + 1}`, 'st');
  }
}
const TOWER = [0xd8d3c6, 0xb8c4cc, 0xc9b8a0, 0x9fb0be, 0xe6dccb, 0x8d9aa8, 0xc7a48a, 0xa8b8a8, 0xd9c8e8];
const CITY_SHOPS = [
  ['CORNER MART', 'store', 0xf6f1e4, { awning: 0x3f6fa3, bg: [0.2, 0.4, 0.7], fg: [1, 1, 1] }],
  ['BAYSIDE DELI', 'diner', 0xf3d6c8, { awning: 0x2f7a62, bg: [0.95, 0.95, 0.9], fg: [0.2, 0.45, 0.3] }],
  ['HARBOR BANK', 'bank', 0xd8d3c6, { bg: [0.15, 0.22, 0.42], fg: [0.95, 0.85, 0.5] }],
  ['NEON ARCADE', 'arcade', 0x4a3a5a, { bg: [0.2, 0.1, 0.3], fg: [0.4, 1, 0.9] }],
  ['MIDTOWN DINER', 'diner', 0xf9e8ef, { awning: 0xd2473f, bg: [0.85, 0.2, 0.25], fg: [1, 1, 1] }],
  ['LUCKY SUDS', 'laundry', 0xa9cbe0, { bg: [0.25, 0.45, 0.75], fg: [1, 1, 1] }],
  ['SPOKE & GEAR', 'hardware', 0xe0d2b8, { bg: [0.3, 0.3, 0.32], fg: [1, 0.8, 0.2] }],
  ['THE DRY DOCK', 'bar', 0x6b4a40, { awning: 0x2f5a4a, bg: [0.15, 0.2, 0.25], fg: [0.95, 0.75, 0.4] }],
  ['PAGE TURNER BOOKS', 'books', 0xc8e2c3, { awning: 0x7a5a48, bg: [0.2, 0.35, 0.3], fg: [1, 0.95, 0.8] }],
  ['GOLD COAST PAWN', 'pawn', 0xf4e08f, { bg: [0.95, 0.78, 0.25], fg: [0.4, 0.15, 0.1] }],
];
let shopN = 0;

/** a tall city building: a shopfront on the ground floor, bands of window above */
function tower(x, z, w, d, h, wall, face, name) {
  G.box(x, h / 2, z, w, h, d, wall);
  // the roof: tar and gravel inside a parapet, with plant on it
  G.with(4, () => G.box(x, h + 0.1, z, w + 0.3, 0.2, d + 0.3, 0x8a8c94));
  for (const s of [-1, 1]) {
    G.box(x, h + 0.45, z + s * (d / 2 + 0.05), w + 0.3, 0.7, 0.2, 0x6f727c);
    G.box(x + s * (w / 2 + 0.05), h + 0.45, z, 0.2, 0.7, d + 0.1, 0x6f727c);
    G.box(x, h + 0.82, z + s * (d / 2 + 0.05), w + 0.36, 0.06, 0.26, TRIM);
    G.box(x + s * (w / 2 + 0.05), h + 0.82, z, 0.26, 0.06, d + 0.16, TRIM);
  }
  const nac = 1 + Math.floor(r() * Math.min(4, (w * d) / 60));
  for (let i = 0; i < nac; i++) acUnit(G, x + rnd(-w / 2 + 1.5, w / 2 - 1.5, r), h + 0.2, z + rnd(-d / 2 + 1.5, d / 2 - 1.5, r));
  for (let i = 0; i < 3; i++) G.cyl(x + rnd(-w / 2 + 1, w / 2 - 1, r), h + 0.2, z + rnd(-d / 2 + 1, d / 2 - 1, r), 0.18, 0.6, 0x9aa0a8, 6);
  if (r() < 0.5) G.box(x + rnd(-w / 4, w / 4, r), h + 0.35, z + rnd(-d / 4, d / 4, r), 1.4, 0.3, 1.4, 0x5a6a7a);
  if (r() < 0.6) G.box(x + rnd(-w / 4, w / 4, r), h + 1.0, z + rnd(-d / 4, d / 4, r), rnd(2, 4, r), 1.6, rnd(2, 3.5, r), 0xb8bcc4);
  if (r() < 0.3) { const tx = x - w / 4, tz = z + d / 5; G.cyl(tx, h + 0.2, tz, 1.3, 2.4, 0x8a6a4a, 8); G.cyl(tx, h + 2.6, tz, 1.4, 0.7, 0x6b5a4a, 8, 0.1); }
  // a darker base course
  G.box(x, 0.4, z, w + 0.06, 0.8, d + 0.06, 0x6b6a72);
  const floors = Math.max(2, Math.floor(h / 3.2));
  const band = r() < 0.5;
  for (let f = 1; f < floors; f++) {
    const wy = 1.9 + f * 3.2;
    if (wy > h - 0.8) break;
    for (const s of [-1, 1]) {
      if (band) {
        WG.box(x, wy, z + s * (d / 2 + 0.03), w - 0.9, 1.2, 0.08, C.window);
        WG.box(x + s * (w / 2 + 0.03), wy, z, 0.08, 1.2, d - 0.9, C.window);
      } else {
        const nw = Math.max(1, Math.floor(w / 2.6)), nd = Math.max(1, Math.floor(d / 2.6));
        for (let i = 0; i < nw; i++) WG.box(x - w / 2 + ((i + 0.5) * w) / nw, wy, z + s * (d / 2 + 0.03), 1.3, 1.4, 0.08, C.window);
        for (let i = 0; i < nd; i++) WG.box(x + s * (w / 2 + 0.03), wy, z - d / 2 + ((i + 0.5) * d) / nd, 0.08, 1.4, 1.3, C.window);
      }
    }
  }
  // the shopfront: big panes on the street side, each one breakable
  const nw = Math.max(1, Math.floor(w / 2.4));
  for (let i = 0; i < nw; i++) {
    const wx = x - w / 2 + ((i + 0.5) * w) / nw;
    if (i === Math.floor(nw / 2)) continue;
    const v0 = WG.p.length / 3;
    WG.box(wx, 1.7, z + face * (d / 2 + 0.03), 1.9, 1.6, 0.08, C.window);
    P.regWindow(WG, v0, wx, 1.7, z + face * (d / 2 + 0.07), 0, face, 1.9, 1.6);
  }
  const dx = x - w / 2 + ((Math.floor(nw / 2) + 0.5) * w) / nw;
  G.box(dx, 1.2, z + face * (d / 2 + 0.05), 1.6, 2.4, 0.1, 0x3a3a48);
  if (r() < 0.5) G.box(x, 3.0, z + face * (d / 2 + 0.7), w * 0.9, 0.15, 1.4, pick([0xd2473f, 0x2f5a4a, 0x3f6fa3, 0xd09a3a, 0x7d3f8c], r));
  if (name) sign(name, x, 3.9, z + face * (d / 2 + 0.35), pick([[0.15, 0.2, 0.3], [0.85, 0.2, 0.2], [0.95, 0.95, 0.9]], r), [1, 0.9, 0.5]);
  const c = rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  c.tall = true; c.h = h + 0.5; c.col = wall;
  occupy(x - w / 2 - 1, z - d / 2 - 1, x + w / 2 + 1, z + d / 2 + 1);
  W.footprints.push([x - w / 2, z - d / 2, w, d]);
}

const STORE_NAMES = ['DRY CLEAN', 'NAILS', 'PHONE FIX', 'BAGELS', 'SHOES', 'OPTICAL', 'PIZZA', 'FLOWERS', 'TAILOR', 'VAPE', 'CAFE', 'GYM', 'DENTIST', 'NOODLES', 'TATTOO', 'BARBER'];

function cityPark(x0, z0, x1, z1) {
  G.flat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.03, C.grass);
  W.parks.push([x0, z0, x1, z1]);
  G.flat((x0 + x1) / 2, (z0 + z1) / 2, 2.4, z1 - z0, 0.05, C.walk);
  G.flat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, 2.4, 0.05, C.walk);
  const n = Math.floor(((x1 - x0) * (z1 - z0)) / 45);
  for (let i = 0; i < n; i++) {
    const x = rnd(x0 + 1.5, x1 - 1.5, r), z = rnd(z0 + 1.5, z1 - 1.5, r);
    if (Math.abs(x - (x0 + x1) / 2) < 2.5 || Math.abs(z - (z0 + z1) / 2) < 2.5) continue;
    if (r() < 0.75) { addSprite(PIX.tree(Math.floor(r() * 10), r() < 0.2), x, z); const c = circle(x, z, 0.4); c.spr = [6.4, 6.4]; }
    else addSprite(PIX.bush(Math.floor(r() * 10)), x, z);
  }
  for (let i = 0; i < 3; i++) P.bench((x0 + x1) / 2 + 2.2, z0 + (z1 - z0) * (0.2 + i * 0.3), Math.PI / 2);
  occupy(x0, z0, x1, z1);
}

function cityBlock(bx0, bz0, bx1, bz1, bi, bj) {
  ring(bx0, bz0, bx1, bz1);
  occupy(bx0, bz0, bx1, bz0 + 2.5); occupy(bx0, bz1 - 2.5, bx1, bz1);
  occupy(bx0, bz0, bx0 + 2.5, bz1); occupy(bx1 - 2.5, bz0, bx1, bz1);
  const ix0 = bx0 + 3.3, ix1 = bx1 - 3.3, iz0 = bz0 + 3.3, iz1 = bz1 - 3.3;
  // lamps and furniture at the kerb
  for (const [zz, arm] of [[bz0 + 0.5, -1], [bz1 - 0.5, 1]]) {
    for (let x = bx0 + 8; x < bx1 - 6; x += 26) lamp(x, zz, [[0, arm]]);
    streetRow(bx0 + 4, bx1 - 4, zz, (x) => ((x - bx0 - 8) % 26 + 26) % 26 < 2.5, 9);
  }
  const center = Math.exp(-(((bx0 + bx1) / 2 - 600) ** 2 + ((bz0 + bz1) / 2) ** 2) / (2 * 95 * 95));
  // a park in the odd block
  if ((bi === 2 && bj === 1) || (bi === 4 && bj === 4)) { cityPark(ix0, iz0, ix1, iz1); return; }
  const deep = iz1 - iz0 > 34;
  const rows = deep ? [[iz0, (iz0 + iz1) / 2 - 1, -1], [(iz0 + iz1) / 2 + 1, iz1, 1]] : [[iz0, iz1, (bz0 + bz1) / 2 < 0 ? 1 : -1]];
  for (const [z0, z1, face] of rows) {
    const n = Math.max(1, Math.round((ix1 - ix0) / 21));
    for (let k = 0; k < n; k++) {
      const px0 = ix0 + ((ix1 - ix0) * k) / n, px1 = ix0 + ((ix1 - ix0) * (k + 1)) / n;
      const pw = px1 - px0 - 1.2, pd = z1 - z0, cx = (px0 + px1) / 2, cz = (z0 + z1) / 2;
      const roll = r();
      // the ground-floor shops you can walk into sit on the boulevard
      const onBlvd = (face > 0 && Math.abs(z1 - (-8)) < 6) || (face < 0 && Math.abs(z0 - 8) < 6);
      if (onBlvd && shopN < CITY_SHOPS.length && (k + bi) % 2 === 0) {
        const [name, inside, wall, o] = CITY_SHOPS[shopN++];
        const dd = Math.min(pd, 14), zz = face > 0 ? z1 - dd / 2 : z0 + dd / 2;
        W.places[name] = room(cx, zz, Math.min(pw, 18), dd, 5, wall, 0x7d808a, { face, flat: true, inside, sign: name, ...o });
        if (dd < pd - 4) tower(cx, face > 0 ? z0 + (pd - dd - 1) / 2 : z1 - (pd - dd - 1) / 2, pw, pd - dd - 1, rnd(9, 14, r) + 10 * center, pick(TOWER, r), -face);
        continue;
      }
      if (roll < 0.1 && !onBlvd) {
        // a parking lot
        G.flat(cx, cz, pw, pd, 0.02, C.lot);
        occupy(px0, z0, px1, z1);
        for (let x = px0 + 2.4; x <= px1 - 2.4; x += 2.8) { G.flat(x, cz, 0.12, pd - 3, 0.035, C.line); W.parking.push({ x: x + 1.4, z: cz, yaw: 0, p: 0.5 }); }
        continue;
      }
      const h = rnd(8, 13, r) + 13 * center * rnd(0.6, 1.1, r);
      const name = r() < 0.45 ? pick(STORE_NAMES, r) : null;
      tower(cx, cz, pw, pd, h, pick(TOWER, r), face, name);
    }
  }
}

function buildCity() {
  const { x0, x1, z0, z1 } = CITY;
  // paving, and a seawall round the edge
  G.quad([x0 - 3, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0 - 3, 0, z1], [0, 1, 0], colA(0xa9a397));
  G.box(x0 - 2, -0.6, 0, 2.5, 1.4, z1 - z0, 0x8d8a94);
  G.box(x1 + 1, -0.6, 0, 2, 1.4, z1 - z0, 0x8d8a94);
  for (const zz of [z0, z1]) G.box((x0 + x1) / 2, -0.6, zz, x1 - x0 + 6, 1.4, 2, 0x8d8a94);
  for (const zz of [z0 + 0.5, z1 - 0.5]) {
    // the north rail breaks where the bridge to the mainland leaves (x = 600)
    const runs = zz < 0 ? [[x0, 594], [606, x1]] : [[x0, x1]];
    for (const [a, b] of runs) { G.box((a + b) / 2, 0.5, zz, b - a, 1, 0.2, 0x6b6a72); rect(a, zz - 0.15, b, zz + 0.15); }
  }
  G.box(x1 - 0.5, 0.5, 0, 0.2, 1, z1 - z0, 0x6b6a72); rect(x1 - 0.65, z0, x1 - 0.35, z1);
  // the promenade along the water
  for (const [za, zb] of [[z0 + 1, -8.8], [8.8, z1 - 1]]) {
    G.flat(x0 + 5, (za + zb) / 2, 8, zb - za, 0.04, C.walk);
    G.box(x0 + 0.4, 0.5, (za + zb) / 2, 0.15, 1, zb - za, 0x6b6a72);
    rect(x0 + 0.25, za, x0 + 0.55, zb);
    for (let z = za + 4; z < zb - 4; z += 16) { lamp(x0 + 9, z, [[-1, 0]]); P.bench(x0 + 2.2, z + 6, -Math.PI / 2); }
    W.loops.push({ pts: [[x0 + 5, za + 1], [x0 + 5, zb - 1]], closed: false });
    occupy(x0 - 2, za, x0 + 10, zb);
  }
  const XB2 = [x0 + 12, ...CA, x1 - 3], ZB2 = [z0 + 3, ...CZ, z1 - 3];
  for (let i = 0; i < XB2.length - 1; i++) for (let j = 0; j < ZB2.length - 1; j++) {
    const hl = (k) => (k === 0 ? 8 : 4);
    const bx0 = XB2[i] + (i > 0 ? 4 : 0), bx1 = XB2[i + 1] - (i < XB2.length - 2 ? 4 : 0);
    const bz0 = ZB2[j] + (j > 0 ? hl(CZ[j - 1]) : 0), bz1 = ZB2[j + 1] - (j < ZB2.length - 2 ? hl(CZ[j]) : 0);
    if (i === 0) {
      // the strip between the promenade and the first avenue is a long green
      if (bx1 - bx0 > 6) { ring(bx0, bz0, bx1, bz1); cityPark(bx0 + 2.5, bz0 + 2.5, bx1 - 2.5, bz1 - 2.5); }
      continue;
    }
    cityBlock(bx0, bz0, bx1, bz1, i, j);
  }
  // crossings at the city junctions
  for (let i = 0; i < CA.length; i++) for (let j = 0; j < CZ.length; j++) {
    const n = W.nodes[`C${i}_${j}`], hz = CZ[j] === 0 ? 8 : 4;
    const has = (dx, dz) => n.nbrs.some((o) => Math.sign(W.nodes[o].x - n.x) === dx && Math.sign(W.nodes[o].z - n.z) === dz);
    for (const s of [-1, 1]) {
      if (has(0, s)) for (let k = -3; k <= 3; k++) G.flat(n.x + k * 1.1, n.z + s * (hz + 1.25), 0.55, 2.4, 0.045, C.line);
      if (has(s, 0)) for (let k = -Math.floor(hz / 1.15); k <= Math.floor(hz / 1.15); k++) G.flat(n.x + s * 5.25, n.z + k * 1.15, 2.4, 0.55, 0.045, C.line);
    }
  }
  W.places.city = { x: 600, z: 10 };
}

// --- the back streets wind: a smooth curve through hand-placed points -----------------------------
function smoothZ(pts) {
  const m = (k) => {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    let i = 0;
    while (x > pts[i + 1][0]) i++;
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * z0 + (t3 - 2 * t2 + t) * h * m(i) + (-2 * t3 + 3 * t2) * z1 + (t3 - t2) * h * m(i + 1);
  };
}
// the north street dips towards the water and back; it runs straight past the bait shop and the marina
export const NZf = smoothZ([[-225, -48], [-205, -51], [-185, -54], [-160, -52.5], [-140, -48.5], [-120, -48], [-60, -48], [-40, -50], [-15, -53], [15, -52], [40, -48], [62, -50.5], [90, -54], [118, -51], [135, -48], [225, -48]]);
// the south street swings between the shops and the beach
export const SZf = smoothZ([[-225, 42], [-195, 45], [-165, 48], [-135, 44.5], [-105, 42.5], [-75, 46], [-45, 49], [-15, 46], [15, 43.5], [45, 42.5], [75, 45.5], [105, 48.5], [135, 46], [165, 43.5], [195, 45.5], [225, 42]]);
export const beachZ = (x) => (Math.abs(x) <= 229 ? SZf(x) + 6.5 : 48.5);
const slope = (f, x) => (f(x + 0.5) - f(x - 0.5));
// crescents: lanes that loop off the north street towards the water, houses with docks round the outside
const CRES = [{ id: 'QA', xc: -170, a: 28, b: 16 }, { id: 'QB', xc: 90, a: 28, b: 12 }];
const cresPt = (q, t) => { const x = q.xc + q.a * Math.cos(t); return [x, NZf(x) - q.b * Math.sin(t)]; };

/** a chain of road nodes along a curve; the edges are flagged so the plain straight drawing skips them */
function chain(ids, pts, k0 = 'st') {
  for (let k = 0; k < pts.length; k++) if (!W.nodes[ids[k]]) { node(ids[k], pts[k][0], pts[k][1]); W.nodes[ids[k]].curve = true; }
  for (let k = 0; k < pts.length - 1; k++) { link(ids[k], ids[k + 1], k0); W.edges[W.edges.length - 1].curve = true; }
}
// --- the town bends: one gentle wave through Main Street, applied to everything built on the island --
// The island is laid out straight, then every vertex, collider, path and marker is moved sideways by TW(x).
const TWf = smoothZ([[-300, 0], [-285, 0], [-200, 6], [-90, -5], [20, 6], [130, -5], [230, 5], [285, 0], [300, 0]]);
export const TW = (x) => (Math.abs(x) >= 300 ? 0 : TWf(x));
const TWs = (x) => TW(x + 0.25) - TW(x - 0.25) ? (TW(x + 0.25) - TW(x - 0.25)) / 0.5 : 0;
function colBounds(c) {
  if (c.t === 0) return [c.x0, c.z0, c.x1, c.z1];
  if (c.t === 1) return [c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r];
  const ex = Math.abs(c.hx * c.cs) + Math.abs(c.hz * c.sn), ez = Math.abs(c.hx * c.sn) + Math.abs(c.hz * c.cs);
  return [c.cx - ex, c.cz - ez, c.cx + ex, c.cz + ez];
}
function bendWorld(n0) {
  // meshes built in world space get their vertices moved; anything placed by position is moved as a whole
  const done = new Set();
  const visit = (o) => {
    const atO = o.position.lengthSq() === 0 && o.rotation.x === 0 && o.rotation.y === 0 && o.rotation.z === 0;
    if (atO && (o.isMesh || o.isLine) && !o.isSprite && o.geometry?.attributes.position) {
      if (done.has(o.geometry)) return;
      done.add(o.geometry);
      const a = o.geometry.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) a[i + 2] += TW(a[i]);
      o.geometry.attributes.position.needsUpdate = true;
      o.geometry.computeBoundingSphere();
      return;
    }
    if (atO && !o.isMesh && !o.isSprite && o.children.length) { o.children.forEach(visit); return; }
    o.position.z += TW(o.position.x);
  };
  scene.children.slice(n0).forEach(visit);
  // colliders: boxes become boxes turned to follow the bend (long ones in pieces)
  const extra = [];
  for (const c of W.cols) {
    if (c.t === 1) { c.z += TW(c.x); continue; }
    if (c.t === 2) { if (!TW(c.cx) && !TWs(c.cx)) continue; c.cz += TW(c.cx); c.yaw -= Math.atan(TWs(c.cx)); c.cs = Math.cos(c.yaw); c.sn = Math.sin(c.yaw); continue; }
    if (!TW(c.x0) && !TW(c.x1) && !TW((c.x0 + c.x1) / 2)) continue;
    const hx = (c.x1 - c.x0) / 2, hz = (c.z1 - c.z0) / 2, cz = (c.z0 + c.z1) / 2, n = Math.max(1, Math.ceil((hx * 2) / 12));
    for (let i = 0; i < n; i++) {
      const px = c.x0 + (hx * 2 * (i + 0.5)) / n, yaw = -Math.atan(TWs(px));
      const o = i === 0 ? c : { ...c };
      Object.assign(o, { t: 2, cx: px, cz: cz + TW(px), hx: hx / n, hz, yaw, cs: Math.cos(yaw), sn: Math.sin(yaw) });
      if (i) extra.push(o);
    }
  }
  W.cols.push(...extra);
  W.grid.clear();
  W.cols.forEach((c, id) => {
    const [x0, z0, x1, z1] = colBounds(c);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j);
        if (!W.grid.has(k)) W.grid.set(k, []);
        W.grid.get(k).push(id);
      }
  });
  // the road graph, walking paths, parking, places and markers
  for (const id in W.nodes) { const n = W.nodes[id]; n.z += TW(n.x); }
  // walking paths get extra points along long sides first, so people keep to the bent sidewalks
  const remap = [];
  for (const l of W.loops) {
    const out = [], n = l.pts.length, idx = [];
    remap.push(idx);
    for (let i = 0; i < n; i++) {
      const p = l.pts[i], q = l.pts[(i + 1) % n];
      idx.push(out.length);
      out.push(p);
      if (!l.closed && i === n - 1) break;
      const m = Math.floor(Math.abs(q[0] - p[0]) / 10);
      for (let k = 1; k < m; k++) out.push([p[0] + ((q[0] - p[0]) * k) / m, p[1] + ((q[1] - p[1]) * k) / m]);
    }
    l.pts = out;
    for (const p of l.pts) p[1] += TW(p[0]);
  }
  // the crossing table was keyed by the old corner numbers
  const cross = new Map();
  for (const [key, list] of W.cross) cross.set(Math.floor(key / 1000) * 1000 + remap[Math.floor(key / 1000)][key % 1000], list.map(([lj, m]) => [lj, remap[lj][m]]));
  W.cross = cross;
  const seen = new Set();
  const pt = (o) => { if (!o || seen.has(o) || typeof o.x !== 'number' || typeof o.z !== 'number') return; seen.add(o); o.z += TW(o.x); };
  W.parking.forEach(pt); W.police.forEach(pt); Object.values(W.places).forEach(pt);
  for (const R of W.interiors) { pt(R.door); if (R.light) { const q = R.light; q.z += TW(q.x); } }
  W.footprints = W.footprints.map((f) => {
    if (f[4] === undefined) { const cx = f[0] + f[2] / 2, cz = f[1] + f[3] / 2; return TW(cx) || TWs(cx) ? [cx, cz + TW(cx), f[2], f[3], -Math.atan(TWs(cx))] : f; }
    return [f[0], f[1] + TW(f[0]), f[2], f[3], f[4] - Math.atan(TWs(f[0]))];
  });
  P.bendWindows(TW);
  W.warped = true;
  // a parking bay a car body would not fit in (a tree, a pole) is left empty
  const fits = (sp) => [-1.4, 0, 1.4].every((t) => !contacts(sp.x + Math.sin(sp.yaw) * t, sp.z + Math.cos(sp.yaw) * t, 0.9).some((k) => !k.c.prop));
  W.parking = W.parking.filter(fits);
}

// --- the highway out of town: straight down Main Street, then it sweeps out over the water ----------
// east it bows south over the channel and comes back level to meet the city boulevard;
// west it bends north and runs out to the barrier at the end of the old bridge
const HW_END = -560, HE_X = 440;
const sstep = (t) => t * t * (3 - 2 * t);
export function HZ(x) {
  if (x > 300 && x < HE_X) return 18 * (1 - Math.cos((2 * Math.PI * (x - 300)) / (HE_X - 300))) / 2;
  if (x < -300) return -28 * sstep(Math.min(1, (-300 - x) / 132));
  return 0;
}
const hwPts = (xa, xb, step = 2) => {
  const out = [], n = Math.ceil(Math.abs(xb - xa) / step);
  for (let k = 0; k <= n; k++) { const x = xa + ((xb - xa) * k) / n; out.push([x, HZ(x)]); }
  return out;
};
function highwayNodes() {
  node('Hw300', -300, 0); node('He300', 300, 0);
  hwChain('Hw300', 'H0', 'Hw_'); hwChain('H5', 'He300', 'He_');
  for (const [xa, xb, end, pre] of [[-300, HW_END, 'HW', 'Hwc'], [300, HE_X, 'HE', 'Hec']]) {
    const n = Math.round(Math.abs(xb - xa) / 12), ids = [xa < 0 ? 'Hw300' : 'He300'], pts = [[xa, 0]];
    for (let k = 1; k <= n; k++) { const x = xa + ((xb - xa) * k) / n; ids.push(k === n ? end : pre + k); pts.push([x, HZ(x)]); }
    chain(ids, pts, 'hw');
  }
}
/** upright faces along a polyline at offset `off`, from y0 up to y1, facing out on that side */
function wallAlong(pts, off, y0, y1, colr) {
  const q = offsetPts(pts, off), k = colA(colr), sg = Math.sign(off) || 1;
  for (let i = 0; i < q.length - 1; i++) {
    const [ax, az] = q[i], [bx, bz] = q[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / l) * sg, nz = ((bx - ax) / l) * sg;
    G.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [nx, 0, nz], k);
  }
}
function lineAlong(pts, off, colr, dashed) {
  const q = offsetPts(pts, off);
  let acc = 0;
  for (let i = 0; i < q.length - 1; i++) {
    const [ax, az] = q[i], [bx, bz] = q[i + 1], l = Math.hypot(bx - ax, bz - az);
    acc += l;
    if (!dashed || acc % 6 < 3) G.flat((ax + bx) / 2, (az + bz) / 2, 0.18, l + (dashed ? 0 : 0.05), 0.045, colr, Math.atan2(bx - ax, bz - az));
  }
}
function drawHighwayCurves() {
  for (const s of [-1, 1]) {
    const xEnd = s > 0 ? HE_X : HW_END, pts = hwPts(s * 300, xEnd);
    ribbon(pts, -HWH, HWH, 0.03, C.road);
    for (const o of [-4.5, 4.5]) lineAlong(pts, o, C.line, true);
    for (const o of [-7.5, 7.5]) lineAlong(pts, o, C.line, false);
    // the raised median, curb and grass, stopping short of the city junction and the barrier
    const med = pts.filter((p) => Math.abs(p[0]) > 301 && (s < 0 || Math.abs(p[0] - xEnd) > 1.5));
    ribbon(med, -1.1, 1.1, 0.2, 0xd8d3c6);
    ribbon(med, -0.9, 0.9, 0.205, C.grass);
    for (const o of [-1.1, 1.1]) wallAlong(med, o, 0.03, 0.2, 0xd8d3c6);
    for (const p of pts) occupy(p[0] - HWH - 3, p[1] - HWH - 3, p[0] + HWH + 3, p[1] + HWH + 3);
    // the bridge: a deck with rails over the water, on piers
    const deck = pts.filter((p) => Math.abs(p[0]) >= 300 && (s > 0 || mainF(p[0], p[1]) < 7));
    for (const o of [-8.2, 8.2]) wallAlong(deck, o, -0.8, 0.02, 0xa29fa8);
    ribbon(deck, -8.2, 8.2, 0.015, 0xa29fa8);
    let acc = 0;
    for (let i = 0; i < deck.length - 1; i++) {
      const [ax, az] = deck[i], [bx, bz] = deck[i + 1], l = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
      const dx = (bx - ax) / l, dz = (bz - az) / l, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      for (const o of [-8.6, 8.6]) {
        const cx = mx - dz * o, cz = mz + dx * o;
        G.box(cx, 0.45, cz, 0.35, 0.9, l + 0.12, 0xd8d3c6, yaw);
        obb(cx, cz, 0.3, l / 2 + 0.06, yaw);
      }
      acc += l;
      if (acc >= 16 && !isLand(mx, mz)) { acc = 0; G.box(mx, -1.5, mz, 10, 2.2, 2, 0x8d8a94, yaw); }
      // the deck is walkable ground: a run of small boxes along the curve
      const ex = Math.abs(dz) * 8.8 + Math.abs(dx) * (l / 2 + 0.2), ez = Math.abs(dx) * 8.8 + Math.abs(dz) * (l / 2 + 0.2);
      W.walk.push([mx - ex, mz - ez, mx + ex, mz + ez]);
    }
    // street lamps down the middle
    for (let k = 25; k < deck.length - 6; k += 25) { const [x, z] = deck[k]; lamp(x, z, [[0, 1], [0, -1]]); }
  }
}
function backStreetNodes(pre, f, i, stops) {
  const xa = XS[i], xb = XS[i + 1], xs = [xa, ...stops.filter((x) => x > xa && x < xb), xb];
  const ids = [pre + i], pts = [[xa, f(xa)]];
  for (let s = 0; s < xs.length - 1; s++) {
    const n = Math.max(1, Math.round((xs[s + 1] - xs[s]) / 12));
    for (let k = 1; k <= n; k++) {
      const x = xs[s] + ((xs[s + 1] - xs[s]) * k) / n;
      const last = s === xs.length - 2 && k === n;
      const stop = k === n && !last;
      ids.push(last ? pre + (i + 1) : stop ? `${pre}m${Math.round(x)}` : `${pre}${i}_${s}_${k}`);
      pts.push([x, f(x)]);
    }
  }
  chain(ids, pts);
}
function crescentNodes(q) {
  const ids = [`Nm${Math.round(q.xc + q.a)}`], pts = [cresPt(q, 0)];
  const n = 6;
  for (let k = 1; k < n; k++) { ids.push(`${q.id}_${k}`); pts.push(cresPt(q, (Math.PI * k) / n)); }
  ids.push(`Nm${Math.round(q.xc - q.a)}`); pts.push(cresPt(q, Math.PI));
  chain(ids, pts);
}

/** a strip along a polyline, between offsets o0 and o1 on its left (+z for a line running +x) */
function ribbon(pts, o0, o1, y, colr) {
  const nrm = (i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    return [-dz / l, dx / l];
  };
  const k = colA(colr);
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], na = nrm(i), nb = nrm(i + 1);
    G.quad([ax + na[0] * o0, y, az + na[1] * o0], [bx + nb[0] * o0, y, bz + nb[1] * o0], [bx + nb[0] * o1, y, bz + nb[1] * o1], [ax + na[0] * o1, y, az + na[1] * o1], [0, 1, 0], k);
  }
}
function dashAlong(pts, skip) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az);
    acc += l;
    if (acc % 6 < 3 && !skip(ax, az)) G.flat((ax + bx) / 2, (az + bz) / 2, 0.18, l, 0.045, C.yellow, Math.atan2(bx - ax, bz - az));
  }
}
const offsetPts = (pts, off) => pts.map((p, i) => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
  return [p[0] - (dz / l) * off, p[1] + (dx / l) * off];
});
function drawCurves() {
  const nearJ = (x, z) => XS.some((xs) => Math.hypot(xs - x, (z < 0 ? NZf(xs) : SZf(xs)) - z) < 7) || CRES.some((q) => [q.xc - q.a, q.xc + q.a].some((m) => Math.hypot(m - x, NZf(m) - z) < 7));
  for (const [f, sgn] of [[NZf, -1], [SZf, 1]]) {
    const pts = [];
    for (let x = -225; x <= 225.01; x += 2) pts.push([x, f(x)]);
    ribbon(pts, -STH, STH, 0.03, C.road);
    dashAlong(pts, nearJ);
    for (const p of pts) occupy(p[0] - STH - 3, p[1] - STH - 3, p[0] + STH + 3, p[1] + STH + 3);
    // the sidewalk on the far side, broken where a crescent leaves
    const gaps = sgn < 0 ? CRES.flatMap((q) => [q.xc - q.a, q.xc + q.a]) : [];
    let run = [];
    const flush = () => {
      if (run.length > 1) {
        ribbon(run, sgn * STH, sgn * (STH + 2.5), 0.06, C.walk);
        W.loops.push({ pts: offsetPts(run, sgn * (STH + 1.25)).filter((_, i, a) => i % 3 === 0 || i === a.length - 1), closed: false });
        for (const p of offsetPts(run, sgn * (STH + 1.25))) occupy(p[0] - 1.5, p[1] - 1.5, p[0] + 1.5, p[1] + 1.5);
      }
      run = [];
    };
    for (let x = -229; x <= 229.01; x += 2) {
      if (gaps.some((g) => Math.abs(g - x) < 5.5)) { flush(); continue; }
      run.push([x, f(x)]);
    }
    flush();
  }
  for (const q of CRES) {
    const pts = [];
    for (let k = 0; k <= 60; k++) pts.push(cresPt(q, (Math.PI * k) / 60));
    ribbon(pts, -STH, STH, 0.031, C.road);
    for (const p of pts) occupy(p[0] - STH - 1, p[1] - STH - 1, p[0] + STH + 1, p[1] + STH + 1);
  }
}

// --- a block's sidewalk ring round any outline (the back edge can follow a curved street) -----------
function ringPoly(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1;
  const inset = (d) => poly.map((p, i) => {
    const a = poly[(i - 1 + poly.length) % poly.length], b = poly[(i + 1) % poly.length];
    const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]], l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
    const n1 = [(-e1[1] / l1) * s, (e1[0] / l1) * s], n2 = [(-e2[1] / l2) * s, (e2[0] / l2) * s];
    let nx = n1[0] + n2[0], nz = n1[1] + n2[1];
    const l = Math.hypot(nx, nz); nx /= l; nz /= l;
    const k = d / Math.max(0.3, nx * n1[0] + nz * n1[1]);
    return [p[0] + nx * k, p[1] + nz * k];
  });
  const inner = inset(2.5), k = colA(C.walk);
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    G.quad([poly[i][0], 0.06, poly[i][1]], [poly[j][0], 0.06, poly[j][1]], [inner[j][0], 0.06, inner[j][1]], [inner[i][0], 0.06, inner[i][1]], [0, 1, 0], k);
    const x0 = Math.min(poly[i][0], poly[j][0], inner[i][0], inner[j][0]), x1 = Math.max(poly[i][0], poly[j][0], inner[i][0], inner[j][0]);
    const z0 = Math.min(poly[i][1], poly[j][1], inner[i][1], inner[j][1]), z1 = Math.max(poly[i][1], poly[j][1], inner[i][1], inner[j][1]);
    if ((x1 - x0) * (z1 - z0) < 400) occupy(x0, z0, x1, z1);
    else { for (let t = 0; t <= 1; t += 0.05) { const x = lerpN(poly[i][0], poly[j][0], t), z = lerpN(poly[i][1], poly[j][1], t); occupy(x - 2.6, z - 2.6, x + 2.6, z + 2.6); } }
  }
  const mid = inset(1.25);
  // keep the corners and every few points along a curve for people to walk to
  W.loops.push({ pts: mid.filter((_, i) => i < 3 || i === mid.length - 1 || i % 3 === 0), closed: true });
}
function curvedBlock(i, north) {
  const x0 = XB[i] + STH, x1 = XB[i + 1] - STH, f = north ? NZf : SZf, back = (x) => f(x) + (north ? STH : -STH), front = north ? -HWH : HWH;
  const poly = [[x0, front], [x1, front], [x1, back(x1)]];
  for (let x = x1 - 4; x > x0 + 0.5; x -= 4) poly.push([x, back(x)]);
  poly.push([x0, back(x0)]);
  ringPoly(poly);
}

// --- houses that face a curved street ------------------------------------------------------------
/** a house at (cx, cz) whose front faces along (fx, fz); `toRoad` is how far the front property line is */
function houseAt(cx, cz, fx, fz, toRoad, docked = false) {
  const yaw = Math.atan2(fx, fz);
  const L = new Geo(), LW = new Geo(), wins = [];
  const w = rnd(8, 10, r), d = rnd(7, 8, r), h = 3.1, wall = pick(WALLS, r), roof = pick(ROOFS, r);
  L.with(1, () => L.box(0, h / 2, 0, w, h, d, wall));
  const rh = Math.min(w, d) * 0.3;
  L.with(roofPat(roof), () => L.prism(0, h, 0, w + 0.8, d + 0.8, rh, roof, w >= d, wall));
  trims(L, 0, 0, w, d, h, true, w >= d);
  if (r() < 0.45) { const chx = (r() - 0.5) * w * 0.5, chz = w >= d ? -d * 0.18 : 0; L.box(w >= d ? chx : -w * 0.18, h + rh * 0.75, w >= d ? chz : chx, 0.8, rh * 1.3, 0.8, 0x9a5a48); L.box(w >= d ? chx : -w * 0.18, h + rh * 1.42, w >= d ? chz : chx, 0.95, 0.12, 0.95, 0x6b4a40); }
  if (r() < 0.6) acUnit(L, -w / 2 - 0.9, 0, -d * 0.2);
  if (r() < 0.25) { L.cyl(w * 0.3, h + rh * 0.55, -d * 0.1, 0.38, 0.06, 0xe8e8ec, 10); L.box(w * 0.3, h + rh * 0.45, -d * 0.1, 0.06, 0.25, 0.06, 0x8a8f98); }
  const nw = Math.max(1, Math.floor(w / 3.2)), nd = Math.max(1, Math.floor(d / 3.4));
  for (let i = 0; i < nw; i++) for (const s of [-1, 1]) {
    if (s === 1 && i === Math.floor(nw / 2)) continue;
    const wx = -w / 2 + ((i + 0.5) * w) / nw, v0 = LW.p.length / 3;
    LW.box(wx, 1.6, s * (d / 2 + 0.03), 1.1, 1.0, 0.08, C.window);
    wins.push([v0, LW.p.length / 3, wx, s * (d / 2 + 0.07), 0, s]);
    frame(L, wx, 1.6, s * (d / 2 + 0.01), 'x', s);
  }
  for (let i = 0; i < nd; i++) for (const s of [-1, 1]) {
    const wz = -d / 2 + ((i + 0.5) * d) / nd, v0 = LW.p.length / 3;
    LW.box(s * (w / 2 + 0.03), 1.6, wz, 0.08, 1.0, 1.1, C.window);
    wins.push([v0, LW.p.length / 3, s * (w / 2 + 0.07), wz, s, 0]);
    frame(L, s * (w / 2 + 0.01), 1.6, wz, 'z', s);
  }
  L.box(0, 1.12, d / 2 + 0.03, 1.6, 2.34, 0.06, TRIM);
  L.box(0, 1.05, d / 2 + 0.05, 1.3, 2.1, 0.1, pick(DOORS, r));
  if (r() < 0.5) {
    // a small porch: boards, posts and a little roof
    L.with(5, () => L.box(0, 0.2, d / 2 + 1.1, 3.6, 0.4, 2.2, 0xb08a62));
    for (const s of [-1, 1]) L.box(s * 1.65, 1.4, d / 2 + 2.05, 0.16, 2.4, 0.16, TRIM);
    L.with(roofPat(roof), () => L.box(0, 2.65, d / 2 + 1.15, 4, 0.14, 2.5, roof));
  } else L.box(0, 0.15, d / 2 + 0.9, 3, 0.3, 1.8, 0xcfc6b4);
  const side = r() < 0.5 ? -1 : 1, dx = side * (w / 2 + 2.3);
  L.flat(dx, (toRoad - d / 2) / 2, 3.2, toRoad + d / 2, 0.025, C.lot);
  L.box(dx + side * 2.3, 0.5, toRoad - 0.6, 0.12, 1.0, 0.12, C.wood2);
  L.box(dx + side * 2.3, 1.05, toRoad - 0.6, 0.4, 0.3, 0.55, pick([0xd2473f, 0x3a3a44, 0xf1efe8], r));
  if (r() < 0.4) for (let i = -3; i <= 3; i++) L.box(i * 1.2, 0.45, toRoad - 0.4, 0.15, 0.9, 0.15, C.white);
  else if (r() < 0.4) L.box(0, 0.45, toRoad - 0.4, 8.4, 0.12, 0.08, C.white);
  G.append(L, cx, cz, yaw);
  const off = WG.append(LW, cx, cz, yaw), cs = Math.cos(yaw), sn = Math.sin(yaw);
  const W2 = (lx, lz) => [cx + lx * cs + lz * sn, cz - lx * sn + lz * cs];
  for (const [v0, v1, lx, lz, nx, nz] of wins) {
    const [x, z] = W2(lx, lz);
    P.regWindow(WG, off + v0, x, 1.6, z, nx * cs + nz * sn, -nx * sn + nz * cs, 1.1, 1.0, off + v1);
  }
  const c = obb(cx, cz, w / 2, d / 2, yaw);
  c.tall = true; c.h = h + Math.min(w, d) * 0.3 * 0.6 + 0.3; c.col = wall;
  const R2 = Math.max(w, d) / 2 + 1.5;
  occupy(cx - R2, cz - R2, cx + R2, cz + R2);
  const [ex, ez] = W2(dx, toRoad), [bx, bz] = W2(dx, -d / 2);
  occupy(Math.min(ex, bx) - 2, Math.min(ez, bz) - 2, Math.max(ex, bx) + 2, Math.max(ez, bz) + 2);
  W.footprints.push([cx, cz, w, d, yaw]);
  const [px, pz] = W2(dx, 0.5);
  W.parking.push({ x: px, z: pz, yaw: yaw + Math.PI, p: 0.55 });
  for (let i = 0; i < 2; i++) { const [bx2, bz2] = W2(-side * (w / 2 - 1 - i * 2.2), d / 2 + 0.6); addSprite(PIX.bush(Math.floor(r() * 9)), bx2, bz2); }
  if (docked) { const [kx] = W2(0, -d / 2); dock(kx, 9 + r() * 4); }
}
/** houses along a stretch of curved street, on the side `side` (+1: the +z side) */
function housesAlong(f, x0, x1, side, dist, toRoad) {
  const n = Math.floor((x1 - x0) / 16);
  for (let k = 0; k < n; k++) {
    const x = x0 + ((k + 0.5) * (x1 - x0)) / n, m = slope(f, x), l = Math.hypot(1, m);
    const nx = (-m / l) * side, nz = (1 / l) * side; // from the road towards the house
    houseAt(x + nx * dist, f(x) + nz * dist, -nx, -nz, toRoad);
  }
}
function buildCrescents() {
  for (const q of CRES) {
    // houses round the outside of the loop, backs to the water with a dock each
    const n = 5;
    for (let k = 0; k < n; k++) {
      const t = 0.42 + ((Math.PI - 0.84) * (k + 0.5)) / n, [x, z] = cresPt(q, t);
      const [ax, az] = cresPt(q, t - 0.01), [bx, bz] = cresPt(q, t + 0.01), tl = Math.hypot(bx - ax, bz - az);
      let nx = -(bz - az) / tl, nz = (bx - ax) / tl;
      if (nz > 0) { nx = -nx; nz = -nz; } // the outside of the loop is the side away from the street
      houseAt(x + nx * 9.5, z + nz * 9.5, -nx, -nz, 5.5, nz < -0.45);
    }
    sign(q.id === 'QA' ? 'HERON CRESCENT' : 'OSPREY CRESCENT', q.xc + q.a + 6, 2.6, NZf(q.xc + q.a) - 6, [0.2, 0.45, 0.3], [1, 1, 1], 0);
  }
}

// --- the minimap picture: one pixel is two metres ------------------------------------------------
export const MAP = { x0: -1180, z0: -1220, w: 1150, h: 780, s: 0.5 };
function makeMinimap() {
  const c = PIX.canvas(MAP.w, MAP.h), g = c.getContext('2d');
  g.fillStyle = '#2a9fa0'; g.fillRect(0, 0, MAP.w, MAP.h);
  drawMainlandMap(g, MAP, TW);
  const X = (x) => (x - MAP.x0) * MAP.s, Z = (z) => (z - MAP.z0) * MAP.s;
  for (let px = 0; px < MAP.w; px++) {
    const x = px / MAP.s + MAP.x0;
    const tw = TW(x), n = coastN(x) + tw, s = coastS(x) + tw, b = beachZ(x) + tw;
    if (Math.abs(x) > 345 || n >= s) continue;
    g.fillStyle = '#6fa64a'; g.fillRect(px, Z(n), 1, Z(s) - Z(n));
    if (s > b) { g.fillStyle = '#e2cd8e'; g.fillRect(px, Z(b), 1, Z(s) - Z(b)); }
  }
  g.fillStyle = '#9d9a8c';
  g.fillRect(X(CITY.x0), Z(CITY.z0), (CITY.x1 - CITY.x0) * MAP.s, (CITY.z1 - CITY.z0) * MAP.s);
  for (const pk of W.parks) { g.fillStyle = '#6fa64a'; g.fillRect(X(pk[0]), Z(pk[1]), (pk[2] - pk[0]) * MAP.s, (pk[3] - pk[1]) * MAP.s); }
  g.fillStyle = '#e2cd8e';
  g.beginPath(); g.arc(X(SANDBAR.x), Z(SANDBAR.z), SANDBAR.r * MAP.s, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#9b6b43';
  for (const w of W.walk) { const tw = TW((w[0] + w[2]) / 2); g.fillRect(X(w[0]), Z(w[1] + tw), Math.max(1, (w[2] - w[0]) * MAP.s), Math.max(1, (w[3] - w[1]) * MAP.s)); }
  g.fillStyle = '#3f3b4a';
  for (const f of W.footprints) {
    if (f[4] === undefined) { g.fillRect(X(f[0]), Z(f[1]), f[2] * MAP.s, f[3] * MAP.s); continue; }
    // a turned building: [centre x, centre z, w, d, yaw]
    g.save(); g.translate(X(f[0]), Z(f[1])); g.rotate(-f[4]); g.fillRect((-f[2] / 2) * MAP.s, (-f[3] / 2) * MAP.s, f[2] * MAP.s, f[3] * MAP.s); g.restore();
  }
  // roads as strokes, so curves and crescents read as curves
  g.strokeStyle = '#efe9da';
  for (const e of W.edges) {
    const A = W.nodes[e.a], B = W.nodes[e.b];
    g.lineWidth = half(e.k) * 2 * MAP.s;
    g.lineCap = e.curve ? 'round' : 'square';
    g.beginPath(); g.moveTo(X(A.x), Z(A.z)); g.lineTo(X(B.x), Z(B.z)); g.stroke();
  }
  return c;
}
