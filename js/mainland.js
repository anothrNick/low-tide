// The mainland round the bay: the rest of the state. A swamp to the west, farms and orange groves
// in the north-west, a lake with a small town in the middle, pine woods and an airstrip to the
// north-east, and a highway along the shore that joins the island's west bridge to the city.
// The land is one shape made of smooth curves, with a lake, a river and swamp ponds cut out of it.
import { THREE, Geo, mulberry, clamp } from './core.js';
import * as PIX from './pix.js';
import * as P from './props.js';

// --- the shape of the land -----------------------------------------------------------------------
/** a smooth curve through hand-placed [t, v] points, read back from a table */
function curve(pts, step = 2) {
  const m = (k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
  const f = (x) => {
    let i = 0;
    while (i < pts.length - 2 && x > pts[i + 1][0]) i++;
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], h = x1 - x0, t = clamp((x - x0) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * z0 + (t3 - 2 * t2 + t) * h * m(i) + (-2 * t3 + 3 * t2) * z1 + (t3 - t2) * h * m(i + 1);
  };
  const a = pts[0][0], b = pts[pts.length - 1][0], n = Math.ceil((b - a) / step), tab = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) tab[i] = f(a + i * step);
  return (x) => {
    if (x <= a) return tab[0];
    if (x >= b) return tab[n];
    const u = (x - a) / step, i = Math.floor(u);
    return tab[i] + (tab[i + 1] - tab[i]) * (u - i);
  };
}
// the bay's north shore (z of the water's edge, by x), with Pelican Point poking south towards the island
const NS = curve([[-800, -318], [-640, -326], [-560, -338], [-470, -350], [-380, -345], [-300, -334], [-230, -318], [-180, -296], [-150, -270], [-126, -258], [-104, -270], [-84, -300], [-50, -332], [20, -345], [120, -348], [220, -338], [320, -322], [400, -300], [470, -280], [540, -266], [620, -262], [700, -266], [780, -274], [860, -292], [940, -320], [1000, -352], [1150, -390]]);
const EC = curve([[-1300, 1040], [-1100, 1062], [-950, 1030], [-800, 1066], [-650, 1046], [-500, 1072], [-380, 1052], [-200, 1062]]);
const NC = curve([[-1300, -1150], [-1000, -1182], [-700, -1162], [-400, -1186], [-100, -1166], [200, -1182], [500, -1160], [800, -1176], [1200, -1160]]);
const WC = curve([[-1300, -1120], [-1000, -1150], [-700, -1128], [-400, -1150], [-100, -1134], [200, -1152], [450, -1138]]);
// the west lobe's east shore (x by z): the island's west bridge lands here
const WS = curve([[-520, -622], [-400, -612], [-320, -592], [-200, -572], [-100, -560], [-28, -548], [40, -556], [120, -574], [200, -604], [280, -646], [340, -690]]);
const SC = curve([[-1300, 330], [-1100, 300], [-950, 322], [-820, 292], [-700, 312], [-600, 300]]);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };
const smax = (a, b, k) => -smin(-a, -b, k);
/** roughly how far inside the coast a point is (negative out at sea), ignoring the lake and ponds */
export function coastF(x, z) {
  const fa = smin(smin(NS(x) - z, EC(z) - x, 40), smin(z - NC(x), x - WC(z), 40), 40);
  const fb = smin(smin(smin(WS(z) - x, SC(x) - z, 40), x - WC(z), 40), z - NC(x), 40);
  return smax(fa, fb, 60);
}
export const LAKE = { x: 40, z: -870 };
const lakeR = (a) => 130 + 16 * Math.sin(2 * a + 1) + 10 * Math.sin(3 * a + 0.4) + 6 * Math.sin(5 * a + 2);
function lakeD(x, z) {
  const dx = x - LAKE.x, dz = z - LAKE.z;
  if (Math.abs(dx) > 260 || Math.abs(dz) > 260) return 1e3;
  return Math.hypot(dx, dz) - lakeR(Math.atan2(dz, dx));
}
/** a smooth line through control points, sampled every `step` metres (the control points are kept) */
function spline(ctrl, step, before, after) {
  const P0 = before ? [before, ...ctrl] : [ctrl[0], ...ctrl], Q = after ? [...P0, after] : [...P0, ctrl[ctrl.length - 1]];
  const out = [], marks = [];
  for (let i = 1; i < Q.length - 2; i++) {
    const a = Q[i - 1], b = Q[i], c = Q[i + 1], d = Q[i + 2];
    const n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    marks.push(out.length);
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (j) => 0.5 * (2 * b[j] + (-a[j] + c[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  marks.push(out.length);
  out.push([ctrl[ctrl.length - 1][0], ctrl[ctrl.length - 1][1]]);
  return { pts: out, marks };
}
// the river runs out of the lake's south-west corner down to the bay, west of Pelican Point
const RIVER = spline([[-40, -800], [-80, -760], [-112, -718], [-118, -676], [-108, -630], [-130, -580], [-170, -540], [-198, -490], [-215, -440], [-240, -395], [-262, -352], [-272, -296]], 4).pts;
const RIVER_W = 7.5;
const RB = (() => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of RIVER) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } return [x0 - 40, z0 - 40, x1 + 40, z1 + 40]; })();
function segD(px, pz, ax, az, bx, bz) {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = clamp(((px - ax) * ex + (pz - az) * ez) / l2, 0, 1);
  return Math.hypot(ax + ex * t - px, az + ez * t - pz);
}
function lineD(pts, x, z) {
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segD(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}
function riverD(x, z) {
  if (x < RB[0] || x > RB[2] || z < RB[1] || z > RB[3]) return 1e3;
  return lineD(RIVER, x, z) - RIVER_W;
}

// --- roads (control points; a name in a point is a junction other roads meet at) -------------------
// kinds: hw four-lane highway, rd rural two-lane, st town street, dt dirt
const ROADS = [
  { k: 'hw', name: 'BAYSHORE HWY', before: [-520, -28], pts: [[-560, -28, 'HW'], [-598, -34], [-624, -68], [-634, -120, 'J_SW'], [-640, -200, 'J_CL'], [-632, -290], [-600, -372, 'J_NW'], [-540, -410], [-440, -428], [-340, -425], [-240, -418], [-150, -415, 'J_PT'], [-50, -425], [50, -430, 'J_9'], [160, -425], [280, -410], [400, -392], [500, -372], [600, -358, 'J_E']] },
  { k: 'st', pts: [[600, -130, 'C2_0'], [600, -190], [600, -262], [600, -300], 'J_E'] },
  { k: 'rd', name: 'FOREST RD', pts: ['J_E', [612, -430], [606, -500], [596, -545, 'J_AF'], [572, -625], [540, -700], [522, -748, 'J_LK'], [540, -810], [562, -852, 'J_N'], [612, -912], [672, -952, 'CG']] },
  { k: 'rd', pts: ['J_AF', [650, -552], [712, -560, 'AF']] },
  { k: 'st', pts: [[-50, -620, 'T_W'], [40, -620, 'T0'], [140, -620, 'T_E']] },
  { k: 'st', pts: [[-50, -680, 'T_NW'], [40, -680, 'T_N'], [140, -680, 'T_NE']] },
  { k: 'st', pts: ['T_W', 'T_NW'] },
  { k: 'st', pts: ['T_E', 'T_NE'] },
  { k: 'st', pts: [[40, -570, 'T_S'], 'T0', 'T_N'] },
  { k: 'rd', name: 'ROUTE 9', pts: ['J_9', [48, -485], [42, -535], 'T_S'] },
  { k: 'rd', name: 'LAKE RD', pts: ['T_E', [230, -638], [330, -688, 'J_DI'], [430, -735], 'J_LK'] },
  { k: 'dt', pts: ['J_LK', [600, -762], [700, -774], [800, -792, 'SM']] },
  { k: 'rd', name: 'RIDGE RD', pts: ['J_N', [480, -905], [380, -962], [280, -1020, 'J_NP'], [150, -1062], [20, -1074], [-110, -1060], [-240, -1020], [-360, -960], [-440, -902], [-470, -850, 'J_GR']] },
  { k: 'rd', name: 'GROVE RD', pts: ['J_NW', [-576, -452], [-556, -540, 'J_F1'], [-560, -640], [-532, -740], [-494, -808], 'J_GR'] },
  { k: 'rd', name: 'COUNTY RD 12', pts: ['J_GR', [-380, -828], [-282, -770, 'J_JY'], [-192, -706], [-118, -656], [-84, -628], 'T_W'] },
  { k: 'st', pts: ['J_PT', [-146, -372], [-138, -322], [-134, -302, 'PT']] },
  { k: 'rd', name: 'BAYOU RD', pts: ['J_SW', [-690, -96], [-760, -72, 'J_BY2'], [-830, -40, 'J_BY'], [-882, 20], [-932, 90], [-980, 160], [-1008, 214, 'FC']] },
  { k: 'dt', pts: ['J_BY', [-836, 0], [-832, 36, 'AB']] },
  { k: 'dt', pts: ['J_F1', [-640, -556], [-740, -562], [-830, -572, 'F1']] },
  { k: 'dt', pts: ['J_GR', [-560, -872, 'J_SPW'], [-680, -900], [-800, -918, 'F2']] },
  { k: 'st', pts: ['J_9', [56, -398], [60, -380, 'BCH']] },
  // Northport, the harbour town on the north coast
  { k: 'rd', pts: ['J_NP', [272, -1052], [262, -1080], [260, -1100, 'NP0']] },
  { k: 'st', name: 'FRONT ST', pts: [[170, -1100, 'NP_W'], 'NP0', [350, -1100, 'NP_E']] },
  { k: 'st', name: 'HARBOR ST', pts: [[170, -1146, 'NP_SW'], [260, -1146, 'NP_H'], [350, -1146, 'NP_SE']] },
  { k: 'st', pts: ['NP_W', 'NP_SW'] },
  { k: 'st', pts: ['NP0', 'NP_H'] },
  { k: 'st', pts: ['NP_E', 'NP_SE'] },
  // Palmetto Beach, the resort town at the head of the bay
  { k: 'rd', name: 'SHORE DR', pts: ['J_E', [680, -380], [760, -404], [840, -416, 'PB_W'], [920, -416, 'PB0'], [1000, -416, 'PB_E']] },
  { k: 'st', pts: ['PB_W', [840, -470, 'PB_NW']] },
  { k: 'st', pts: ['PB0', [920, -470, 'PB_N']] },
  { k: 'st', pts: ['PB_E', [1000, -470, 'PB_NE']] },
  { k: 'st', pts: ['PB_NW', 'PB_N', 'PB_NE'] },
  // Cypress Landing, a swamp town off the highway
  { k: 'st', name: 'MAIN ST', pts: ['J_CL', [-700, -210], [-760, -212, 'CL0'], [-830, -212, 'CL_W']] },
  { k: 'st', pts: [[-760, -168, 'CL_S'], 'CL0', [-760, -258, 'CL_N']] },
  { k: 'st', pts: ['CL_S', [-761, -120], 'J_BY2'] },
  // out-of-town spots: the speedway, the drive-in, the salvage yard
  { k: 'dt', pts: ['J_SPW', [-566, -930], [-580, -990, 'SPW']] },
  { k: 'dt', pts: ['J_DI', [318, -722], [300, -750, 'DI']] },
  { k: 'dt', pts: ['J_JY', [-262, -796], [-244, -814, 'JY']] },
];
// places with their own ground: no ponds or wild trees inside these circles
const SPOTS = [{ x: 260, z: -1120, r: 140 }, { x: 900, z: -430, r: 130 }, { x: -770, z: -220, r: 110 }, { x: -600, z: -1050, r: 92 }, { x: 290, z: -798, r: 72 }, { x: -235, z: -850, r: 50 }];
const inSpot = (x, z, k = 1) => SPOTS.some((q) => Math.abs(x - q.x) < q.r * k && Math.abs(z - q.z) < q.r * k && Math.hypot(x - q.x, z - q.z) < q.r * k);
const HALF = { hw: 8, rd: 4.5, st: 4, dt: 3.2 };
// resolve the junction names to points once, so the ponds can keep clear of the roads
const JN = {};
for (const R of ROADS) for (const p of R.pts) if (Array.isArray(p) && p[2]) JN[p[2]] ??= [p[0], p[1]];
for (const R of ROADS) {
  R.ctrl = R.pts.map((p) => (typeof p === 'string' ? [...JN[p], p] : p));
  R.line = spline(R.ctrl, 3, R.before).pts;
}

// --- swamp ponds and a few farm and forest ponds ---------------------------------------------------
const PONDS = [];
{
  const rr = mulberry(4401);
  const fixed = [[-822, 105, 42], [-905, -690, 18], [-640, -985, 14], [860, -905, 22], [-760, 180, 26], [-960, -60, 24]];
  for (const [x, z, r] of fixed) PONDS.push({ x, z, r, ph: rr() * 6 });
  const nearRoad = (x, z, m) => ROADS.some((R) => R.line.some((p, i) => i % 3 === 0 && Math.abs(p[0] - x) < m + 10 && Math.abs(p[1] - z) < m + 10 && Math.hypot(p[0] - x, p[1] - z) < m));
  for (let i = 0; i < 900 && PONDS.length < 70; i++) {
    const x = -1090 + rr() * 420, z = -300 + rr() * 540, r = 8 + rr() * 18;
    if (coastF(x, z) < r + 26 || nearRoad(x, z, r + 16)) continue;
    if (x > -700 && z > 150) continue;
    if (inSpot(x, z, 1.1)) continue;
    PONDS.push({ x, z, r, ph: rr() * 6 });
  }
}
const PB = new Map();
const pk = (i, j) => i * 4099 + j;
for (const [n, q] of PONDS.entries()) {
  const m = q.r * 1.4 + 10;
  for (let i = Math.floor((q.x - m) / 64); i <= Math.floor((q.x + m) / 64); i++)
    for (let j = Math.floor((q.z - m) / 64); j <= Math.floor((q.z + m) / 64); j++) { const k = pk(i, j); if (!PB.has(k)) PB.set(k, []); PB.get(k).push(n); }
}
function pondD(x, z) {
  const list = PB.get(pk(Math.floor(x / 64), Math.floor(z / 64)));
  if (!list) return 1e3;
  let d = 1e3;
  for (const n of list) {
    const q = PONDS[n], dx = x - q.x, dz = z - q.z, a = Math.atan2(dz, dx);
    d = Math.min(d, Math.hypot(dx, dz) - q.r * (1 + 0.2 * Math.sin(2 * a + q.ph) + 0.1 * Math.sin(3 * a + 2 * q.ph)));
  }
  return d;
}
/** how far inside dry land a point is: under 2.5 is water */
export function landF(x, z) { return Math.min(coastF(x, z), lakeD(x, z), riverD(x, z), pondD(x, z)); }

// sampled once on a 4 m grid; everything that asks "is this land" reads the grid
const GS = 4, GX0 = -1200, GZ0 = -1240, NXG = 580, NZG = 400;
let GRID = null;
function ensureGrid() {
  if (GRID) return GRID;
  GRID = new Float32Array((NXG + 1) * (NZG + 1));
  for (let j = 0; j <= NZG; j++) for (let i = 0; i <= NXG; i++) GRID[j * (NXG + 1) + i] = landF(GX0 + i * GS, GZ0 + j * GS);
  return GRID;
}
const gv = (i, j) => GRID[j * (NXG + 1) + i];
/** the land value at any point, from the grid */
export function mainF(x, z) {
  ensureGrid();
  const u = (x - GX0) / GS, v = (z - GZ0) / GS;
  if (u < 0 || v < 0 || u >= NXG || v >= NZG) return -50;
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  return (gv(i, j) * (1 - a) + gv(i + 1, j) * a) * (1 - b) + (gv(i, j + 1) * (1 - a) + gv(i + 1, j + 1) * a) * b;
}
export const mainLand = (x, z) => x < 1110 && z < 350 && (z < -240 || x < -540) && mainF(x, z) > 2.5;

function hash(i, j) { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b);
  return (hash(i, j) * (1 - sa) + hash(i + 1, j) * sa) * (1 - sb) + (hash(i, j + 1) * (1 - sa) + hash(i + 1, j + 1) * sa) * sb;
}
// --- what grows where -----------------------------------------------------------------------------
const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// region edges wander: each test looks at a point nudged by slow noise
const wx = (x, z) => x + (vnoise(x / 180 + 3, z / 180) - 0.5) * 380 + (vnoise(x / 55, z / 55 + 11) - 0.5) * 90;
const wz = (x, z) => z + (vnoise(x / 180, z / 180 + 7) - 0.5) * 380 + (vnoise(x / 55 + 5, z / 55) - 0.5) * 90;
export const swampW = (x, z) => { const X = wx(x, z), Z = wz(x, z); return sat((-640 - X) / 70) * sat((Z + 380) / 70); };
const farmW = (x, z) => { const X = wx(x, z), Z = wz(x, z); return sat((-660 - X) / 60) * sat((-430 - Z) / 60); };
const groveW = (x, z) => { const X = (x + wx(x, z)) / 2, Z = (z + wz(x, z)) / 2; return sat((X + 700) / 40) * sat((-300 - X) / 40) * sat((-470 - Z) / 40) * sat((Z + 1060) / 40); };
export const pineW = (x, z) => { const X = wx(x, z), Z = wz(x, z); return sat((X - 300) / 80) * sat((-410 - Z) / 80); };
const TOWNS = [[40, -640, 230], [260, -1120, 160], [910, -430, 150], [-760, -215, 120]];
const townW = (x, z) => { let w = 0; for (const [tx, tz, tr] of TOWNS) w = Math.max(w, sat(1 - Math.hypot(x - tx, z - tz) / tr)); return w; };
const lin = (h) => new THREE.Color(h).toArray();
const GC = {
  meadow: lin(0x7db552), meadow2: lin(0x88bf5a), meadow3: lin(0x74ab4c), swamp: lin(0x6f9a4c), mud: lin(0x808048), farm: lin(0x93b257),
  grove: lin(0x6f9f48), pine: lin(0x879a4c), needles: lin(0x9c8a56), scrub: lin(0xb3b276), town: lin(0x86bf5a),
  sand: lin(0xead59b), wet: lin(0xd4b97c), mudbank: lin(0x857849), mudwet: lin(0x6c6340), lakesand: lin(0xd2c48e),
  shallow: lin(0x5cccc0), lake: lin(0x58c6bd), murk: lin(0x5f7f50),
};
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function groundCol(x, z) {
  const n1 = vnoise(x / 46, z / 46), n2 = vnoise(x / 11 + 50, z / 11);
  let c = n1 > 0.62 ? mix3(GC.meadow, GC.meadow2, (n1 - 0.62) * 1.5) : n1 < 0.3 ? mix3(GC.meadow, GC.meadow3, (0.3 - n1) * 1.8) : GC.meadow;
  const cf = coastF(x, z);
  const sc = sat((120 - cf) / 70) * (1 - swampW(x, z));
  if (sc > 0) c = mix3(c, GC.scrub, sc * (0.55 + 0.45 * n2));
  const fw = farmW(x, z); if (fw > 0) c = mix3(c, GC.farm, fw);
  const gw = groveW(x, z); if (gw > 0) c = mix3(c, GC.grove, gw);
  const pw = pineW(x, z); if (pw > 0) c = mix3(c, n2 > 0.55 ? GC.needles : GC.pine, pw);
  const sw = swampW(x, z); if (sw > 0) c = mix3(c, n2 > 0.72 ? GC.mud : GC.swamp, sw);
  const tw = townW(x, z); if (tw > 0) c = mix3(c, GC.town, tw * 0.8);
  const k = 0.96 + n2 * 0.06;
  return [c[0] * k, c[1] * k, c[2] * k];
}

// --- building it ------------------------------------------------------------------------------------
let X, G, r;
const rnd = (a, b) => a + (b - a) * r();
const pick = (a) => a[Math.floor(r() * a.length)];

export function buildMainland(ctx) {
  X = ctx; G = ctx.G; r = mulberry(7781);
  ensureGrid();
  terrain();
  for (const R of ROADS) road(R);
  junctionPads();
  northport();
  palmettoBeach();
  cypressLanding();
  speedway();
  driveIn();
  salvageYard();
  wrenfield();
  pelicanPoint();
  bayshore();
  swamp();
  farms();
  groves();
  forest();
  airfield();
  roadSigns();
  plants();
  X.W.places['WRENFIELD'] = { x: 40, z: -655 };
  X.W.places['LAKE WREN'] = { x: 40, z: -900 };
  X.W.places['SAWGRASS BAYOU'] = { x: -880, z: 60 };
  X.W.places['HOLLIS FARMS'] = { x: -860, z: -760 };
  X.W.places['ORANGE GROVES'] = { x: -420, z: -620 };
  X.W.places['PINE HOLLOW FOREST'] = { x: 760, z: -820 };
  X.W.places['AIRFIELD'] = { x: 870, z: -560 };
  X.W.places['PELICAN POINT'] = { x: -130, z: -300 };
  X.W.places['NORTHPORT'] = { x: 260, z: -1124 };
  X.W.places['PALMETTO BEACH'] = { x: 920, z: -444 };
  X.W.places['CYPRESS LANDING'] = { x: -760, z: -232 };
  X.W.places['GATOR WORLD'] = { x: -762, z: -290 };
  X.W.places['SPEEDWAY'] = { x: -600, z: -1050 };
  X.W.places['DRIVE-IN'] = { x: 290, z: -800 };
  X.W.places['SALVAGE YARD'] = { x: -235, z: -850 };
}

// --- the ground: big flat squares inland, small ones near water, cut exactly along the shore ----------
function pushTri(a, b, c, ca, cb, cc) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (ny < 0) { [b, c] = [c, b]; [cb, cc] = [cc, cb]; nx = -nx; ny = -ny; nz = -nz; }
  const l = Math.hypot(nx, ny, nz) || 1;
  for (const [v, k] of [[a, ca], [b, cb], [c, cc]]) { G.p.push(v[0], v[1], v[2]); G.n.push(nx / l, ny / l, nz / l); G.c.push(k[0], k[1], k[2]); G.f.push(0); }
}
/** the part of a polygon (points [x, z, f]) where f is above (or below) t */
function clip(poly, t, above) {
  const out = [], inside = (p) => (above ? p[2] >= t : p[2] < t);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) { const k = (t - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, t]); }
  }
  return out;
}
const landY = (f) => (f >= 5 ? 0 : -0.3 + (f - 2.5) * 0.12);
function emit(poly, yOf, colOf) {
  if (poly.length < 3) return;
  const v = poly.map((p) => [p[0], yOf(p), p[1]]), c = poly.map(colOf);
  for (let i = 1; i < poly.length - 1; i++) pushTri(v[0], v[i], v[i + 1], c[0], c[i], c[i + 1]);
}
function terrain() {
  const CS = 6; // a coarse square is 6 by 6 grid cells
  const cache = new Map();
  const colAt = (x, z) => { const k = Math.round(x * 4) * 100003 + Math.round(z * 4); let c = cache.get(k); if (!c) { c = groundCol(x, z); cache.set(k, c); } return c; };
  for (let cj = 0; cj < NZG / CS; cj++) for (let ci = 0; ci < Math.ceil(NXG / CS); ci++) {
    let mn = 1e9, mx = -1e9;
    for (let j = cj * CS; j <= Math.min(NZG, (cj + 1) * CS); j++) for (let i = ci * CS; i <= Math.min(NXG, (ci + 1) * CS); i++) { const f = gv(i, j); mn = Math.min(mn, f); mx = Math.max(mx, f); }
    if (mx < -6) continue;
    const x0 = GX0 + ci * CS * GS, z0 = GZ0 + cj * CS * GS, x1 = Math.min(GX0 + NXG * GS, x0 + CS * GS), z1 = z0 + CS * GS;
    if (mainCover(x0, z0, x1, z1)) continue;
    if (mn >= 9) {
      const q = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, 0, z]);
      const k = q.map(([x, , z]) => colAt(x, z));
      pushTri(q[0], q[1], q[2], k[0], k[1], k[2]); pushTri(q[0], q[2], q[3], k[0], k[2], k[3]);
      continue;
    }
    for (let j = cj * CS; j < Math.min(NZG, (cj + 1) * CS); j++) for (let i = ci * CS; i < Math.min(NXG, (ci + 1) * CS); i++) {
      const xa = GX0 + i * GS, za = GZ0 + j * GS, xb = xa + GS, zb = za + GS;
      const c = [[xa, za, gv(i, j)], [xb, za, gv(i + 1, j)], [xb, zb, gv(i + 1, j + 1)], [xa, zb, gv(i, j + 1)]];
      if (Math.max(c[0][2], c[1][2], c[2][2], c[3][2]) < -6) continue;
      const mxm = (xa + xb) / 2, mzm = (za + zb) / 2, sw = swampW(mxm, mzm) > 0.5;
      const inland = coastF(mxm, mzm) > 10;
      const lakeish = inland && lakeD(mxm, mzm) < 30;
      for (const tri of [[c[0], c[1], c[2]], [c[0], c[2], c[3]]]) {
        const land = clip(tri, 2.5, true), water = clip(tri, 2.5, false);
        const sand = clip(land, 8, false), grass = clip(land, 8, true);
        emit(grass, (p) => landY(p[2]), (p) => colAt(p[0], p[1]));
        const dry = !inland ? GC.sand : sw ? GC.mudbank : GC.lakesand, wet = !inland ? GC.wet : sw ? GC.mudwet : GC.wet;
        emit(sand, (p) => landY(p[2]), (p) => mix3(wet, dry, sat((p[2] - 2.5) / 3.5)));
        const sh = sw ? water : clip(water, inland ? -12 : -5, true);
        const wc = sw ? GC.murk : lakeish ? GC.lake : GC.shallow;
        emit(sh, () => -0.42, () => wc);
      }
    }
  }
}
// the island, the city and the sandbar draw their own ground
const mainCover = (x0, z0, x1, z1) => x1 > -350 && x0 < 350 && z0 > -100 && z1 < 100;

// --- roads ------------------------------------------------------------------------------------------
const ROADC = 0x5f5b6b, LINE = 0xf2f0e6, YEL = 0xe9c54a, DIRT = 0xb59a68, TRACK = 0x9d845a, GRAVEL = 0xb1a78d;
const MEDIAN = [];
function road(R) {
  const { k } = R, h = HALF[k];
  // nodes: every 12 m or so along the curve, the control points exactly
  const sp = spline(R.ctrl, 12, R.before), ids = [], pts = [];
  let ci = 0;
  sp.pts.forEach((p, i) => {
    const isCtrl = sp.marks.includes(i);
    const c = isCtrl ? R.ctrl[sp.marks.indexOf(i)] : null;
    const id = c && c[2] ? c[2] : `M${ROADS.indexOf(R)}_${i}`;
    ids.push(id); pts.push(isCtrl && c ? [c[0], c[1]] : p);
    if (isCtrl) ci++;
  });
  X.chain(ids, pts, k);
  for (const id of ids) X.W.nodes[id].main = true;
  // the drawing follows a finer copy of the same curve
  const L = R.line;
  const C = X.C, junc = R.ctrl.filter((c) => c[2] && c[2] !== 'HW').map((c) => [c[0], c[1]]);
  const nearJ = (x, z, m) => junc.some(([jx, jz]) => Math.abs(jx - x) < m && Math.abs(jz - z) < m && Math.hypot(jx - x, jz - z) < m);
  if (k === 'dt') {
    X.ribbon(L, -h, h, 0.028, DIRT);
    for (const o of [-1.5, 1.5]) X.ribbon(L, o - 0.35, o + 0.35, 0.031, TRACK);
  } else {
    if (k === 'rd') X.ribbon(L, -h - 1, h + 1, 0.025, GRAVEL);
    X.ribbon(L, -h, h, 0.03, ROADC);
    if (k === 'hw') {
      const runs = splitRuns(L, (p) => !nearJ(p[0], p[1], 16));
      for (const run of runs) {
        for (const o of [-4.5, 4.5]) X.lineAlong(run, o, LINE, true);
        X.ribbon(run, -1.1, 1.1, 0.2, 0xd8d3c6);
        X.ribbon(run, -0.9, 0.9, 0.205, C.grass);
        for (const o of [-1.1, 1.1]) X.wallAlong(run, o, 0.03, 0.2, 0xd8d3c6);
      }
      for (const run of splitRuns(L, (p) => !nearJ(p[0], p[1], 9.5))) for (const o of [-7.5, 7.5]) X.lineAlong(run, o, LINE, false);
    } else {
      for (const run of splitRuns(L, (p) => !nearJ(p[0], p[1], h + 4))) {
        X.lineAlong(run, 0, YEL, true);
        if (k === 'rd') for (const o of [-h + 0.4, h - 0.4]) X.lineAlong(run, o, LINE, false);
      }
    }
  }
  for (const p of L) X.occupy(p[0] - h - 3, p[1] - h - 3, p[0] + h + 3, p[1] + h + 3);
  bridges(L, h, R);
}
function splitRuns(pts, keep) {
  const runs = [];
  let cur = [];
  for (const p of pts) { if (keep(p)) cur.push(p); else { if (cur.length > 1) runs.push(cur); cur = []; } }
  if (cur.length > 1) runs.push(cur);
  return runs;
}
/** where a road crosses water: a deck with rails on piers, walkable */
function bridges(L, h, R) {
  const wet = L.map((p) => mainF(p[0], p[1]) < 5.5 && !(p[0] > 430 && p[0] < 830 && p[1] > -191 && p[1] < 190));
  for (let i = 0; i < L.length; i++) {
    if (!wet[i]) continue;
    let j = i;
    while (j < L.length - 1 && wet[j + 1]) j++;
    const run = L.slice(Math.max(0, i - 2), Math.min(L.length, j + 3));
    deck(run, h);
    i = j;
  }
}
function deck(run, h) {
  const C = X.C;
  for (const o of [-(h + 0.2), h + 0.2]) X.wallAlong(run, o, -0.8, 0.02, 0xa29fa8);
  let acc = 0;
  for (let i = 0; i < run.length - 1; i++) {
    const [ax, az] = run[i], [bx, bz] = run[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, yaw = Math.atan2(bx - ax, bz - az);
    const dx = (bx - ax) / l, dz = (bz - az) / l, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    for (const o of [-(h + 0.6), h + 0.6]) {
      const cx = mx - dz * o, cz = mz + dx * o;
      G.box(cx, 0.45, cz, 0.35, 0.9, l + 0.12, 0xd8d3c6, yaw);
      X.obb(cx, cz, 0.3, l / 2 + 0.06, yaw);
    }
    acc += l;
    if (acc >= 14 && mainF(mx, mz) < 2.5) { acc = 0; G.box(mx, -1.5, mz, h * 2 + 1, 2.2, 1.6, 0x8d8a94, yaw); }
    const ex = Math.abs(dz) * (h + 0.6) + Math.abs(dx) * (l / 2 + 0.2), ez = Math.abs(dx) * (h + 0.6) + Math.abs(dz) * (l / 2 + 0.2);
    X.W.walk.push([mx - ex, mz - ez, mx + ex, mz + ez]);
  }
  void C;
}
function junctionPads() {
  for (const id in X.W.nodes) {
    const n = X.W.nodes[id];
    if (!n.main || n.nbrs.length < 3) continue;
    let h = 0;
    for (const o of n.nbrs) h = Math.max(h, X.half(X.W.kind[id + '>' + o]));
    G.disc(n.x, n.z, h + 3, 0.033, ROADC, 18);
  }
}

// --- little helpers for placing things ----------------------------------------------------------------
const C2 = { wood: 0x9b6b43, wood2: 0x7c5233, white: 0xf1efe8, dark: 0x3a3744, metal: 0x9aa3ad, red: 0xb5432f, roofm: 0x8f969f };
function tree(x, z, kind) {
  if (!X.free(x, z) || mainF(x, z) < 5) return false;
  let t, w, hgt;
  if (kind === 'pine') { t = PIX.pine(Math.floor(r() * 10)); w = 5.2; hgt = 12.4; }
  else if (kind === 'cypress') { t = PIX.cypress(Math.floor(r() * 8)); w = 4.8; hgt = 10.8; }
  else if (kind === 'orange') { t = PIX.orange(Math.floor(r() * 6)); w = 4.4; hgt = 4.6; }
  else if (kind === 'snag') { t = PIX.snag(Math.floor(r() * 5)); w = 4.4; hgt = 7.4; }
  else if (kind === 'palm') { X.palmAt(x, z); return true; }
  else if (kind === 'oak') { t = PIX.tree(Math.floor(r() * 10), r() < 0.08); w = 6.4; hgt = 6.4; }
  else if (kind === 'palmetto') { X.addSprite(PIX.palmetto(Math.floor(r() * 8)), x, z); X.occupy(x - 0.8, z - 0.8, x + 0.8, z + 0.8); return true; }
  else if (kind === 'reeds') { X.addSprite(PIX.reeds(Math.floor(r() * 8)), x, z); return true; }
  else if (kind === 'bush') { X.addSprite(PIX.bush(Math.floor(r() * 10)), x, z); X.occupy(x - 0.6, z - 0.6, x + 0.6, z + 0.6); return true; }
  X.addSprite(t, x, z);
  const c = X.circle(x, z, kind === 'orange' ? 0.35 : 0.4);
  c.spr = [w, hgt];
  X.occupy(x - 1.5, z - 1.5, x + 1.5, z + 1.5);
  return true;
}
function fence(pts, colr = C2.white) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
    const n = Math.max(1, Math.round(l / 3));
    for (let k = 0; k <= n; k++) G.box(ax + ((bx - ax) * k) / n, 0.55, az + ((bz - az) * k) / n, 0.16, 1.1, 0.16, colr);
    for (const y of [0.45, 0.9]) G.box((ax + bx) / 2, y, (az + bz) / 2, 0.08, 0.1, l, colr, yaw);
  }
}
function picnic(x, z, yaw = 0) {
  G.with(5, () => G.box(x, 0.75, z, 1.9, 0.08, 0.8, C2.wood, yaw));
  for (const s of [-1, 1]) {
    const ox = Math.cos(yaw) * 0, oz = 0;
    G.box(x + Math.sin(yaw + Math.PI / 2) * s * 0.75 + ox, 0.45, z + Math.cos(yaw + Math.PI / 2) * s * 0.75 + oz, 1.9, 0.06, 0.3, C2.wood2, yaw);
    G.box(x + Math.sin(yaw) * s * 0.75, 0.37, z + Math.cos(yaw) * s * 0.75, 0.1, 0.74, 0.7, C2.wood2, yaw);
  }
  X.circle(x, z, 0.8);
}
/** a gabled roof box at any angle: walls, roof, door on the +z side of the local frame */
function shed(x, z, w, d, h, wall, roof, yaw = 0, door = C2.dark) {
  const L = new Geo();
  L.with(1, () => L.box(0, h / 2, 0, w, h, d, wall));
  const rh = Math.min(w, d) * 0.32;
  L.with(roof === C2.roofm ? 2 : 3, () => L.prism(0, h, 0, w + 0.6, d + 0.6, rh, roof, w >= d, wall));
  L.box(0, Math.min(h, 2.4) / 2, d / 2 + 0.04, Math.min(2.4, w * 0.4), Math.min(h, 2.4), 0.08, door);
  G.append(L, x, z, yaw);
  const c = X.obb(x, z, w / 2, d / 2, yaw);
  c.tall = true; c.h = h + rh * 0.6; c.col = wall;
  X.occupy(x - Math.max(w, d) / 2 - 1.5, z - Math.max(w, d) / 2 - 1.5, x + Math.max(w, d) / 2 + 1.5, z + Math.max(w, d) / 2 + 1.5);
  X.W.footprints.push([x, z, w, d, yaw]);
}
function parkRow(x0, x1, z, yaw, p = 0.5) {
  for (let x = x0; x <= x1; x += 3.2) X.W.parking.push({ x, z, yaw, p });
}
function billboard(x, z, text, yaw = 0) {
  for (const s of [-1, 1]) G.box(x + Math.cos(yaw) * s * 2.6, 2.6, z - Math.sin(yaw) * s * 2.6, 0.3, 5.2, 0.3, C2.dark, yaw);
  G.box(x, 5.6, z, 7.4, 2.6, 0.25, C2.white, yaw);
  X.sign(text, x, 5.6, z + 0.2, [0.85, 0.35, 0.2], [1, 0.96, 0.85]);
  X.rect(x - 2.8, z - 0.3, x + 2.8, z + 0.3);
}

// --- Wrenfield: a crossroads town on the lake --------------------------------------------------------
function wrenfield() {
  const { bld, ring, lamp, sign, awning, WALLS, ROOFS, DOORS } = X;
  // the two blocks between Main Street and Lake Avenue
  for (const [x0, x1] of [[-46, 36], [44, 136]]) X.ring(x0, -676, x1, -624);
  const shopsW = [['DINER', 0xf3d6c8, 0xd2473f], ['HARDWARE', 0xa9cbe0, 0x3f6fa3], ['FEED & SEED', 0xf4e08f, 0x5f8c82]];
  const shopsE = [['POST OFFICE', 0xf6f1e4, 0x3f6fa3], ['PHARMACY', 0xc8e2c3, 0x2f7a62], ['ANTIQUES', 0xd9c8e8, 0x7d3f8c]];
  shopsW.forEach(([name, wall, aw], i) => bld(-32 + i * 26, -634, 20, 12, i === 0 ? 3.6 : 6.2, wall, 0x8d8a94, { flat: true, face: 1, awning: aw, sign: name, door: pick(DOORS) }));
  shopsE.forEach(([name, wall, aw], i) => bld(58 + i * 30, -634, 22, 12, i === 1 ? 6.2 : 4, wall, 0x8d8a94, { flat: true, face: 1, awning: aw, sign: name, door: pick(DOORS) }));
  // houses on the lake side of the blocks
  for (const x of [-30, -4, 22]) bld(x, -664, 9, 8, 3.1, pick(WALLS), pick(ROOFS), { face: -1, door: pick(DOORS) });
  for (const x of [62, 90, 120]) bld(x, -664, 9, 8, 3.1, pick(WALLS), pick(ROOFS), { face: -1, door: pick(DOORS) });
  for (const x of [-38, 26]) { X.addSprite(PIX.tree(Math.floor(r() * 10)), x + 9, -652); X.circle(x + 9, -652, 0.4).spr = [6.4, 6.4]; }
  // south side of Main Street: the motel, the gas station, the church
  motel(-6, -592);
  gasStation(76, -596, -1);
  church(122, -592);
  X.ring(-48, -616, 32, -566);
  waterTower(-30, -545);
  // the lakefront park and a dock with boats
  X.lot(-46, -740, -4, -722, 0, -731);
  sign('LAKE WREN', 40, 2.4, -690, [0.2, 0.45, 0.3], [1, 1, 1], 0);
  gazebo(86, -715);
  for (const x of [0, 30, 60, 100]) P.bench(x, -694, Math.PI);
  for (let x = -40; x <= 136; x += 30) { lamp(x, -626.5, [[0, 1]]); lamp(x, -673.5, [[0, -1]]); }
  for (let z = -660; z >= -760; z -= 4) if (mainF(40, z) < 4) { lakeDock(40, z + 3); break; }
  X.W.loops.push({ pts: [[0, -696], [130, -696], [130, -706], [0, -706]], closed: true });
  // houses along the roads into town
  for (const [x, z, fx, fz] of [[-110, -600, 0, -1], [-140, -616, 0.3, -1], [180, -604, 0, -1], [210, -612, -0.2, -1], [196, -652, 0.2, 1], [24, -520, 1, 0], [24, -496, 1, 0], [62, -510, -1, 0], [62, -488, -1, 0]]) X.houseAt(x, z, fx / Math.hypot(fx, fz), fz / Math.hypot(fx, fz), 6);
}
function motel(x, z) {
  // a long single-storey row of rooms facing the lot, an office at the end, a pool
  const { bld } = X;
  bld(x - 8, z - 8, 46, 9, 3.2, 0xf4e08f, 0x8d8a94, { flat: true, face: 1, door: 0x3f6fa3 });
  for (let i = 0; i < 9; i++) { const dx = x - 28 + i * 5; G.box(dx, 1.05, z - 3.45, 1.1, 2.1, 0.08, i % 2 ? 0xd2473f : 0x3f6fa3); }
  G.box(x - 8, 3.0, z - 2.6, 46, 0.14, 1.9, 0xe7dcc0);
  bld(x + 22, z - 8, 9, 9, 3.6, 0xf6f1e4, 0xd2473f, { face: 1, sign: 'MOTEL', bg: [0.85, 0.25, 0.3], fg: [1, 0.95, 0.8], door: 0x3f6fa3 });
  X.lot(x - 30, z - 2, x + 18, z + 18, Math.PI, z + 4);
  G.flat(x + 24, z + 10, 7, 5, 0.04, 0xe8e8ec);
  G.flat(x + 24, z + 10, 6, 4, 0.05, 0x5ccfe0);
  X.rect(x + 20.5, z + 7.5, x + 27.5, z + 12.5);
}
/** face: which way (±z) the road is */
function gasStation(x, z, face) {
  // a canopy on posts over two islands of pumps, the store behind
  const { bld } = X;
  G.flat(x, z, 34, 22, 0.035, 0xb9b3a6);
  X.occupy(x - 17, z - 11, x + 17, z + 11);
  G.box(x - 2, 4.6, z, 20, 0.7, 10, C2.white);
  G.box(x - 2, 4.15, z, 20.1, 0.2, 10.1, 0xd2473f);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { G.box(x - 2 + sx * 8, 2.2, z + sz * 3.6, 0.4, 4.4, 0.4, C2.white); X.rect(x - 2 + sx * 8 - 0.25, z + sz * 3.6 - 0.25, x - 2 + sx * 8 + 0.25, z + sz * 3.6 + 0.25); }
  for (const sx of [-4, 2]) { G.box(x + sx, 0.15, z, 1.2, 0.3, 6, 0xcfc6b4); for (const sz of [-1.6, 1.6]) { G.box(x + sx, 0.95, z + sz, 0.7, 1.6, 0.5, 0xd2473f); G.box(x + sx, 1.3, z + sz + 0.26, 0.5, 0.4, 0.04, 0x2d3a52); } X.rect(x + sx - 0.6, z - 3, x + sx + 0.6, z + 3); }
  bld(x + 15, z - face * 7, 9, 8, 3.4, 0xf6f1e4, 0x8d8a94, { flat: true, face, sign: 'FUEL', bg: [0.85, 0.2, 0.2], fg: [1, 1, 1], door: 0x3f6fa3, awning: 0xd2473f });
  G.box(x - 15, 3.4, z + face * 9, 0.3, 6.8, 0.3, C2.dark);
  X.sign('GAS', x - 15, 6.6, z + face * 9, [0.85, 0.2, 0.2], [1, 1, 1]);
  X.W.parking.push({ x: x - 4, z: z + 1.6, yaw: Math.PI / 2, p: 0.5 }, { x: x + 2, z: z - 1.6, yaw: -Math.PI / 2, p: 0.4 });
}
function church(x, z) {
  X.bld(x, z, 12, 18, 5.4, 0xf6f1e4, 0x6b7a8f, { face: -1, door: 0x6b4a35 });
  G.box(x, 7.5, z - 7, 3.2, 15, 3.2, 0xf6f1e4);
  G.cyl(x, 15, z - 7, 2.3, 5, 0x6b7a8f, 4, 0);
  G.box(x, 21, z - 7, 0.15, 2, 0.15, 0xe9c54a); G.box(x, 21.4, z - 7, 1, 0.15, 0.15, 0xe9c54a);
  X.W.cols[X.W.cols.length - 1].h = 20;
}
function waterTower(x, z) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) G.box(x + sx * 2.4, 6, z + sz * 2.4, 0.4, 12, 0.4, 0x9aa3ad);
  for (const y of [4, 8]) { G.box(x, y, z + 2.4, 5, 0.15, 0.15, 0x9aa3ad); G.box(x, y, z - 2.4, 5, 0.15, 0.15, 0x9aa3ad); G.box(x + 2.4, y, z, 0.15, 0.15, 5, 0x9aa3ad); G.box(x - 2.4, y, z, 0.15, 0.15, 5, 0x9aa3ad); }
  G.cyl(x, 12, z, 4.2, 4.4, 0xd9e2ea, 12);
  G.cyl(x, 16.4, z, 4.2, 1.6, 0xb9c4ce, 12, 0.4);
  X.sign('WRENFIELD', x, 14.2, z + 4.3, [0.3, 0.45, 0.65], [1, 1, 1]);
  const c = X.rect(x - 2.7, z - 2.7, x + 2.7, z + 2.7); c.tall = true; c.h = 18; c.col = 0xd9e2ea;
  X.occupy(x - 5, z - 5, x + 5, z + 5);
}
function gazebo(x, z) {
  G.cyl(x, 0, z, 3.6, 0.4, 0xe7dcc0, 8);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; G.box(x + Math.cos(a) * 3.2, 1.6, z + Math.sin(a) * 3.2, 0.2, 2.4, 0.2, C2.white); }
  G.cyl(x, 2.8, z, 4.1, 1.8, 0x5f8c82, 8, 0.2);
  X.circle(x, z, 3.4).tall = false;
  X.occupy(x - 5, z - 5, x + 5, z + 5);
}
function lakeDock(x, z0) {
  const len = 22, z1 = z0 - len;
  G.with(6, () => G.box(x, 0.3, (z0 + z1) / 2, 2.6, 0.18, len, C2.wood));
  for (let z = z0; z >= z1; z -= 3) for (const s of [-1, 1]) G.cyl(x + s * 1.3, -0.8, z, 0.15, 1.6, C2.wood2, 5);
  X.W.walk.push([x - 1.4, z1, x + 1.4, z0]);
  X.W.loops.push({ pts: [[x, z0 + 2], [x, z1 + 1.5]], closed: false });
  X.boat(x + 3.2, z1 + 6, 0);
  X.boat(x - 3.2, z1 + 10, 0, 0xd9e6f0);
}

// --- Pelican Point: a lighthouse, a crab shack and a fishing pier -----------------------------------
function pelicanPoint() {
  const lx = -122, lz = -276;
  for (let i = 0; i < 6; i++) G.cyl(lx, i * 3, lz, 2.6 - i * 0.18, 3, i % 2 ? 0xd2473f : 0xf6f1e4, 12, 2.6 - (i + 1) * 0.18);
  G.cyl(lx, 18, lz, 2.4, 0.3, 0x3a3744, 12);
  G.cyl(lx, 18.3, lz, 1.3, 2, 0x2d3a52, 10);
  G.cyl(lx, 20.3, lz, 1.7, 1.3, 0x3a3744, 10, 0.2);
  X.W.places.lighthouse = { x: lx, z: lz };
  const c = X.circle(lx, lz, 2.6); c.tall = true; c.h = 21; c.col = 0xf6f1e4;
  X.occupy(lx - 4, lz - 4, lx + 4, lz + 4);
  X.houseAt(-152, -296, 0, -1, 5);
  X.lot(-128, -332, -102, -316, 0, -324);
  X.bld(-168, -340, 12, 8, 3.2, 0xb8d8d0, 0xa65a3e, { face: 1, sign: 'CRAB SHACK', bg: [0.85, 0.3, 0.2], fg: [1, 0.95, 0.8], awning: 0xd2473f, door: 0xf1efe8 });
  for (const [x, z] of [[-176, -328], [-170, -326], [-164, -328]]) picnic(x, z);
  // the fishing pier, out from the shore east of the point
  const px = -96, z0 = NS(px) + 4, z1 = z0 + 60;
  G.with(6, () => G.box(px, 0.4, (z0 + z1) / 2, 3, 0.2, z1 - z0, C2.wood));
  for (let z = z0; z <= z1; z += 3) for (const s of [-1, 1]) { G.cyl(px + s * 1.5, -1, z, 0.16, 2.2, C2.wood2, 5); G.box(px + s * 1.45, 0.95, z, 0.1, 1, 0.1, C2.wood2); }
  for (const s of [-1, 1]) G.box(px + s * 1.45, 1.4, (z0 + z1) / 2, 0.1, 0.1, z1 - z0, C2.wood2);
  for (const s of [-1, 1]) X.rect(px + s * 1.45 - 0.1, z0, px + s * 1.45 + 0.1, z1);
  X.rect(px - 1.5, z1 - 0.1, px + 1.5, z1 + 0.1);
  X.W.walk.push([px - 1.6, z0 - 3, px + 1.6, z1]);
  X.W.loops.push({ pts: [[px, z0 - 6], [px, z1 - 1]], closed: false });
  X.W.loops.push({ pts: [[-150, -312], [-112, -312], [-112, -296], [-150, -306]], closed: true });
}

// --- along the bay highway: a motel and gas at Route 9, an RV park, a fruit stand, the beach ------------
function bayshore() {
  gasStation(0, -455, 1);
  X.bld(110, -462, 40, 10, 3.2, 0xa9cbe0, 0x8d8a94, { flat: true, face: 1, sign: 'BAYSHORE MOTEL', bg: [0.2, 0.5, 0.75], fg: [1, 1, 1], door: 0xd2473f });
  X.lot(90, -454, 130, -444, Math.PI, -449);
  // the beach at the end of the Route 9 spur: a lot, a lifeguard tower, palms
  X.lot(40, -374, 80, -360, 0, -367);
  const tz = NS(70) - 6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) G.box(70 + sx * 0.9, 1.4, tz + sz * 0.9, 0.18, 2.8, 0.18, C2.white);
  G.box(70, 3, tz, 2.4, 1.6, 2.4, 0xf1efe8); G.box(70, 3.95, tz, 2.8, 0.25, 2.8, 0xd2473f);
  X.circle(70, tz, 1.3);
  for (const x of [20, 34, 92, 108, 130]) tree(x, NS(x) - 14 - r() * 6, 'palm');
  X.W.loops.push({ pts: [[30, NS(30) - 7], [140, NS(140) - 7]], closed: false });
  // the RV park between the highway and the water
  X.sign('SUNSET RV PARK', 300, 2.4, -392, [0.85, 0.5, 0.2], [1, 1, 1], 0);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
    const x = 320 + i * 18, z = -366 + j * 20 - i * 2;
    if (mainF(x, z) < 12) continue;
    X.trailer(x, z, pick([0x3f6fa3, 0xd2473f, 0x5f8c82, 0xe8902a]));
    picnic(x + 4, z + 6);
  }
  X.W.loops.push({ pts: [[312, -360], [406, -372], [406, -352], [312, -340]], closed: true });
  // a fruit stand where Grove Road meets the highway
  shed(-548, -440, 8, 5, 2.6, 0xf4e08f, 0xd2473f, 0);
  X.sign('FRESH CITRUS', -548, 4.2, -437, [1, 0.6, 0.15], [1, 1, 1]);
  for (let i = 0; i < 5; i++) G.box(-551 + i * 1.5, 0.55, -436.5, 1.2, 0.5, 0.8, 0xf09040);
  X.W.parking.push({ x: -538, z: -446, yaw: 0, p: 0.6 });
  billboard(-470, -448, 'AIRBOAT TOURS', 0);
  billboard(240, -436, 'VISIT WRENFIELD', 0);
  billboard(-668, -250, 'PORT MERIDIAN', Math.PI / 2);
  // power poles along the highway
  let prev = null;
  const hw = ROADS[0].line;
  for (let i = 4; i < hw.length - 4; i += 11) {
    const [ax, az] = hw[i], [bx, bz] = hw[i + 1], l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l;
    const x = ax - nx * 12, z = az - nz * 12;
    if (!X.free(x, z) || mainF(x, z) < 6) { prev = null; continue; }
    const p = P.pole(x, z);
    if (prev) P.wire(prev, p);
    prev = p;
  }
}

// --- the swamp: cypress, murky ponds, an airboat dock, a fish camp at the end of the road ----------------
function swamp() {
  // the airboat dock on the big pond
  const px = -832, pz = 60;
  shed(-846, 40, 10, 7, 3, 0x8a6a4a, C2.roofm, 0);
  X.sign('AIRBOAT TOURS', -846, 4.8, 44, [0.25, 0.4, 0.25], [1, 0.95, 0.6]);
  G.with(6, () => G.box(px, 0.3, pz + 10, 3, 0.18, 22, C2.wood));
  for (let z = pz; z <= pz + 21; z += 3) for (const s of [-1, 1]) G.cyl(px + s * 1.4, -0.8, z, 0.15, 1.6, C2.wood2, 5);
  X.W.walk.push([px - 1.6, pz - 2, px + 1.6, pz + 21]);
  for (const [ax, az, yaw] of [[px + 4, pz + 10, 0.1], [px - 4, pz + 15, -0.15]]) airboat(ax, az, yaw);
  X.W.loops.push({ pts: [[px, pz - 4], [px, pz + 20]], closed: false });
  X.W.parking.push({ x: -836, z: 30, yaw: Math.PI / 2, p: 0.7 }, { x: -856, z: 28, yaw: Math.PI / 2, p: 0.5 });
  // a boardwalk out over the water from the dock, in straight runs
  boardwalk([[-850, 70], [-850, 118], [-806, 118], [-806, 156]]);
  // stilt houses along Bayou Road
  for (const [x, z, fx, fz] of [[-720, -102, 0.3, 1], [-800, -72, 0.3, 1], [-900, 6, 1, 0.5], [-985, 112, 1, 0.4]]) { const l = Math.hypot(fx, fz); X.houseAt(x, z, fx / l, fz / l, 6); }
  // the fish camp on the south shore
  const fx = -1008, fz = 232;
  shed(fx - 16, fz, 7, 6, 3, 0x7c9a8a, C2.roofm, 0);
  shed(fx + 14, fz + 4, 7, 6, 3, 0x9a8a6a, C2.roofm, 0.2);
  X.bld(fx, fz + 10, 10, 7, 3.2, 0xd8c8a0, 0x7a5a48, { face: 1, sign: 'BAIT & ICE', bg: [0.2, 0.4, 0.6], fg: [1, 1, 1], door: 0x3f6fa3 });
  const sz0 = SC(fx) - 4;
  G.with(6, () => G.box(fx, 0.3, sz0 + 18, 2.6, 0.18, 40, C2.wood));
  for (let z = sz0 - 2; z <= sz0 + 38; z += 3) for (const s of [-1, 1]) G.cyl(fx + s * 1.3, -0.9, z, 0.15, 1.8, C2.wood2, 5);
  X.W.walk.push([fx - 1.4, sz0 - 4, fx + 1.4, sz0 + 38]);
  X.boat(fx + 3.4, sz0 + 26, 0); X.boat(fx - 3.4, sz0 + 32, 0, 0xd9e6f0);
  X.W.loops.push({ pts: [[fx - 18, fz + 8], [fx + 16, fz + 12], [fx, fz + 22], [fx, sz0 + 30]], closed: false });
  X.W.parking.push({ x: fx - 6, z: fz - 6, yaw: 0, p: 0.6 }, { x: fx + 4, z: fz - 7, yaw: 0, p: 0.5 });
  X.W.places.fishcamp = { x: fx, z: fz };
}
function airboat(x, z, yaw) {
  const L = new Geo();
  L.box(0, -0.1, 0, 2.4, 0.5, 4.6, 0xe8e2d4);
  L.box(0, 0.2, 0, 2.2, 0.1, 4.4, 0x5f8c82);
  L.box(0, 0.9, 0.2, 0.9, 1.1, 0.9, 0x3a3744);
  L.box(0, 1.6, -1.6, 2.4, 2.4, 0.12, 0x8a8f98);
  L.box(0, 1.6, -1.75, 0.4, 0.4, 0.3, 0x3a3744);
  G.append(L, x, z, yaw);
}
function boardwalk(pts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
    G.with(Math.abs(bx - ax) > Math.abs(bz - az) ? 5 : 6, () => G.box((ax + bx) / 2, 0.35, (az + bz) / 2, 2.4, 0.16, l + 2.4, C2.wood, yaw));
    for (let k = 0; k <= l; k += 3) for (const s of [-1, 1]) {
      const x = ax + ((bx - ax) * k) / l + Math.cos(yaw) * s * 1.2, z = az + ((bz - az) * k) / l - Math.sin(yaw) * s * 1.2;
      G.cyl(x, -0.8, z, 0.13, 2.1, C2.wood2, 5);
    }
    X.W.walk.push([Math.min(ax, bx) - 1.3, Math.min(az, bz) - 1.3, Math.max(ax, bx) + 1.3, Math.max(az, bz) + 1.3]);
  }
  X.W.loops.push({ pts: pts.map((p) => [p[0], p[1]]), closed: false });
}

// --- farms: fields in rows, red barns, silos --------------------------------------------------------
const PATCHES = [];
const CROPS = [[0x8a6a45, 0x5f8f3a], [0x8a6a45, 0x76a442], [0xb99a5a, 0xd8c070], [0x7d5f3d, 0x6b4f33], [0x93b257, 0x7fa04a]];
function field(x0, z0, x1, z1, kind, alongX) {
  const [soil, crop] = CROPS[kind];
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) if (!X.free(x, z) || mainF(x, z) < 8) return false;
  G.flat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.012, soil);
  PATCHES.push([x0, z0, x1, z1, kind === 2 ? '#c9b46a' : kind === 3 ? '#8a6e4a' : '#86a44e']);
  if (alongX) for (let z = z0 + 1; z < z1 - 0.5; z += 1.6) G.flat((x0 + x1) / 2, z, x1 - x0 - 1, 0.6, 0.02, crop);
  else for (let x = x0 + 1; x < x1 - 0.5; x += 1.6) G.flat(x, (z0 + z1) / 2, 0.6, z1 - z0 - 1, 0.02, crop);
  X.occupy(x0, z0, x1, z1);
  return true;
}
function barn(x, z, yaw) {
  shed(x, z, 12, 16, 5.6, C2.red, C2.roofm, yaw, 0x6b2f25);
  const L = new Geo();
  for (const s of [-1, 1]) L.box(s * 1.3, 1.6, 8.06, 0.2, 3.2, 0.06, C2.white);
  L.box(0, 3.25, 8.06, 2.8, 0.2, 0.06, C2.white);
  G.append(L, x, z, yaw);
}
function silo(x, z, h = 11) {
  G.with(2, () => G.cyl(x, 0, z, 2.6, h, 0xc9ccd2, 12));
  G.cyl(x, h, z, 2.6, 1.6, 0x9aa3ad, 12, 0.3);
  const c = X.circle(x, z, 2.6); c.tall = true; c.h = h + 1.6; c.col = 0xc9ccd2;
  X.occupy(x - 3.5, z - 3.5, x + 3.5, z + 3.5);
}
function hay(x, z) { G.cyl(x, 0, z, 0.8, 1.2, 0xd8bb6a, 8); X.circle(x, z, 0.8); }
function tractor(x, z, yaw) {
  const L = new Geo();
  L.box(0, 0.9, 0.4, 1.2, 0.8, 2.2, 0x3f8f3a); L.box(0, 1.7, -0.5, 1.1, 1.2, 1, 0x2d3a52); L.box(0, 2.35, -0.5, 1.3, 0.1, 1.2, 0x3f8f3a);
  for (const s of [-1, 1]) { L.box(s * 0.85, 0.75, -0.7, 0.4, 1.5, 1.5, 0x2a2a30); L.box(s * 0.7, 0.4, 1.2, 0.3, 0.8, 0.8, 0x2a2a30); }
  G.append(L, x, z, yaw);
  X.obb(x, z, 1.1, 1.4, yaw);
}
function farmstead(x, z, name) {
  barn(x - 16, z - 6, 0);
  silo(x - 4, z - 14); silo(x + 1.6, z - 14, 9);
  const d = Math.hypot(1, 0.3);
  X.houseAt(x + 22, z - 4, 0, 1, 6);
  X.lot(x - 10, z + 2, x + 10, z + 10, Math.PI, z + 6);
  for (let i = 0; i < 6; i++) hay(x - 30 + (i % 3) * 2.2, z + 4 + Math.floor(i / 3) * 2.2);
  tractor(x + 6, z - 8, 0.4);
  fence([[x - 40, z + 16], [x + 36, z + 16]]);
  X.sign(name, x, 2.4, z + 18, [0.55, 0.25, 0.18], [1, 1, 1], 0);
  void d;
}
function farms() {
  farmstead(-842, -582, 'HOLLIS FARMS');
  farmstead(-812, -932, 'CROW CREEK FARM');
  // patchwork fields over the farm country
  let n = 0;
  for (let gz = -1080; gz < -440; gz += 58) for (let gx = -1100; gx < -620; gx += 74) {
    const x0 = gx + rnd(2, 8), z0 = gz + rnd(2, 6), x1 = x0 + rnd(52, 66), z1 = z0 + rnd(40, 50);
    if (farmW((x0 + x1) / 2, (z0 + z1) / 2) < 0.6) continue;
    const kind = Math.floor(r() * CROPS.length), along = r() < 0.5, fenced = r() < 0.35;
    if (!field(x0, z0, x1, z1, kind, along)) continue;
    n++;
    if (fenced) fence([[x0, z1 + 1.5], [x1, z1 + 1.5]], C2.wood);
  }
  void n;
}

// --- orange groves and the packing house ------------------------------------------------------------
function groves() {
  for (const [x0, x1, z0, z1] of [[-524, -420, -700, -480], [-380, -300, -580, -472], [-420, -330, -770, -690]]) {
    G.flat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.01, 0x6a9a44);
    PATCHES.push([x0, z0, x1, z1, '#4f8a3c']);
    for (let x = x0 + 4; x < x1 - 2; x += 8.5) {
      G.flat(x + 4.25, (z0 + z1) / 2, 2.6, z1 - z0, 0.015, 0xb9a77a);
      for (let z = z0 + 4; z < z1 - 2; z += 7) tree(x + rnd(-0.4, 0.4), z + rnd(-0.4, 0.4), 'orange');
    }
  }
  X.bld(-470, -462, 30, 16, 6.4, 0xf3eee2, 0x8f969f, { flat: true, face: 1, sign: 'GROVE PACKING CO', bg: [1, 0.55, 0.15], fg: [1, 1, 1], door: 0x8d8a94 });
  for (let i = 0; i < 4; i++) G.box(-482 + i * 4, 0.5, -450, 3, 1, 2, 0xc4a06a);
  X.lot(-492, -450, -448, -440, Math.PI, -445);
}

// --- the pine woods: a ranger station, a fire tower, a campground, a sawmill --------------------------
function forest() {
  X.bld(560, -722, 12, 9, 3.2, 0x8a6a4a, 0x5f8c82, { face: -1, sign: 'RANGER STATION', bg: [0.3, 0.45, 0.25], fg: [1, 0.95, 0.6], door: 0x6b4a35 });
  G.box(574, 4, -714, 0.15, 8, 0.15, 0xd8d3c6); G.box(574.9, 7.3, -714, 1.6, 1, 0.05, 0xd2473f);
  X.lot(548, -742, 572, -732, 0, -737);
  fireTower(640, -884);
  // the campground: sites round a loop, tents, a washhouse
  const cx = 700, cz = -980;
  X.sign('PINE HOLLOW CAMPGROUND', 668, 2.4, -940, [0.3, 0.45, 0.25], [1, 0.95, 0.6], 0);
  const loop = [];
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; loop.push([cx + Math.cos(a) * 30, cz + Math.sin(a) * 20]); }
  X.ribbon([...loop, loop[0]], -1.6, 1.6, 0.028, DIRT);
  X.W.loops.push({ pts: loop.filter((_, i) => i % 2 === 0), closed: true });
  for (const p of loop) X.occupy(p[0] - 2, p[1] - 2, p[0] + 2, p[1] + 2);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2, x = cx + Math.cos(a) * 40, z = cz + Math.sin(a) * 29;
    if (mainF(x, z) < 8) continue;
    if (k % 3 === 2) X.trailer(x, z, pick([0x3f6fa3, 0x5f8c82]));
    else tent(x, z, a + Math.PI / 2, pick([0xe8902a, 0x3f6fa3, 0xd2473f, 0x5f8c82]));
    picnic(x - Math.cos(a) * 5, z - Math.sin(a) * 5, a);
    G.cyl(x - Math.cos(a) * 9, 0, z - Math.sin(a) * 9, 0.8, 0.3, 0x8d8a94, 8); G.disc(x - Math.cos(a) * 9, z - Math.sin(a) * 9, 0.55, 0.31, 0x3a3744, 8);
  }
  shed(cx, cz, 8, 6, 3, 0xb8a07a, C2.roofm, 0);
  // the sawmill at the end of the dirt road
  const sx = 840, sz = -800;
  X.bld(sx, sz - 14, 30, 14, 7, 0xb5a48a, 0x8f969f, { flat: true, face: 1, sign: 'MERIDIAN LUMBER', bg: [0.5, 0.3, 0.15], fg: [1, 0.95, 0.8], door: 0x3a3744 });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const x = sx - 24 + i * 6, z = sz + 6 + j * 1.2;
    G.cyl(x, 0, z, 0.55, 0.01, 0x7c5233, 6);
    G.box(x, 0.55 + (j % 2) * 0.1, z, 5, 1.1, 1.05, 0x8a6040);
    G.box(x + 2.52, 0.55, z, 0.04, 0.9, 0.9, 0xd8b07a);
  }
  for (let i = 0; i < 3; i++) G.box(sx + 6 + i * 4, 0.7 + (i % 2) * 0.3, sz + 10, 3, 1.4 + (i % 2) * 0.6, 6, 0xd8b884);
  G.cyl(sx + 22, 0, sz + 8, 5, 3.4, 0xc8a268, 10, 0.6);
  X.rect(sx - 27, sz + 4, sx + 20, sz + 14);
  X.circle(sx + 22, sz + 8, 4.6);
  X.lot(sx - 30, sz - 4, sx - 4, sz + 2, Math.PI, sz - 1);
  X.W.loops.push({ pts: [[sx - 26, sz - 5.5], [sx + 14, sz - 5.5]], closed: false });
}
function tent(x, z, yaw, colr) {
  const L = new Geo();
  L.prism(0, 0, 0, 2.4, 3, 1.6, colr, false, colr);
  L.box(0, 0.6, 1.52, 0.8, 1.1, 0.04, 0x3a3744);
  G.append(L, x, z, yaw);
  X.obb(x, z, 1.2, 1.5, yaw);
}
function fireTower(x, z) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) G.box(x + sx * 2.2, 9, z + sz * 2.2, 0.3, 18, 0.3, 0x9aa3ad);
  for (let y = 3; y < 18; y += 4) for (const [ax, az, w, d] of [[0, 2.2, 4.4, 0.12], [0, -2.2, 4.4, 0.12], [2.2, 0, 0.12, 4.4], [-2.2, 0, 0.12, 4.4]]) G.box(x + ax, y, z + az, w, 0.12, d, 0x9aa3ad);
  G.box(x, 19.4, z, 4.4, 2.6, 4.4, 0xd8d3c6);
  G.box(x, 19.8, z + 2.21, 3.6, 1, 0.04, 0x2d3a52); G.box(x + 2.21, 19.8, z, 0.04, 1, 3.6, 0x2d3a52);
  G.prism(x, 20.7, z, 5, 5, 1.2, 0x5f8c82, true, 0x5f8c82);
  const c = X.rect(x - 2.4, z - 2.4, x + 2.4, z + 2.4); c.tall = true; c.h = 21.5; c.col = 0xd8d3c6;
  X.occupy(x - 4, z - 4, x + 4, z + 4);
}

// --- the airfield: a runway, hangars, a tower and a windsock --------------------------------------------
function airfield() {
  const x0 = 720, x1 = 1010, z = -600;
  G.flat((x0 + x1) / 2, z, x1 - x0 + 16, 46, 0.012, 0x9ab862);
  G.flat((x0 + x1) / 2, z, x1 - x0, 24, 0.03, 0x55525e);
  for (let x = x0 + 30; x < x1 - 30; x += 18) G.flat(x, z, 9, 0.5, 0.045, LINE);
  for (const xe of [x0 + 4, x1 - 4]) for (let k = -4; k <= 4; k++) if (k) G.flat(xe, z + k * 2.2, 6, 0.9, 0.045, LINE);
  for (const s of [-1, 1]) G.flat((x0 + x1) / 2, z + s * 11.4, x1 - x0, 0.3, 0.045, LINE);
  X.occupy(x0 - 10, z - 26, x1 + 10, z + 26);
  // taxiway and apron
  G.flat(760, -566, 12, 46, 0.031, 0x605d69);
  G.flat(800, -536, 110, 30, 0.031, 0x605d69);
  X.occupy(740, -560, 860, -518);
  for (const [hx, hz] of [[766, -508], [806, -508]]) {
    X.bld(hx, hz, 30, 18, 7.5, 0xc9ccd2, 0x8f969f, { flat: true, noac: true, face: -1, door: 0x3a3744 });
    G.box(hx, 3, hz - 9.05, 20, 6, 0.08, 0x6b6a72);
  }
  X.bld(846, -520, 6, 6, 10, 0xe6dccb, 0x8d8a94, { flat: true, face: 1, sign: 'MERIDIAN AIRFIELD', bg: [0.2, 0.35, 0.6], fg: [1, 1, 1] });
  G.box(846, 11.2, -520, 6.6, 2.2, 6.6, 0x2d3a52); G.box(846, 12.5, -520, 7.2, 0.3, 7.2, 0x8d8a94);
  X.W.cols[X.W.cols.length - 1].h = 13;
  // windsock
  G.box(990, 3, -628, 0.15, 6, 0.15, C2.white);
  G.cyl(991.4, 5.6, -628, 0.5, 2.6, 0xe8902a, 8, 0.25);
  X.circle(990, -628, 0.3);
  // small planes on the apron
  for (const [px, pz, yaw, c] of [[780, -540, 0.2, 0xf1efe8], [804, -538, -0.1, 0xd2473f], [828, -542, 0.15, 0x3f6fa3]]) smallPlane(px, pz, yaw, c);
  fence([[712, -626], [1016, -626], [1016, -574]], 0x9aa3ad);
  X.W.loops.push({ pts: [[748, -550], [852, -550], [852, -526], [748, -526]], closed: true });
  X.lot(700, -540, 740, -528, 0, -534);
}
function smallPlane(x, z, yaw, colr) {
  const L = new Geo();
  L.box(0, 1.1, 0, 1.2, 1.1, 6.4, colr);
  L.box(0, 1.6, 0.6, 1.0, 0.5, 1.6, 0x2d3a52);
  L.box(0, 1.7, 0.4, 9, 0.12, 1.5, colr);
  L.box(0, 1.3, -2.9, 3, 0.1, 0.9, colr);
  L.box(0, 2, -2.9, 0.1, 1.4, 0.9, colr);
  L.box(0, 1.1, 3.25, 0.2, 1.4, 0.1, 0x3a3744);
  for (const s of [-1, 1]) L.cyl(s * 1.2, 0, 0.6, 0.3, 0.6, 0x2a2a30, 6);
  G.append(L, x, z, yaw);
  X.obb(x, z, 4.5, 3.2, yaw);
}

// --- shared bits for the new places ---------------------------------------------------------------------
/** a plank pier from z0 running len metres north (dir -1) or south (dir 1) */
function pier(x, z0, len, w, dir, rails = false) {
  const z1 = z0 + dir * len, zc = (z0 + z1) / 2;
  G.with(6, () => G.box(x, 0.4, zc, w, 0.2, len, C2.wood));
  for (let k = 0; k <= len; k += 3) for (const s of [-1, 1]) G.cyl(x + s * (w / 2 - 0.2), -1, z0 + dir * k, 0.16, 2.2, C2.wood2, 5);
  if (rails) for (const s of [-1, 1]) {
    for (let k = 0; k <= len; k += 3) G.box(x + s * (w / 2 - 0.1), 0.95, z0 + dir * k, 0.1, 1, 0.1, C2.wood2);
    G.box(x + s * (w / 2 - 0.1), 1.4, zc, 0.1, 0.1, len, C2.wood2);
    X.rect(x + s * (w / 2 - 0.1) - 0.1, Math.min(z0, z1) + 4, x + s * (w / 2 - 0.1) + 0.1, Math.max(z0, z1));
  }
  X.W.walk.push([x - w / 2 - 0.1, Math.min(z0, z1), x + w / 2 + 0.1, Math.max(z0, z1)]);
  X.W.loops.push({ pts: [[x, z0 - dir * 3], [x, z1 - dir * 1.5]], closed: false });
  return z1;
}
function lifeguard(x, z, roof = 0xd2473f) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) G.box(x + sx * 0.9, 1.4, z + sz * 0.9, 0.18, 2.8, 0.18, C2.white);
  G.box(x, 3, z, 2.4, 1.6, 2.4, 0xf1efe8); G.box(x, 3.95, z, 2.8, 0.25, 2.8, roof);
  X.circle(x, z, 1.3);
}
function umbrella(x, z, colr) {
  G.box(x, 1.1, z, 0.08, 2.2, 0.08, C2.white);
  G.cyl(x, 2.05, z, 1.5, 0.55, colr, 8, 0.05);
  G.flat(x + 1.2, z + 0.6, 0.9, 1.9, 0.02, pick([0xf1efe8, 0xe9789a, 0x5ccfe0, 0xf3d24c]), 0.3);
  X.circle(x, z, 0.2);
}
function mainStreetLamps(x0, x1, z, step = 26) { for (let x = x0; x <= x1; x += step) { X.lamp(x, z - 6.5, [[0, 1]]); X.lamp(x, z + 6.5, [[0, -1]]); } }
const SHOP = [0xf3d6c8, 0xa9cbe0, 0xf4e08f, 0xc8e2c3, 0xd9c8e8, 0xf6f1e4, 0xb8d8d0];

// --- Northport: a fishing harbour on the north coast ----------------------------------------------------
function northport() {
  const { bld, ring, WALLS, ROOFS, DOORS } = X;
  for (const [x0, x1] of [[174, 256], [264, 346]]) ring(x0, -1142, x1, -1104);
  // Front Street shops face south onto the road; the harbour side faces the water
  const front = [[189, 22, 'GENERAL STORE', 0x3f6fa3], [215, 22, 'TAVERN', 0x7d3f8c], [241, 22, 'BAIT & TACKLE', 0x2f7a62], [283, 30, 'NORTHPORT INN', 0xd2473f], [312, 18, 'CAFE', 0xe8902a], [334, 18, 'BANK', 0x3f6fa3]];
  for (const [x, w, name, aw] of front) bld(x, -1113, w, 12, name === 'NORTHPORT INN' ? 9.2 : name === 'TAVERN' ? 3.6 : 6.2, pick(SHOP), 0x8d8a94, { flat: true, face: 1, awning: aw, sign: name, door: pick(DOORS) });
  const back = [[196, 30, 'SEAFOOD MARKET', 0x2f7a62], [236, 22, 'CHANDLERY', 0x3f6fa3], [282, 22, 'HARBOR MASTER', 0x3f6fa3], [328, 26, 'FISH & CHIPS', 0xd2473f]];
  for (const [x, w, name, aw] of back) bld(x, -1133, w, 12, 3.8, pick(SHOP), 0x8d8a94, { flat: true, face: -1, awning: aw, sign: name, door: pick(DOORS) });
  // houses up the hill between town and the ridge road
  for (const x of [190, 214, 238, 290, 316, 342]) X.houseAt(x + rnd(-2, 2), -1080 - rnd(0, 4), 0, -1, 6);
  for (const z of [-1092, -1112, -1132]) { X.houseAt(150, z, 1, 0, 6); X.houseAt(370, z, -1, 0, 6); }
  mainStreetLamps(180, 340, -1100, 32);
  // the waterfront: a cannery, a lot, three piers with boats, a light at the end of the breakwater
  bld(306, -1162, 36, 12, 6.6, 0xc9ccd2, 0x8f969f, { flat: true, face: 1, sign: 'NORTHPORT CANNERY', bg: [0.2, 0.35, 0.55], fg: [1, 1, 1], door: 0x3a3744 });
  for (let i = 0; i < 6; i++) G.box(278 + i * 1.3, 0.45 + (i % 2) * 0.9, -1153, 1.2, 0.9, 1.2, 0x5f8c82);
  X.lot(196, -1166, 244, -1154, 0, -1160);
  for (const [x, len] of [[186, 34], [256, 40], [340, 30]]) {
    const z0 = NC(x) + 6, z1 = pier(x, z0, len, 3, -1);
    X.boat(x + 3.6, z1 + 8, 0); X.boat(x - 3.6, z1 + 15, 0, 0xd9e6f0);
    if (x === 256) { trawler(x + 6.5, z1 + 4, 0.05); trawler(x - 7, z1 + 6, -0.04); }
  }
  // breakwater of boulders east of the harbour, with a beacon on the end
  for (let k = 0; k < 16; k++) { const x = 372 + k * 1.2, z = NC(372) + 2 - k * 3.2; G.box(x, 0.2, z, 3.4 + r(), 1.2 + r() * 0.6, 3.2, pick([0x8d8a94, 0x9aa3ad, 0x7c7a84]), r()); }
  const bx = 372 + 16 * 1.2, bz = NC(372) + 2 - 16 * 3.2;
  G.cyl(bx, 0, bz, 1.2, 4.5, 0xd2473f, 8, 0.9); G.cyl(bx, 4.5, bz, 0.9, 1.2, 0x3a3744, 8, 0.4);
  X.W.loops.push({ pts: [[180, -1150.5], [350, -1150.5]], closed: false });
  sign('WELCOME TO NORTHPORT', 268, -1070);
  function sign(t, x, z) { X.sign(t, x, 2.4, z, [0.2, 0.35, 0.55], [1, 1, 1], 0); }
  void ROOFS; void WALLS;
}
function trawler(x, z, yaw) {
  const L = new Geo();
  L.box(0, -0.1, 0, 3.4, 1.4, 11, 0x2f5f8a); L.box(0, 0.65, 0, 3.2, 0.1, 10.6, 0xb5ab98);
  L.box(0, 1.6, 2.5, 2.4, 1.9, 3, 0xf1efe8); L.box(0, 2.65, 2.5, 2.6, 0.15, 3.2, 0xd2473f);
  L.box(0, 2.1, 1.0, 2.0, 0.7, 0.06, 0x2d3a52);
  L.box(0, 3.8, -1.5, 0.2, 6, 0.2, 0x3a3744); L.box(0, 5.4, -3, 0.12, 0.12, 3, 0x3a3744);
  L.box(0, 0.9, -3.8, 2.4, 0.4, 1.8, 0xe8902a);
  G.append(L, x, z, yaw);
}

// --- Palmetto Beach: hotels, a beach and an amusement pier at the head of the bay ---------------------------
function palmettoBeach() {
  const { bld, ring, DOORS } = X;
  for (const [x0, x1] of [[844, 916], [924, 996]]) ring(x0, -466, x1, -420);
  for (const [x, w, name, aw] of [[856, 18, 'SURF SHOP', 0x2f8fb0], [875, 14, 'ICE CREAM', 0xe9789a], [892, 14, 'SWIMWEAR', 0xe8902a], [907, 12, 'TACOS', 0x3f8f3a], [970, 18, 'ARCADE', 0x7d3f8c], [989, 13, 'BAR & GRILL', 0xd2473f]])
    bld(x, -430, w, 12, 3.8, pick(SHOP), 0x8d8a94, { flat: true, face: 1, awning: aw, sign: name, door: pick(DOORS) });
  bld(942, -436, 28, 20, 12.2, 0xf6f1e4, 0x8d8a94, { flat: true, face: 1, sign: 'PALMETTO HOTEL', bg: [0.15, 0.55, 0.6], fg: [1, 1, 1], door: 0x3f6fa3, awning: 0x2f8fb0 });
  for (const x of [856, 880, 904, 976, 990]) X.houseAt(x, -456, 0, -1, 6);
  mainStreetLamps(850, 990, -416, 28);
  // beachfront between the road and the sand
  bld(868, -390, 30, 14, 15.2, 0xf4e08f, 0x8d8a94, { flat: true, face: -1, sign: 'BEACH RESORT', bg: [0.9, 0.5, 0.2], fg: [1, 1, 1], door: 0x3f6fa3 });
  bld(966, -394, 26, 12, 9.2, 0xa9cbe0, 0x8d8a94, { flat: true, face: -1, sign: 'TIDES HOTEL', bg: [0.2, 0.45, 0.75], fg: [1, 1, 1], door: 0xd2473f });
  X.lot(890, -404, 938, -392, Math.PI, -398);
  for (const x of [846, 896, 932, 990, 1004]) tree(x, -378 + rnd(-3, 3), 'palm');
  // the sand: umbrellas, towels, lifeguard towers, a promenade along the top
  const promZ = (x) => NS(x) - 22;
  for (let x = 830; x < 1010; x += 4) G.flat(x + 2, promZ(x + 2), 4.2, 3, 0.04, 0xd9cfb8, Math.atan2(promZ(x + 4) - promZ(x), 4));
  X.W.loops.push({ pts: [[830, promZ(830)], [880, promZ(880)], [930, promZ(930)], [1000, promZ(1000)]], closed: false });
  for (let x = 836; x < 1005; x += 9 + r() * 6) if (Math.abs(x - 905) > 10) umbrella(x, NS(x) - 11 + rnd(-3, 3), pick([0xd2473f, 0x3f6fa3, 0xf3d24c, 0x5f8c82, 0xe8902a]));
  lifeguard(870, NS(870) - 6); lifeguard(960, NS(960) - 6, 0x3f6fa3);
  // the amusement pier: wide, railed, with stalls, a carousel and a big wheel at the end
  const px = 905, z0 = NS(px) - 8, z1 = pier(px, z0, 84, 12, 1, true);
  X.sign('PALMETTO PIER', px, 3.2, z0 + 1, [0.85, 0.25, 0.35], [1, 1, 0.8], 0);
  for (const [dz, s, c] of [[14, -1, 0xd2473f], [14, 1, 0x3f6fa3], [26, -1, 0xf3d24c], [26, 1, 0x5f8c82]]) {
    shed(px + s * 3.6, z0 + dz, 3.6, 3, 2.6, c, C2.white, s * Math.PI / 2, C2.white);
  }
  carousel(px, z0 + 44);
  ferris(px, z1 - 12);
  for (const dz of [8, 34, 58]) { P.bench(px - 5.2, z0 + dz, Math.PI / 2); P.bench(px + 5.2, z0 + dz, -Math.PI / 2); }
  X.W.places.pier2 = { x: px, z: z1 };
}
function carousel(x, z) {
  G.cyl(x, 0.4, z, 4.2, 0.4, 0xd8d3c6, 12);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; G.box(x + Math.cos(a) * 3.6, 2.2, z + Math.sin(a) * 3.6, 0.14, 3.2, 0.14, 0xe9c54a); if (i % 2 === 0) G.box(x + Math.cos(a) * 3.2, 1.4, z + Math.sin(a) * 3.2, 0.5, 0.8, 1.2, pick([0xf1efe8, 0xe9789a, 0x8ec5e6])); }
  G.box(x, 2.2, z, 1.2, 3.6, 1.2, 0xe9789a);
  G.cyl(x, 3.8, z, 4.6, 1.8, 0xd2473f, 12, 0.3);
  const c = X.circle(x, z, 4.2); c.tall = true; c.h = 5.6; c.col = 0xd2473f;
}
function ferris(cx, cz) {
  const hy = 12.5, R = 9.5, cols = [0xd2473f, 0x3f6fa3, 0xf3d24c, 0x5f8c82, 0xe8902a, 0x7d3f8c];
  for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; G.box(cx + Math.cos(a) * R, hy + Math.sin(a) * R, cz, 0.7, 0.7, 0.5, 0xf1efe8); }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    for (let t = 1.2; t < R; t += 0.7) G.box(cx + Math.cos(a) * t, hy + Math.sin(a) * t, cz, 0.3, 0.3, 0.3, 0xd2473f);
    const gx = cx + Math.cos(a) * R, gy = hy + Math.sin(a) * R;
    G.box(gx, gy - 0.6, cz + 0.9, 0.1, 0.9, 0.1, 0x3a3744);
    G.box(gx, gy - 1.5, cz + 0.9, 1.5, 1.1, 1.3, cols[k % cols.length]);
  }
  G.box(cx, hy, cz, 1.2, 1.2, 2.2, 0x3a3744);
  for (const s of [-1, 1]) for (const sx of [-1, 1]) for (let t = 0; t < 14; t++) { const u = t / 14; G.box(cx + sx * 6 * (1 - u), 0.5 + (hy - 0.5) * u, cz + s * 1.1, 0.45, 1.0, 0.45, 0xd8d3c6); }
  X.rect(cx - 6.5, cz - 1.6, cx + 6.5, cz + 1.6).tall = true;
  X.W.cols[X.W.cols.length - 1].h = hy + R; X.W.cols[X.W.cols.length - 1].col = 0xf1efe8;
}

// --- Cypress Landing: a swamp town of tin roofs, with Gator World up the road ------------------------------
function cypressLanding() {
  const { bld, DOORS } = X;
  for (const [x, w, name, aw] of [[-672, 14, "GATOR'S BAR", 0x3f8f3a], [-694, 18, 'GENERAL STORE', 0xd2473f], [-714, 12, 'POST OFFICE', 0x3f6fa3], [-736, 14, 'BAIT & TACKLE', 0x2f7a62]])
    bld(x, -226, w, 12, 3.4, pick([0xd8c8a0, 0xb8d8d0, 0xe7dcc0, 0xc9b98f]), C2.roofm, { face: 1, awning: aw, sign: name, door: pick(DOORS) });
  gasStation(-675, -190, -1);
  church(-722, -190);
  bld(-745, -198, 14, 10, 3.4, 0xf4e08f, C2.roofm, { face: -1, awning: 0xe8902a, sign: 'BAYOU CAFE', door: 0x3f6fa3 });
  for (const s of [-1, 1]) G.flat(-705, -212 + s * 5.4, 90, 2.4, 0.06, 0xcfc6b4);
  X.W.loops.push({ pts: [[-660, -217.4], [-752, -217.4]], closed: false }, { pts: [[-660, -206.6], [-752, -206.6]], closed: false });
  for (let x = -664; x >= -752; x -= 22) { X.lamp(x, -218.6, [[0, 1]]); X.lamp(x, -205.4, [[0, -1]]); }
  // west of the crossroads: houses on stilts and a trailer park
  for (const x of [-784, -808]) X.houseAt(x, -232, 0, 1, 6);
  X.houseAt(-826, -232, 0.4, 1, 6);
  X.sign('BAYOU PINES MOBILE HOMES', -788, 2.4, -200, [0.3, 0.45, 0.25], [1, 0.95, 0.6], 0);
  for (const [x, z] of [[-790, -188], [-816, -188], [-790, -170], [-816, -170], [-790, -152]]) { X.trailer(x, z, pick([0x3f6fa3, 0xd2473f, 0x5f8c82, 0xe8902a])); picnic(x + 7.5, z + 1, Math.PI / 2); }
  X.W.loops.push({ pts: [[-803, -195], [-803, -146]], closed: false });
  gatorWorld(-762, -292);
}
function gator(x, z, yaw) {
  const L = new Geo(), g = 0x4f6a3a, d = 0x3f5530;
  L.box(0, 0.2, 0, 0.9, 0.34, 2.2, g); L.box(0, 0.38, 0, 0.6, 0.06, 1.8, d);
  L.box(0, 0.16, -1.5, 0.62, 0.26, 0.9, g); L.box(0, 0.12, -2.1, 0.44, 0.18, 0.5, g);
  L.box(0, 0.12, 1.6, 0.5, 0.2, 1.1, g); L.box(0, 0.08, 2.5, 0.28, 0.14, 0.9, g);
  for (const s of [-1, 1]) for (const k of [-0.7, 0.7]) L.box(s * 0.6, 0.08, k, 0.34, 0.16, 0.3, g);
  for (const s of [-1, 1]) L.box(s * 0.2, 0.33, -1.7, 0.1, 0.1, 0.1, 0xe9c54a);
  G.append(L, x, z, yaw);
  X.obb(x, z, 0.5, 1.6, yaw);
}
function gatorWorld(cx, cz) {
  const x0 = cx - 40, x1 = cx + 40, z0 = cz - 22, z1 = cz + 22;
  G.flat(cx, cz, 80, 44, 0.012, 0x7d9a52);
  // the pen: a muddy bank round a pool, fenced off from the walkway
  G.disc(cx - 4, cz - 4, 13, 0.02, 0x857849, 16);
  G.disc(cx - 4, cz - 4, 10.5, 0.03, 0x5f7f50, 16);
  fence([[cx - 22, cz - 20], [cx + 14, cz - 20], [cx + 14, cz + 10], [cx - 22, cz + 10], [cx - 22, cz - 20]], C2.wood);
  X.rect(cx - 22.2, cz - 20.2, cx + 14.2, cz - 19.8); X.rect(cx - 22.2, cz + 9.8, cx + 14.2, cz + 10.2);
  X.rect(cx - 22.2, cz - 20, cx - 21.8, cz + 10); X.rect(cx + 13.8, cz - 20, cx + 14.2, cz + 10);
  for (let i = 0; i < 9; i++) { const a = r() * Math.PI * 2, d = i < 4 ? rnd(2, 8) : rnd(11, 12.5); gator(cx - 4 + Math.cos(a) * d, cz - 4 + Math.sin(a) * d, r() * 6.3); }
  // a raised walkway round the pen, a ticket booth, a gift shop
  boardwalk([[cx - 26, cz + 14], [cx - 26, cz - 24], [cx + 18, cz - 24], [cx + 18, cz + 14]]);
  shed(cx + 2, z1 + 2, 5, 3.4, 2.6, 0xf4e08f, 0x3f8f3a, 0);
  X.sign('GATOR WORLD', cx + 2, 5, z1 + 3.6, [0.25, 0.5, 0.2], [1, 0.95, 0.4]);
  X.bld(cx + 30, cz + 2, 12, 10, 3.4, 0xb8d8d0, 0x3f8f3a, { face: 1, sign: 'GIFTS', bg: [0.25, 0.5, 0.2], fg: [1, 1, 1], door: 0x3f6fa3 });
  for (const [gx, gz] of [[cx + 26, cz + 16], [cx + 34, cz - 14]]) gator(gx, gz, r() * 6);
  X.lot(cx + 22, z1 + 2, cx + 46, z1 + 14, 0, z1 + 8);
  void x0; void x1; void z0;
}

// --- County Speedway: a dirt oval with a grandstand --------------------------------------------------------
function speedway() {
  const cx = -600, cz = -1052, a = 62, b = 26;
  const loop = [];
  for (let k = 0; k < 64; k++) { const t = (k / 64) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); loop.push([cx + a * Math.sign(c) * Math.abs(c) ** 0.45, cz + b * Math.sign(s) * Math.abs(s) ** 0.45]); }
  G.flat(cx, cz, 2 * a + 34, 2 * b + 40, 0.008, 0x9ab862);
  X.ribbon([...loop, loop[0]], -6, 6, 0.028, DIRT);
  X.ribbon([...loop, loop[0]], -0.3, 0.3, 0.031, TRACK);
  X.occupy(cx - a - 17, cz - b - 20, cx + a + 17, cz + b + 20);
  PATCHES.push([cx - a - 6, cz - b - 6, cx + a + 6, cz + b + 6, '#b59a68', true]);
  // tyre walls on the outside of the turns
  for (let k = 0; k < loop.length; k++) {
    const [x, z] = loop[k], [nx, nz] = loop[(k + 1) % loop.length], l = Math.hypot(nx - x, nz - z) || 1;
    const ox = x + ((nz - z) / l) * 8.5, oz = z - ((nx - x) / l) * 8.5;
    if (oz > cz && Math.abs(ox - (cx + 20)) < 14) continue; // the way in, by the road
    G.cyl(ox, 0, oz, 0.6, 0.5, 0x2a2a30, 8); G.cyl(ox, 0.5, oz, 0.6, 0.45, k % 2 ? 0xf1efe8 : 0xd2473f, 8);
    X.circle(ox, oz, 0.6);
  }
  // the grandstand on the north side, stepping up away from the track
  const gz = cz - b - 13;
  for (let i = 0; i < 5; i++) G.box(cx, 0.45 + i * 0.9, gz - i * 1.6, 64, 0.9 + i * 1.8, 1.6, i % 2 ? 0xb9b3a6 : 0xcfc6b4);
  G.box(cx, 9.2, gz - 4, 66, 0.3, 9.5, 0xd2473f);
  for (const sx of [-30, -10, 10, 30]) G.box(cx + sx, 6.8, gz - 7.8, 0.3, 4.8, 0.3, C2.dark);
  const c = X.rect(cx - 32, gz - 8.6, cx + 32, gz + 0.8); c.tall = true; c.h = 9.4; c.col = 0xcfc6b4;
  X.sign('COUNTY SPEEDWAY', cx, 11.2, gz - 2, [0.85, 0.2, 0.2], [1, 1, 1]);
  // infield: a flag stand, tyre stacks, a pit lane of trailers
  G.box(cx, 2, cz, 2.4, 4, 2.4, 0xf1efe8); G.box(cx, 4.2, cz, 3, 0.3, 3, 0x3a3744);
  X.rect(cx - 1.2, cz - 1.2, cx + 1.2, cz + 1.2);
  for (const sx of [-34, -26, 26, 34]) X.trailer(cx + sx, cz + 4, pick([0xd2473f, 0x3f6fa3, 0xe8902a]));
  X.lot(cx - 2, cz + b + 30, cx + 40, cz + b + 40, 0, cz + b + 35);
  X.W.loops.push({ pts: [[cx - 30, gz + 1.6], [cx + 30, gz + 1.6]], closed: false });
}

// --- the Starlite drive-in, down a dirt road off Lake Road --------------------------------------------------
function driveIn() {
  const cx = 290, sz = -840;
  G.flat(cx, -798, 108, 86, 0.02, 0xb1a78d);
  X.occupy(cx - 54, -842, cx + 54, -754);
  PATCHES.push([cx - 54, -842, cx + 54, -754, '#b1a78d']);
  for (const s of [-1, 1]) for (const k of [0, 1]) G.box(cx + s * (8 + k * 8), 6, sz - 1, 0.6, 12, 0.6, 0x8d8a94);
  G.box(cx, 9.5, sz, 34, 13, 0.5, 0xf1efe8); G.box(cx, 9.5, sz - 0.35, 34.6, 13.6, 0.25, 0x4a4856);
  const c = X.rect(cx - 17, sz - 1.4, cx + 17, sz + 0.4); c.tall = true; c.h = 16; c.col = 0xf1efe8;
  X.sign('THE TIDE RISES', cx, 10, sz + 0.6, [0.12, 0.14, 0.24], [1, 0.85, 0.5]);
  // rows of humps to park on, a speaker post at every space
  for (let row = 0; row < 5; row++) {
    const z = -818 + row * 11, half = 30 + row * 5;
    G.flat(cx, z, half * 2, 1.4, 0.035, 0xa1977d);
    for (let x = cx - half + 2; x <= cx + half - 2; x += 4.2) {
      G.box(x, 0.6, z + 1.8, 0.12, 1.2, 0.12, C2.dark); G.box(x, 1.25, z + 1.8, 0.4, 0.32, 0.26, 0x3a3744);
      X.circle(x, z + 1.8, 0.15);
      X.W.parking.push({ x: x + 2.1, z: z - 1.2, yaw: 0, p: 0.3 });
    }
  }
  X.bld(cx - 26, -766, 14, 8, 3.4, 0xf6f1e4, 0xd2473f, { flat: true, face: 1, sign: 'SNACK BAR', bg: [0.85, 0.2, 0.25], fg: [1, 1, 0.8], door: 0x3f6fa3, awning: 0xd2473f });
  for (const s of [-1, 1]) G.box(312 + s * 4.6, 3, -744, 0.4, 6, 0.4, C2.dark);
  G.box(312, 6.6, -744, 10.4, 3, 0.4, 0x2d3a52);
  X.sign('STARLITE DRIVE-IN', 312, 6.6, -743.6, [0.15, 0.2, 0.4], [1, 0.85, 0.35]);
  X.rect(307, -744.4, 317, -743.6);
  X.W.loops.push({ pts: [[cx - 40, -762], [cx + 40, -762]], closed: false });
}

// --- the salvage yard: a fenced lot of wrecks, a crane, a shack ----------------------------------------------
function salvageYard() {
  const x0 = -272, x1 = -198, z0 = -886, z1 = -818, gate = [-252, -236];
  G.flat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.015, 0x9d8f74);
  X.occupy(x0, z0, x1, z1);
  PATCHES.push([x0, z0, x1, z1, '#9d8f74']);
  fence([[gate[1], z1], [x1, z1], [x1, z0], [x0, z0], [x0, z1], [gate[0], z1]], 0x9aa3ad);
  X.rect(gate[1], z1 - 0.2, x1, z1 + 0.2); X.rect(x0, z1 - 0.2, gate[0], z1 + 0.2);
  X.rect(x0 - 0.2, z0, x0 + 0.2, z1); X.rect(x1 - 0.2, z0, x1 + 0.2, z1); X.rect(x0, z0 - 0.2, x1, z0 + 0.2);
  const rust = [0x8a5a3a, 0x6f6a62, 0x7a4a3a, 0x5f6a72, 0x9a7a4a, 0x4f5a4a];
  for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) {
    const x = x0 + 8 + i * 7.6 + rnd(-0.6, 0.6), z = z0 + 8 + row * 11, yaw = rnd(-0.15, 0.15), n = 1 + Math.floor(r() * 3);
    if (row === 3 && i > 3) continue;
    for (let k = 0; k < n; k++) { const y = 0.55 + k * 1.05; G.box(x, y, z, 2.0, 1.0, 4.4, pick(rust), yaw + rnd(-0.1, 0.1)); G.box(x, y + 0.55, z + 0.3, 1.6, 0.12, 2, 0x4a4856, yaw); }
    X.obb(x, z, 1.1, 2.3, yaw);
  }
  // crushed cubes and a crane with a magnet
  for (let i = 0; i < 9; i++) G.box(x1 - 10 + (i % 3) * 1.6, 0.75 + Math.floor(i / 3) * 1.5, z0 + 6, 1.5, 1.5, 1.5, pick(rust));
  X.rect(x1 - 11, z0 + 5, x1 - 6, z0 + 7);
  const kx = x1 - 10, kz = z0 + 22;
  G.box(kx, 1.2, kz, 4, 2.4, 5, 0xe9c54a); G.box(kx, 3, kz + 1, 2, 1.6, 2, 0xe9c54a);
  for (let t = 0; t < 12; t++) G.box(kx - t * 1.1, 3.5 + t * 0.8, kz - 1, 0.6, 0.6, 0.6, 0xe9c54a);
  G.box(kx - 12.6, 8.2, kz - 1, 0.08, 4, 0.08, 0x3a3744); G.cyl(kx - 12.6, 5.6, kz - 1, 1.2, 0.5, 0x3a3744, 10);
  X.rect(kx - 2, kz - 2.5, kx + 2, kz + 2.5);
  X.bld(-212, -828, 10, 7, 3, 0x8a8070, 0x8f969f, { flat: true, face: 1, sign: 'SALVAGE', bg: [0.8, 0.6, 0.1], fg: [0.15, 0.1, 0.05], door: 0x3a3744 });
  X.W.loops.push({ pts: [[-244, -822], [-244, -874], [-216, -874]], closed: false });
}

// --- road signs at the junctions -----------------------------------------------------------------------
function roadSigns() {
  const S = (t, x, z) => X.sign(t, x, 2.4, z, [0.15, 0.45, 0.3], [1, 1, 1], 0);
  S('WRENFIELD  ROUTE 9', 66, -446);
  S('PELICAN POINT', -132, -400);
  S('SAWGRASS BAYOU', -600, -100);
  S('HOLLIS FARMS  GROVE RD', -588, -360);
  S('PORT MERIDIAN', 586, -344);
  S('AIRFIELD  FOREST RD', 626, -372);
  S('PINE HOLLOW', 538, -768);
  S('LUMBER', 540, -760);
  S('BEACH', 70, -392);
  S('WELCOME TO WRENFIELD', 30, -556);
  S('LAKE RD', 150, -606);
  S('COUNTY RD 12', -460, -832);
  S('RIDGE RD', -448, -868);
  S('NORTHPORT', 292, -1030);
  S('PALMETTO BEACH', 618, -372);
  S('CYPRESS LANDING', -654, -190);
  S('SPEEDWAY', -548, -884);
  S('DRIVE-IN', 344, -700);
  S('SALVAGE', -266, -784);
}

// --- trees, reeds and grass everywhere that isn't built on -------------------------------------------------
function plants() {
  let pines = 0, cyp = 0, oaks = 0;
  // pine woods: stands of tall pines with palmetto under them
  for (let i = 0; i < 40000 && pines < 2300; i++) {
    const x = rnd(300, 1060), z = rnd(-1170, -400), w = pineW(x, z);
    if (w < 0.4 || vnoise(x / 70, z / 70) < 0.22 || inSpot(x, z, 0.9)) continue;
    if (r() > w) continue;
    if (tree(x, z, 'pine')) { pines++; if (r() < 0.22) tree(x + rnd(-4, 4), z + rnd(-4, 4), 'palmetto'); }
  }
  // the swamp: cypress round the ponds, dead trees, reeds at the water's edge
  for (let i = 0; i < 30000 && cyp < 420; i++) {
    const x = rnd(-1130, -600), z = rnd(-380, 300);
    if (swampW(x, z) < 0.5 || inSpot(x, z, 0.9)) continue;
    const f = mainF(x, z);
    if (f < 5 || f > 40) continue;
    if (tree(x, z, r() < 0.1 ? 'snag' : 'cypress')) cyp++;
  }
  let reed = 0;
  for (let i = 0; i < 40000 && reed < 260; i++) {
    const x = rnd(-1130, 1060), z = rnd(-1170, 300), f = mainF(x, z);
    if (f < 3 || f > 6.5 || coastF(x, z) < 20) continue;
    if (X.free(x, z)) { tree(x, z, 'reeds'); reed++; }
  }
  // lily pads on the swamp water
  for (const q of PONDS) if (swampW(q.x, q.z) > 0.5) for (let k = 0; k < 6; k++) { const a = r() * 6.3, d = q.r * rnd(0.2, 0.7); G.disc(q.x + Math.cos(a) * d, q.z + Math.sin(a) * d, rnd(0.5, 1.1), -0.4, pick([0x5f9a48, 0x4f8a3c, 0x6aa850]), 7); }
  // live oaks and the odd palm across the open country, palms and palmetto by the bay
  for (let i = 0; i < 20000 && oaks < 420; i++) {
    const x = rnd(-1100, 1050), z = rnd(-1160, 280);
    if (pineW(x, z) > 0.3 || swampW(x, z) > 0.4 || groveW(x, z) > 0.2 || inSpot(x, z, 0.85)) continue;
    const cf = coastF(x, z);
    if (cf < 10) continue;
    const clump = vnoise(x / 55, z / 55);
    if (clump < 0.5 && cf > 130) continue;
    const kind = cf < 110 ? (r() < 0.55 ? 'palm' : r() < 0.5 ? 'palmetto' : 'oak') : r() < 0.88 ? 'oak' : 'palm';
    if (tree(x, z, kind)) oaks++;
  }
  for (let i = 0; i < 1400; i++) { const x = rnd(-1100, 1050), z = rnd(-1160, 280); if (mainF(x, z) > 10 && pineW(x, z) < 0.3 && !inSpot(x, z, 0.8)) tree(x, z, 'bush'); }
  // grass tufts, flowers and pine needles on the ground
  const C = X.C;
  for (let i = 0; i < 16000; i++) {
    const x = rnd(-1150, 1060), z = rnd(-1180, 300);
    if (mainF(x, z) < 9 || !X.free(x, z)) continue;
    const pw = pineW(x, z), sw = swampW(x, z), k = r();
    if (pw > 0.5) { G.flat(x, z, rnd(0.8, 1.6), rnd(0.5, 1), 0.012, pick([0x9c8a56, 0xa8935c, 0x7f8a46]), r() * 3); continue; }
    if (sw > 0.5) { for (let j = 0; j < 4; j++) G.box(x + rnd(-0.4, 0.4), 0.35, z + rnd(-0.3, 0.3), 0.06, 0.7, 0.06, pick([0x6f9a44, 0x8aa858, 0x5a7f3a])); continue; }
    if (k < 0.7) for (let j = 0; j < 3; j++) { const a = r() * 6.3; G.flat(x + Math.cos(a) * 0.4, z + Math.sin(a) * 0.3, 0.5, 0.3, 0.012, j ? C.grass2 : 0x4f8436, a); }
    else { const fc = pick([0xf3d24c, 0xf1efe8, 0xe9789a, 0x9a7ad8]); G.flat(x, z, 0.2, 0.2, 0.014, fc); G.flat(x + 0.25, z + 0.1, 0.2, 0.2, 0.014, fc); }
  }
  // fallen logs in the woods
  for (let i = 0; i < 60; i++) { const x = rnd(320, 1040), z = rnd(-1160, -420); if (pineW(x, z) > 0.6 && X.free(x, z) && mainF(x, z) > 10) { const yaw = r() * 3; G.box(x, 0.3, z, 0.6, 0.6, rnd(3, 6), 0x7c5233, yaw); X.obb(x, z, 0.3, 2, yaw); } }
}

// --- the minimap: the mainland's colours, a pixel to two metres ---------------------------------------
export function drawMainlandMap(g, MAP, TW) {
  const img = g.getImageData(0, 0, MAP.w, MAP.h), d = img.data;
  const MC = { grass: [111, 166, 74], sand: [226, 205, 142], shallow: [74, 190, 186], murk: [86, 118, 80], pine: [92, 128, 70], farm: [150, 160, 90], grove: [96, 150, 70], swamp: [96, 130, 72] };
  for (let py = 0; py < MAP.h; py++) for (let px = 0; px < MAP.w; px++) {
    const x = px / MAP.s + MAP.x0, zw = py / MAP.s + MAP.z0, z = zw - TW(x);
    if (!(z < -240 || x < -540) || x > 1110 || z > 350) continue;
    const f = mainF(x, z);
    if (f < -5) continue;
    let c;
    if (f < 2.5) c = swampW(x, z) > 0.5 ? MC.murk : MC.shallow;
    else if (f < 8 && coastF(x, z) < 12) c = MC.sand;
    else {
      c = MC.grass;
      const pw = pineW(x, z), sw = swampW(x, z), fw = farmW(x, z), gw = groveW(x, z);
      if (pw > 0.5) c = MC.pine; else if (sw > 0.5) c = MC.swamp; else if (fw > 0.5) c = MC.farm; else if (gw > 0.5) c = MC.grove;
    }
    const i = (py * MAP.w + px) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const X0 = (x) => (x - MAP.x0) * MAP.s, Z0 = (z) => (z - MAP.z0) * MAP.s;
  for (const [x0, z0, x1, z1, c, oval] of PATCHES) {
    g.fillStyle = c;
    if (oval) { g.beginPath(); g.ellipse(X0((x0 + x1) / 2), Z0((z0 + z1) / 2), ((x1 - x0) / 2) * MAP.s, ((z1 - z0) / 2) * MAP.s, 0, 0, Math.PI * 2); g.fill(); }
    else g.fillRect(X0(x0), Z0(z0 + TW((x0 + x1) / 2)), (x1 - x0) * MAP.s, (z1 - z0) * MAP.s);
  }
}
