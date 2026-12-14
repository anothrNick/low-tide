// Low Tide: the game loop, the player, the law, missions, the HUD and sound.
import { THREE, S, T, casters, HEX, upright, camQ, camRight, camUp, camBack, fwdG, rightG, clamp, lerp, rnd, pick, screenAngle, snapTo } from './core.js';
import * as PIX from './pix.js';
import { W, buildWorld, walkable, contacts, query, MAP, nearestNode, dir, lanes, clearAt, clearLine, TW } from './world.js';
import { FX, Car, Person, Plane, MODEL_NAMES, randomModel } from './actors.js';
import * as PROPS from './props.js';

const view = document.getElementById('view');
const hudC = document.getElementById('hud');
const hud = hudC.getContext('2d');

// --- rendering: a small picture, blown up with square pixels, then outlined -----------------------
const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x30b4b0);
S.scene = scene;
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 420);
cam.quaternion.copy(camQ);
const rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType });
rt.depthTexture = new THREE.DepthTexture(4, 4);
const postMat = new THREE.ShaderMaterial({
  uniforms: { tC: { value: rt.texture }, tD: { value: rt.depthTexture }, px: { value: new THREE.Vector2() }, near: { value: cam.near }, far: { value: cam.far }, olc: { value: new THREE.Color(0x1e1628) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tC; uniform sampler2D tD; uniform vec2 px; uniform float near; uniform float far; uniform vec3 olc; varying vec2 vUv;
  float vz(vec2 uv){ return texture2D(tD, uv).x * (near - far) - near; }
  void main(){
    vec3 c = texture2D(tC, vUv).rgb;
    float z = vz(vUv);
    float e = step(0.3, z - vz(vUv + vec2(px.x, 0.0)));
    e = max(e, step(0.3, z - vz(vUv - vec2(px.x, 0.0))));
    e = max(e, step(0.3, z - vz(vUv + vec2(0.0, px.y))));
    e = max(e, step(0.3, z - vz(vUv - vec2(0.0, px.y))));
    gl_FragColor = vec4(mix(c, olc, e), 1.0);
    #include <colorspace_fragment>
  }`,
  depthTest: false, depthWrite: false,
});
const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

const amb = new THREE.AmbientLight(0x9a8fd0, 1.6);
const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -64, right: 64, top: 64, bottom: -64, near: 1, far: 300 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.02;
scene.add(amb, sun, sun.target);
// Headlights: a fixed pool of spotlights handed to the nearest cars with their lights on.
// (A fixed count keeps the shaders from recompiling as cars come and go.)
const SPOTS = [];
for (let i = 0; i < 4; i++) {
  const l = new THREE.SpotLight(0xffe2a8, 0, 24, 0.55, 0.45, 1);
  scene.add(l, l.target);
  SPOTS.push(l);
}
// one warm lamp for the shop the player is standing in (a single fixed light, so no shader recompiles)
const roomLight = new THREE.PointLight(0xffd9a0, 0, 14, 1);
scene.add(roomLight);
function updateHeadlights() {
  const lit = S.night ? S.cars.filter((c) => c.cone && c.cone.visible) : [];
  const f = S.focus;
  lit.sort((a, b) => (a === S.playerCar ? -1 : b === S.playerCar ? 1 : Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z)));
  SPOTS.forEach((l, i) => {
    const c = lit[i];
    if (!c || Math.hypot(c.x - f.x, c.z - f.z) > 70) { l.intensity = 0; return; }
    const h = c.m.len / 2;
    l.position.set(c.x + c.fx * h, 0.9, c.z + c.fz * h);
    l.target.position.set(c.x + c.fx * (h + 10), 0, c.z + c.fz * (h + 10));
    l.intensity = 16;
  });
  S.headlit = lit;
}
/** how strongly a spot on the ground sits in some car's headlight beam, 0–1 */
S.lightAt = (x, z) => {
  let b = 0;
  for (const c of S.headlit ?? []) {
    const dx = x - c.x, dz = z - c.z, along = dx * c.fx + dz * c.fz - c.m.len / 2;
    if (along < 0 || along > 14) continue;
    if (Math.abs(dx * c.rx + dz * c.rz) < 1 + along * 0.4) b = Math.max(b, 1 - along / 14);
  }
  return b;
};

let PX = 3, VW = 4, VH = 4, DPR = 1;
function resize() {
  const w = innerWidth, h = innerHeight;
  // render pixels land on whole device pixels: 3 a pixel on a retina screen (2 zoomed out), 2 on a plain one
  DPR = Math.min(2, devicePixelRatio || 1);
  const dev = Math.max(1, (DPR >= 1.5 ? (S.zoomOut ? 2 : 3) : (S.zoomOut ? 1 : 2)) - (Math.min(w, h) < 560 ? 1 : 0));
  PX = dev / DPR;
  VW = Math.ceil(w / PX) + 2; VH = Math.ceil(h / PX) + 2;
  if (VW % 2) VW++;
  if (VH % 2) VH++;
  renderer.setSize(VW, VH, false);
  view.style.width = VW * PX + 'px';
  view.style.height = VH * PX + 'px';
  rt.setSize(VW, VH);
  cam.left = (-VW / 2) * T; cam.right = (VW / 2) * T; cam.top = (VH / 2) * T; cam.bottom = (-VH / 2) * T;
  cam.updateProjectionMatrix();
  postMat.uniforms.px.value.set(1 / VW, 1 / VH);
  DPR = Math.min(2, devicePixelRatio || 1);
  hudC.width = w * DPR; hudC.height = h * DPR;
}
addEventListener('resize', resize);

// --- state ---------------------------------------------------------------------------------------
const WEAP = {
  fist: { name: 'Fists', rate: 0.35 },
  pistol: { name: 'Pistol', dmg: 34, rate: 0.26, spread: 0.03, range: 38, pellets: 1, ammo: 60, shake: 0.12 },
  smg: { name: 'SMG', dmg: 16, rate: 0.085, spread: 0.08, range: 34, pellets: 1, ammo: 200, shake: 0.08 },
  shotgun: { name: 'Shotgun', dmg: 17, rate: 0.85, spread: 0.2, range: 20, pellets: 7, ammo: 30, shake: 0.4 },
};
const ORDER = ['fist', 'pistol', 'smg', 'shotgun'];
const STAR = [12, 50, 120, 220, 340, 480];
Object.assign(S, {
  cars: [], people: [], debris: [], pickups: [], toasts: [], time: 0, hour: 15.5, night: false,
  tint: new THREE.Color(1, 1, 1), focus: { x: 0, z: 0 }, money: 120, stars: 0, pts: 0, unseen: 99, lastSeen: { x: 0, z: 0 },
  ammo: { fist: Infinity }, weapon: 'fist', playerCar: null, shake: 0, hitmark: 0, arrest: 0, over: null, cd: 0,
  started: false, wheel: false, zoomOut: true, crimeT: 0, bigMap: false, mapZoom: 1, mapPan: { x: 0, z: 45 },
});
window.LT = S; // handy for poking at from the console

const keys = {};
const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
const toast = (t, d = 3.5) => S.toasts.push({ t, d });

// --- sound ---------------------------------------------------------------------------------------
let ac = null, noiseBuf = null, engine = null;
function audioOn() {
  if (ac) return;
  try {
    ac = new AudioContext();
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 400; g.gain.value = 0;
    o.connect(f).connect(g).connect(ac.destination);
    o.start();
    engine = { o, g };
  } catch (e) { ac = null; }
}
S.sound = (kind, x, z) => {
  if (!ac) return;
  const d = x === undefined ? 0 : Math.hypot(x - S.focus.x, z - S.focus.z);
  const vol = clamp(1 - d / 70, 0, 1);
  if (vol <= 0) return;
  const t = ac.currentTime, g = ac.createGain();
  g.connect(ac.destination);
  const noise = (dur, freq, type = 'lowpass', v = 0.4) => {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
    s.connect(f).connect(g);
    g.gain.setValueAtTime(v * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.start(t, Math.random() * 0.5, dur);
  };
  const tone = (dur, freq, type = 'square', v = 0.08) => {
    for (const fq of [freq, freq * 1.26]) { const o = ac.createOscillator(); o.type = type; o.frequency.value = fq; o.connect(g); o.start(t); o.stop(t + dur); }
    g.gain.setValueAtTime(v * vol, t);
    g.gain.setValueAtTime(0.001, t + dur);
  };
  if (kind === 'pistol') noise(0.14, 2400, 'lowpass', 0.35);
  else if (kind === 'smg') noise(0.07, 3000, 'lowpass', 0.25);
  else if (kind === 'shotgun') noise(0.3, 1200, 'lowpass', 0.55);
  else if (kind === 'boom') noise(1.4, 500, 'lowpass', 0.9);
  else if (kind === 'crash') noise(0.25, 900, 'bandpass', 0.6);
  else if (kind === 'punch') noise(0.08, 500, 'lowpass', 0.5);
  else if (kind === 'thud') { noise(0.16, 260, 'lowpass', 0.8); }
  else if (kind === 'clang') { noise(0.35, 1800, 'bandpass', 0.45); tone(0.25, 190, 'triangle', 0.05); }
  else if (kind === 'glass') noise(0.3, 5200, 'highpass', 0.35);
  else if (kind === 'horn') tone(0.35, 330);
  else if (kind === 'pickup') { tone(0.12, 880, 'square', 0.05); }
  else if (kind === 'pass') tone(0.6, 523, 'triangle', 0.12);
};

// --- input ---------------------------------------------------------------------------------------
addEventListener('keydown', (e) => {
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (keys[e.code]) return;
  keys[e.code] = true;
  if (!S.started) return;
  if (e.code === 'KeyF' || e.code === 'Enter' && !M.lines.length) enterExit();
  if (e.code === 'KeyE' || e.code === 'Enter') nextLine();
  if (e.code === 'KeyZ') { S.zoomOut = !S.zoomOut; resize(); }
  if (e.code === 'KeyM') { S.bigMap = !S.bigMap; if (S.bigMap) { const p = S.playerCar ?? S.player; S.mapZoom = 1.6; S.mapPan = { x: p.x, z: p.z }; } }
  if (e.code === 'Escape') S.bigMap = false;
  if (e.code === 'Space') dropCrate();
  if (e.code === 'Tab') S.wheel = true;
  const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
  if (n >= 0 && S.ammo[ORDER[n]] > 0) S.weapon = ORDER[n];
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Tab' && S.wheel) {
    S.wheel = false;
    const a = Math.atan2(mouse.y - innerHeight / 2, mouse.x - innerWidth / 2);
    const w = ORDER[((Math.round(a / (Math.PI / 2)) + 1) % 4 + 4) % 4];
    if (Math.hypot(mouse.y - innerHeight / 2, mouse.x - innerWidth / 2) > 30 && S.ammo[w] > 0) S.weapon = w;
  }
});
addEventListener('mousemove', (e) => {
  if (S.bigMap && mapDrag) { const k = mapScale(); S.mapPan.x -= (e.clientX - mouse.x) / k; S.mapPan.z -= (e.clientY - mouse.y) / k; }
  mouse.x = e.clientX; mouse.y = e.clientY;
});
let mapDrag = false;
const MAPF = { cx: -30, cz: -440, w: 2300, h: 1560 };
const mapScale = () => Math.min((innerWidth - 40) / MAPF.w, (innerHeight - 120) / MAPF.h) * S.mapZoom;
addEventListener('mouseup', () => { mapDrag = false; });
addEventListener('mousedown', (e) => {
  audioOn();
  if (!S.started) { start(); return; }
  if (S.bigMap) { mapDrag = true; return; }
  if (e.button === 0) { mouse.down = true; if (M.lines.length && M.lineT > 0.3) nextLine(); }
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (!S.started) return;
  if (S.bigMap) { S.mapZoom = clamp(S.mapZoom * (e.deltaY > 0 ? 0.85 : 1.18), 1, 6); return; }
  const owned = ORDER.filter((w) => S.ammo[w] > 0);
  const i = owned.indexOf(S.weapon);
  S.weapon = owned[(i + (e.deltaY > 0 ? 1 : -1) + owned.length) % owned.length];
}, { passive: true });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; S.wheel = false; });

const ray = new THREE.Raycaster();
function mouseWorld(h = 1.1) {
  const r = view.getBoundingClientRect();
  const ndc = new THREE.Vector2(((mouse.x - r.left) / r.width) * 2 - 1, -((mouse.y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, cam);
  const o = ray.ray.origin, d = ray.ray.direction, t = (h - o.y) / d.y;
  return { x: o.x + d.x * t, z: o.z + d.z * t };
}
// --- touch: two floating thumbsticks and a few buttons ---------------------------------------------
// Left stick walks (or, in a vehicle, points where to go); right stick aims and fires past half way.
const touch = { on: false, move: null, aim: null, pinch: null, btns: {} };
S.touch = touch;
const STICK_R = 56;
const stickVec = (s) => { const dx = s.x - s.ox, dy = s.y - s.oy, l = Math.hypot(dx, dy), m = Math.min(1, l / STICK_R); return l > 1 ? { x: (dx / l) * m, y: (dy / l) * m, m } : { x: 0, y: 0, m: 0 }; };
function screenOf(x, y, z) {
  const r = view.getBoundingClientRect(), v = new THREE.Vector3(x, y, z).project(cam);
  return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
}
function cycleWeapon(dirn = 1) {
  const owned = ORDER.filter((w) => S.ammo[w] > 0);
  S.weapon = owned[(owned.indexOf(S.weapon) + dirn + owned.length) % owned.length];
}
function touchUI() {
  if (touch.on) return;
  touch.on = true;
  document.body.classList.add('touch');
  const pad = document.createElement('div'), top = document.createElement('div');
  pad.id = 'tpad'; top.id = 'ttop';
  const mk = (id, label, down, up, into = pad) => {
    const b = document.createElement('button');
    b.className = 'tb'; b.id = 'tb-' + id; b.textContent = label;
    b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); audioOn(); b.classList.add('on'); down(); }, { passive: false });
    const end = (e) => { e.preventDefault(); e.stopPropagation(); b.classList.remove('on'); up?.(); };
    b.addEventListener('touchend', end, { passive: false }); b.addEventListener('touchcancel', end, { passive: false });
    into.appendChild(b);
    touch.btns[id] = b;
  };
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  mk('enter', 'GET IN', () => key('KeyF', true), () => key('KeyF', false));
  mk('brake', 'BRAKE', () => key('Space', true), () => key('Space', false));
  mk('weapon', 'WEAPON', () => cycleWeapon(1));
  mk('map', 'MAP', () => key('KeyM', true), () => key('KeyM', false), top);
  mk('zoom', 'ZOOM', () => key('KeyZ', true), () => key('KeyZ', false), top);
  document.body.append(pad, top);
}
function updateTouchButtons() {
  if (!touch.on) return;
  const v = S.playerCar, b = touch.btns;
  const show = (k, on) => { b[k].style.display = on ? '' : 'none'; };
  b.enter.textContent = v ? 'GET OUT' : 'GET IN';
  show('brake', !!v);
  b.brake.textContent = v === S.plane ? (M.cur === 1 && M.step === 3 && M.hasPkg ? 'DROP' : 'SLOW') : 'BRAKE';
  show('weapon', !v && ORDER.some((w) => w !== 'fist' && S.ammo[w] > 0));
  b.map.textContent = S.bigMap ? 'CLOSE' : 'MAP';
  show('zoom', !S.bigMap);
}
const tpos = (t) => ({ x: t.clientX, y: t.clientY });
addEventListener('touchstart', (e) => {
  touchUI();
  audioOn();
  e.preventDefault();
  if (!S.started) { if (startEl.classList.contains('ready')) start(); return; }
  if (S.bigMap) {
    if (e.touches.length >= 2) { const [a, b] = e.touches; touch.pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: S.mapZoom }; }
    else { const t = e.changedTouches[0]; touch.drag = { id: t.identifier, ...tpos(t) }; }
    return;
  }
  if (M.lines.length && M.lineT > 0.3) nextLine();
  for (const t of e.changedTouches) {
    const p = tpos(t), left = p.x < innerWidth * 0.45;
    if (left && !touch.move) touch.move = { id: t.identifier, ox: p.x, oy: p.y, ...p };
    else if (!left && !touch.aim) touch.aim = { id: t.identifier, ox: p.x, oy: p.y, ...p };
  }
}, { passive: false });
addEventListener('touchmove', (e) => {
  e.preventDefault();
  if (S.bigMap) {
    if (touch.pinch && e.touches.length >= 2) { const [a, b] = e.touches; S.mapZoom = clamp(touch.pinch.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / touch.pinch.d, 1, 6); return; }
    for (const t of e.changedTouches) if (touch.drag && t.identifier === touch.drag.id) { const k = mapScale(); S.mapPan.x -= (t.clientX - touch.drag.x) / k; S.mapPan.z -= (t.clientY - touch.drag.y) / k; touch.drag.x = t.clientX; touch.drag.y = t.clientY; }
    return;
  }
  for (const t of e.changedTouches) {
    for (const k of ['move', 'aim']) {
      const s = touch[k];
      if (!s || s.id !== t.identifier) continue;
      s.x = t.clientX; s.y = t.clientY;
      // the base follows a thumb that strays too far, so the stick never runs out
      const dx = s.x - s.ox, dy = s.y - s.oy, l = Math.hypot(dx, dy);
      if (l > STICK_R * 1.6) { s.ox = s.x - (dx / l) * STICK_R * 1.6; s.oy = s.y - (dy / l) * STICK_R * 1.6; }
    }
  }
}, { passive: false });
const touchEnd = (e) => {
  for (const t of e.changedTouches) {
    if (touch.move?.id === t.identifier) touch.move = null;
    if (touch.aim?.id === t.identifier) { touch.aim = null; mouse.down = false; }
    if (touch.drag?.id === t.identifier) touch.drag = null;
  }
  if (e.touches.length < 2) touch.pinch = null;
};
addEventListener('touchend', touchEnd, { passive: false });
addEventListener('touchcancel', touchEnd, { passive: false });
/** the sticks feed the same inputs the keyboard and mouse do */
function applyTouch() {
  if (!touch.on) return null;
  const mv = touch.move ? stickVec(touch.move) : null, am = touch.aim ? stickVec(touch.aim) : null;
  const p = S.player;
  if (!S.playerCar && am && am.m > 0.3) {
    // aim: put the "mouse" a few metres out along the stick, so the crosshair and aiming code just work
    const wx = rightG.x * am.x - fwdG.x * am.y, wz = rightG.z * am.x - fwdG.z * am.y, l = Math.hypot(wx, wz) || 1;
    const q = screenOf(p.x + (wx / l) * 6, 1.1, p.z + (wz / l) * 6);
    mouse.x = q.x; mouse.y = q.y;
    mouse.down = am.m > 0.65;
  } else if (touch.aim) mouse.down = false;
  return mv;
}

function onScreen(x, z, m = 1.15) {
  const v = new THREE.Vector3(x, 1, z).project(cam);
  return Math.abs(v.x) < m && Math.abs(v.y) < m;
}

// --- spawning ------------------------------------------------------------------------------------
function addCar(model, x, z, yaw, color) {
  const c = new Car(model, color, x, z, yaw);
  S.cars.push(c);
  return c;
}
function addPerson(kind, o, x, z) {
  const p = new Person(kind, o, x, z);
  S.people.push(p);
  return p;
}
let pedSeed = 0;
function nearEdges() {
  const f = S.focus;
  return W.edges.filter((e) => {
    const A = W.nodes[e.a], B = W.nodes[e.b], ex = B.x - A.x, ez = B.z - A.z;
    const t = clamp(((f.x - A.x) * ex + (f.z - A.z) * ez) / (ex * ex + ez * ez), 0, 1);
    return Math.hypot(A.x + ex * t - f.x, A.z + ez * t - f.z) < 160;
  });
}
function spawnTraffic() {
  const near = nearEdges();
  if (!near.length) return;
  for (let tries = 0; tries < 12; tries++) {
    const e = pick(near), fwd = Math.random() < 0.5;
    const a = fwd ? e.a : e.b, b = fwd ? e.b : e.a;
    const A = W.nodes[a], B = W.nodes[b], len = Math.hypot(B.x - A.x, B.z - A.z);
    const ca = clearAt(a, b), cb = clearAt(b, a);
    if (len - ca - cb < 10) continue;
    const t = rnd(ca + 3, len - cb - 3), lane = pick(lanes(a, b)), d = dir(a, b);
    const x = A.x + d.x * t - d.z * lane, z = A.z + d.z * t + d.x * lane;
    const dist = Math.hypot(x - S.focus.x, z - S.focus.z);
    if (dist < 60 || dist > 170 || onScreen(x, z, 1.3)) continue;
    if (S.cars.some((c) => !c.removed && Math.hypot(c.x - x, c.z - z) < 10)) continue;
    let model = randomModel();
    const c = addCar(model, x, z, 0);
    c.placeOnEdge(a, b, t, lane);
    c.driver = 'ai'; c.mode = 'lane'; c.asleep = false;
    c.vx = d.x * 9; c.vz = d.z * 9;
    return c;
  }
}
function spawnPed() {
  const f = S.focus;
  const near = [];
  W.loops.forEach((L, li) => L.pts.forEach((p, k) => { if (Math.abs(p[0] - f.x) < 110 && Math.abs(p[1] - f.z) < 110) near.push([li, k]); }));
  if (!near.length) return;
  for (let tries = 0; tries < 10; tries++) {
    const [li, k] = pick(near), L = W.loops[li];
    const k2 = L.closed ? (k + 1) % L.pts.length : Math.min(k + 1, L.pts.length - 1);
    const t = Math.random(), p = L.pts[k], q = L.pts[k2];
    const x = lerp(p[0], q[0], t), z = lerp(p[1], q[1], t);
    const dist = Math.hypot(x - S.focus.x, z - S.focus.z);
    if (dist < 40 || dist > 100 || onScreen(x, z, 1.2)) continue;
    const ped = addPerson('ped', PIX.outfit(pedSeed++ % 96), x, z);
    ped.loop = li; ped.k = k2;
    return;
  }
}
function spawnPolice() {
  const p = S.playerCar ?? S.player;
  for (let tries = 0; tries < 20; tries++) {
    const ids = Object.keys(W.nodes), a = pick(ids), A = W.nodes[a];
    const d = Math.hypot(A.x - p.x, A.z - p.z);
    if (d < 55 || d > 140 || onScreen(A.x, A.z, 1.2)) continue;
    const b = pick(A.nbrs);
    const c = addCar('police', A.x, A.z, 0);
    c.placeOnEdge(a, b, clearAt(a, b) + 2, lanes(a, b)[0]);
    c.driver = 'cop'; c.mode = 'chase'; c.siren = true; c.asleep = false; c.cops = S.stars <= 1 ? 1 : 2; c.spawned = true;
    return;
  }
}
S.dismount = (car) => {
  for (let i = 0; i < car.cops; i++) {
    const s = i === 0 ? -1 : 1;
    const x = car.x + car.rx * s * 1.8, z = car.z + car.rz * s * 1.8;
    if (!walkable(x, z)) continue;
    const cop = addPerson('cop', PIX.copOutfit(Math.floor(Math.random() * 1000)), x, z);
    cop.car = car;
  }
  car.cops = 0;
};

// --- crime and punishment ------------------------------------------------------------------------
/** anyone close enough to see it: people on foot, drivers, and (further off) cops; `r` is how far it carries */
function witness(x, z, except, r = 30) {
  for (const p of S.people) {
    if (p.dead || p === except || p === S.player || p.hidden) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < (p.kind === 'cop' ? Math.max(40, r) : r)) return true;
  }
  return S.cars.some((c) => !c.dead && !c.removed && c !== S.playerCar && (c.driver === 'cop' ? Math.hypot(c.x - x, c.z - z) < Math.max(40, r) : c.driver === 'ai' && Math.hypot(c.x - x, c.z - z) < r * 0.8));
}
function crime(pts, x, z, needWitness = true, except = null) {
  if (S.over) return;
  if (needWitness && !witness(x, z, except, typeof needWitness === 'number' ? needWitness : 30)) return;
  S.pts += pts;
  const s = STAR.filter((v) => S.pts >= v).length;
  if (s > S.stars) S.stars = s;
  if (S.stars > 0) { S.unseen = 0; S.lastSeen = { x, z }; }
}
S.copTarget = () => {
  const p = S.playerCar ?? S.player;
  if (S.unseen < 1) return { x: p.x, z: p.z, vx: p.vx, vz: p.vz, seen: true };
  return { x: S.lastSeen.x, z: S.lastSeen.z, vx: 0, vz: 0, seen: false };
};
S.arresting = (dt) => { S.arrest += dt * 0.4; };
function updateLaw(dt) {
  if (S.stars === 0) { S.arrest = 0; return; }
  const p = S.playerCar ?? S.player;
  let seen = false;
  for (const c of S.people) if (c.kind === 'cop' && !c.dead && Math.hypot(c.x - p.x, c.z - p.z) < 30 && clearLine(c.x, c.z, p.x, p.z)) { seen = true; break; }
  if (!seen) for (const c of S.cars) if (c.driver === 'cop' && !c.dead && Math.hypot(c.x - p.x, c.z - p.z) < 36 && clearLine(c.x, c.z, p.x, p.z)) { seen = true; break; }
  if (seen) { S.unseen = 0; S.lastSeen = { x: p.x, z: p.z }; }
  else S.unseen += dt;
  if (S.stars < 6 && S.unseen > 10 + S.stars * 4) {
    S.stars = 0; S.pts = 0;
    toast("You've lost the cops.");
    for (const c of S.cars) if (c.driver === 'cop') { c.mode = 'lane'; c.siren = false; c.reroad(); }
  }
  S.arrest = Math.max(0, S.arrest - dt * 0.25);
  if (S.arrest >= 1 && !S.over) gameOver('BUSTED');
}

S.onDeath = (p, byPlayer) => {
  if (p === S.player) { gameOver('WASTED'); return; }
  if (!byPlayer) return;
  if (p.kind === 'cop') crime(80, p.x, p.z, false);
  else crime(30, p.x, p.z, 45, p);
  scare(p.x, p.z, 25);
};
S.onPlayerHurt = () => { S.shake = Math.max(S.shake, 0.25); };
S.onRunOver = (p, car, dv) => {
  S.sound('thud', p.x, p.z);
  if (car === S.playerCar || p === S.player) S.shake = Math.max(S.shake, Math.min(0.45, 0.12 + dv * 0.02));
  if (car.driver !== 'player') return;
  if (p.kind === 'cop') crime(40, p.x, p.z, false);
  else crime(14, p.x, p.z, true, p);
  scare(p.x, p.z, 18);
};
let lastCopBump = 0;
S.onImpact = (car, other, dv) => {
  if (dv > 5) S.sound('crash', car.x, car.z);
  const mine = !!S.playerCar && (car === S.playerCar || other === S.playerCar);
  if (mine) S.shake = Math.max(S.shake, Math.min(0.6, dv * 0.04));
  if (S.playerCar && other === S.playerCar && car.driver === 'cop' && S.time - lastCopBump > 1.5) { lastCopBump = S.time; crime(14, car.x, car.z, false); }
  if (S.playerCar && other === S.playerCar && car.driver === 'ai' && dv > 6) crime(4, car.x, car.z);
  if (M.van && car === M.van && S.playerCar && other === S.playerCar && M.step === 4) {
    M.nerve -= dv * 6;
    S.hitmark = 0.2;
  }
};
S.onCarDead = (car) => {
  if (car.driver === 'ai' || car.driver === 'mission') bail(car);
  if (car.driver === 'cop' && car.cops) S.dismount(car);
  if (car.driver !== 'player') { car.driver = null; }
  if (car.lastHit === 'player' || car.lastHit === S.playerCar) crime(20, car.x, car.z);
};
function bail(car) {
  const x = car.x + car.rx * -2, z = car.z + car.rz * -2;
  if (!walkable(x, z)) return;
  const p = addPerson('ped', PIX.outfit(pedSeed++ % 96), x, z);
  p.scare(car.x, car.z, 9);
}
S.explode = (x, z, car) => {
  car.burn();
  PROPS.blastProps(x, z, 7);
  if (car.driver === 'player') { S.player.hurt(999, x, z, false); }
  car.driver = null;
  S.fx.boom(x, z);
  S.sound('boom', x, z);
  const d0 = Math.hypot(x - S.focus.x, z - S.focus.z);
  S.shake = Math.max(S.shake, clamp(1.2 - d0 / 40, 0, 1));
  for (const c of S.cars) {
    if (c === car || c.burnt || c.removed) continue;
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < 9) {
      c.wake();
      c.vx += ((c.x - x) / (d || 1)) * (9 - d) * 1.2;
      c.vz += ((c.z - z) / (d || 1)) * (9 - d) * 1.2;
      const side = Math.min(d, c.m.len / 2);
      c.damage((1 - d / 9) * 130, car.lastHit === 'player', c.x + ((x - c.x) / (d || 1)) * side, c.z + ((z - c.z) / (d || 1)) * side);
    }
  }
  for (const p of S.people) {
    if (p.dead || p.hidden) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < 7) p.hurt(220 * (1 - d / 7), x, z, car.lastHit === 'player' || car.lastHit === S.playerCar);
  }
  scare(x, z, 40);
};
function scare(x, z, r) {
  for (const p of S.people) if (p.kind === 'ped' && Math.hypot(p.x - x, p.z - z) < r) p.scare(x, z, rnd(6, 10));
}

// --- fighting ------------------------------------------------------------------------------------
function castRay(ox, oz, dx, dz, range, shooter) {
  let best = range, hit = null;
  const circleHit = (cx, cz, rr) => {
    const fx = cx - ox, fz = cz - oz, t = fx * dx + fz * dz;
    if (t < 0 || t > best) return -1;
    const d2 = fx * fx + fz * fz - t * t;
    if (d2 > rr * rr) return -1;
    return t - Math.sqrt(rr * rr - d2);
  };
  for (const p of S.people) {
    if (p === shooter || p.dead || p.hidden) continue;
    const t = circleHit(p.x, p.z, 0.45);
    if (t >= 0 && t < best) { best = t; hit = { p }; }
  }
  for (const c of S.cars) {
    if (c.removed || (shooter === S.player && c === S.playerCar) || (shooter.car && shooter.car === c && shooter.kind !== 'cop')) continue;
    if (Math.hypot(c.x - ox, c.z - oz) > range + 5) continue;
    for (const [cx, cz] of c.circles()) {
      const t = circleHit(cx, cz, c.rad);
      if (t >= 0 && t < best) { best = t; hit = { c }; }
    }
  }
  for (let s = 0.5; s < best; s += 0.5) {
    const x = ox + dx * s, z = oz + dz * s;
    const k = contacts(x, z, 0.05)[0];
    if (k) { best = s; hit = { wall: true, nx: k.nx, nz: k.nz, flat: k.c.t !== 1, sx: x + k.nx * (k.pen - 0.05), sz: z + k.nz * (k.pen - 0.05) }; break; }
  }
  return { t: best, hit };
}
S.shoot = (shooter, dx, dz, weapon) => {
  const w = WEAP[weapon];
  const ox = shooter.x + dx * 0.7, oz = shooter.z + dz * 0.7, oy = 1.15;
  const byPlayer = shooter === S.player;
  S.fx.flash(ox + dx * 0.3, 1.3, oz + dz * 0.3);
  S.sound(weapon, ox, oz);
  for (let i = 0; i < w.pellets; i++) {
    const cop = shooter.kind === 'cop';
    const a = Math.atan2(dx, dz) + (Math.random() - 0.5) * 2 * (cop ? 0.14 : w.spread);
    const ddx = Math.sin(a), ddz = Math.cos(a);
    const r = castRay(ox, oz, ddx, ddz, w.range, shooter);
    const hx = ox + ddx * r.t, hz = oz + ddz * r.t;
    S.fx.tracer(ox, oy, oz, hx, oy, hz);
    if (r.hit?.p) {
      r.hit.p.hurt(cop ? 11 : w.dmg, ox, oz, byPlayer);
      if (byPlayer) S.hitmark = 0.15;
    } else if (r.hit?.c) {
      const c = r.hit.c;
      c.damage(w.dmg * 0.5, byPlayer, hx, hz);
      S.fx.sparks(hx, 0.9, hz);
      if (c === S.playerCar && !byPlayer) S.player.hurt((cop ? 11 : w.dmg) * 0.3, ox, oz, false);
    } else if (r.hit?.wall) {
      S.fx.sparks(hx, oy, hz);
      if (r.hit.flat) PROPS.wallShot(r.hit.sx, oy, r.hit.sz, r.hit.nx, r.hit.nz);
    }
  }
  scare(ox, oz, 30);
  if (byPlayer) {
    S.shake = Math.max(S.shake, w.shake);
    if (S.time - S.crimeT > 2) { S.crimeT = S.time; crime(6, ox, oz, 45); } // gunfire carries
  }
};
function punch() {
  const p = S.player;
  p.punch = 0.18;
  const f = p.face;
  for (const o of S.people) {
    if (o === p || o.dead || o.hidden) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
    if (d > 1.6 || (dx * f.x + dz * f.z) / (d || 1) < 0.4) continue;
    S.sound('punch', o.x, o.z);
    if (o.kind === 'npc') { toast('"Hey! Watch it, kid."'); return; }
    o.x += (dx / d) * 0.6; o.z += (dz / d) * 0.6;
    o.down = 0.5;
    o.hurt(20, p.x, p.z, true);
    if (o.kind === 'cop') { o.hostile = true; crime(40, o.x, o.z, false); }
    else crime(12, o.x, o.z, true, o);
    scare(o.x, o.z, 12);
    return;
  }
}

// --- the player ----------------------------------------------------------------------------------
function enterExit() {
  if (S.over) return;
  const p = S.player;
  if (S.playerCar) {
    const v = S.playerCar;
    if (v === S.plane) {
      if (v.alt > 0.1 || v.speed > 3) { toast('Land and slow down first.'); return; }
      for (let r = 2; r <= 16; r += 1) for (let a = 0; a < 24; a++) {
        const x = v.x + Math.cos((a / 24) * Math.PI * 2) * r, z = v.z + Math.sin((a / 24) * Math.PI * 2) * r;
        if (walkable(x, z) && !contacts(x, z, 0.4).length) { leave(x, z); return; }
      }
      toast("Too far to swim. Taxi to the pier first.");
      return;
    }
    for (const [sx, sz] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) {
      const off = sz ? v.m.len / 2 + 1 : 2.1;
      const x = v.x + v.rx * sx * off + v.fx * -sz * off, z = v.z + v.rz * sx * off + v.fz * -sz * off;
      if (walkable(x, z) && !contacts(x, z, 0.4).length) { leave(x, z); return; }
    }
    return;
  }
  const pl = S.plane;
  if (pl && Math.hypot(pl.x - p.x, pl.z - p.z) < 7.5 && pl.alt < 0.1) {
    S.playerCar = pl; pl.driver = 'player'; p.hide(true);
    toast('Seaplane — W/S throttle, A/D steer. Speed up to take off.');
    return;
  }
  let best = null, bd = 3.4;
  for (const c of S.cars) {
    if (c.removed || c.burnt || c.sink > 0) continue;
    for (const [cx, cz] of c.circles()) {
      const d = Math.hypot(cx - p.x, cz - p.z) - c.rad;
      if (d < bd) { bd = d; best = c; }
    }
  }
  if (!best) return;
  const c = best;
  if (c.driver === 'ai' || c.driver === 'mission') { bail(c); crime(15, c.x, c.z); }
  else if (c.driver === 'cop') { if (c.cops) S.dismount(c); crime(40, c.x, c.z, false); }
  else if (c.model === 'police') crime(25, c.x, c.z);
  else if (!c.owned) { crime(8, c.x, c.z); c.owned = true; }
  if (c === M.van && M.step === 4) { M.nerve = 0; }
  c.driver = 'player'; c.mode = ''; c.siren = false; c.wake();
  S.playerCar = c;
  p.hide(true);
  toast(MODEL_NAMES[c.model], 2);
}
function leave(x, z) {
  const v = S.playerCar;
  v.driver = null;
  if (v.th !== undefined) { v.th = 0; v.st = 0; v.hb = false; }
  S.playerCar = null;
  const p = S.player;
  p.x = x; p.z = z;
  p.hide(false);
}

function updatePlayer(dt) {
  const p = S.player;
  if (S.over || p.dead) { p.mx = p.mz = 0; return; }
  const up = keys.KeyW || keys.ArrowUp, dn = keys.KeyS || keys.ArrowDown, lf = keys.KeyA || keys.ArrowLeft, rt2 = keys.KeyD || keys.ArrowRight;
  const v = S.playerCar;
  const stick = applyTouch();
  if (v) {
    p.x = v.x; p.z = v.z;
    let th = (up ? 1 : 0) - (dn ? 1 : 0), st = (rt2 ? 1 : 0) - (lf ? 1 : 0);
    if (stick && stick.m > 0.2) {
      // point where you want to go: steer towards it, and back up if it's behind you
      const wx = rightG.x * stick.x - fwdG.x * stick.y, wz = rightG.z * stick.x - fwdG.z * stick.y;
      const fx = v.fx, fz = v.fz, rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
      let a = Math.atan2(wx * rx + wz * rz, wx * fx + wz * fz);
      // almost straight behind: commit to one way round instead of flicking between full lock left and right
      if (Math.abs(a) > 2.5 && touch.turn) a = touch.turn * Math.abs(a); else touch.turn = Math.sign(a) || 1;
      if (v !== S.plane && Math.abs(a) > 2.2 && Math.abs(v.speed ?? 0) < 6) { th = -stick.m; st = clamp(-Math.sign(a) * (Math.PI - Math.abs(a)) * 2, -1, 1); }
      else { th = stick.m * (Math.abs(a) > 1.6 && v !== S.plane ? 0.4 : 1); st = clamp(a * 2, -1, 1); }
    }
    if (v === S.plane) v.step(dt, th, st);
    else {
      v.th = th; v.st = st; v.hb = !!keys.Space;
      if (th || st) v.wake();
      if (!walkable(v.x, v.z) && v.sink === 0) {
        v.sink = 0.01;
        toast('Into the drink! You swim back to shore.');
        const back = v.lastLand ?? { x: S.focus.x, z: S.focus.z };
        setTimeout(() => { if (S.playerCar === v) leave(back.x, back.z); }, 1200);
      } else if (walkable(v.x, v.z)) v.lastLand = { x: v.x - v.vx * 0.3, z: v.z - v.vz * 0.3 };
    }
    p.aim = null;
    return;
  }
  let ix = (rt2 ? 1 : 0) - (lf ? 1 : 0), iy = (dn ? 1 : 0) - (up ? 1 : 0);
  const pushed = stick && stick.m > 0.15;
  if (pushed) { ix = stick.x; iy = stick.y; }
  let mx = rightG.x * ix - fwdG.x * iy, mz = rightG.z * ix - fwdG.z * iy;
  const l = Math.hypot(mx, mz);
  if (l > 0) { mx /= l; mz /= l; }
  p.mx = mx; p.mz = mz;
  // a stick pushed all the way runs
  p.speed = keys.ShiftLeft || keys.ShiftRight || (pushed && stick.m > 0.92) ? 5.8 : pushed ? 1.6 + 1.8 * Math.min(1, stick.m / 0.7) : 3.4;
  const mw = mouseWorld();
  let ax = mw.x - p.x, az = mw.z - p.z;
  if (touch.on && !touch.aim) { ax = p.face.x; az = p.face.z; }
  const al = Math.hypot(ax, az) || 1;
  ax /= al; az /= al;
  p.weapon = S.weapon;
  p.aim = S.weapon !== 'fist' && !S.wheel ? { x: ax, z: az } : null;
  if (touch.on && !touch.aim) p.aim = null; // gun down: face the way you walk
  S.cd -= dt;
  if (mouse.down && S.cd <= 0 && !S.wheel && !M.lines.length) {
    if (S.weapon === 'fist') { p.face = { x: ax, z: az }; punch(); S.cd = WEAP.fist.rate; }
    else if (S.ammo[S.weapon] > 0) {
      S.ammo[S.weapon]--;
      S.shoot(p, ax, az, S.weapon);
      S.cd = WEAP[S.weapon].rate;
      if (S.ammo[S.weapon] <= 0) { S.weapon = 'fist'; toast('Out of ammo.'); }
    }
  }
  // pickups
  for (const k of S.pickups) {
    if (k.gone > 0) continue;
    if (Math.hypot(k.x - p.x, k.z - p.z) < 1.4) {
      if (k.kind === 'health') { if (p.hp >= 100) continue; p.hp = 100; toast('Patched up.'); }
      else {
        S.ammo[k.kind] = (S.ammo[k.kind] || 0) + WEAP[k.kind].ammo;
        if (S.weapon === 'fist') S.weapon = k.kind;
        toast(`${WEAP[k.kind].name} — Tab for the weapon wheel, or 1–4.`);
      }
      k.gone = 60;
      k.s.visible = false;
      S.sound('pickup');
    }
  }
}

function gameOver(text) {
  S.over = { text, t: 4 };
  S.sound('boom');
  if (M.cur !== null) failMission(text === 'BUSTED' ? 'You got busted.' : 'You got wasted.');
}
function respawn() {
  const busted = S.over.text === 'BUSTED';
  S.over = null;
  if (S.playerCar) leave(S.player.x, S.player.z);
  const at = busted ? W.places.police : W.places['KEY MEDICAL'];
  const p = S.player;
  p.dead = false; p.hp = 100; p.x = at.x; p.z = at.z - (busted ? 2 : 2); p.hide(false); p.proxy.visible = true;
  const fee = Math.min(S.money, busted ? 150 : 100);
  S.money -= fee;
  if (busted) { for (const w of ['pistol', 'smg', 'shotgun']) S.ammo[w] = 0; S.weapon = 'fist'; }
  toast(busted ? `Bail cost you $${fee}, and they kept your guns.` : `The hospital bill came to $${fee}.`, 5);
  S.stars = 0; S.pts = 0; S.arrest = 0;
  for (const c of S.people) if (c.kind === 'cop' && !c.dead) c.remove();
  S.people = S.people.filter((c) => !c.removed);
  for (const c of S.cars) if (c.driver === 'cop') c.remove();
  S.cars = S.cars.filter((c) => !c.removed);
  S.focus = { x: p.x, z: p.z };
}

// --- missions ------------------------------------------------------------------------------------
const M = { done: 0, cur: null, step: 0, lines: [], lineT: 0, after: null, nerve: 100, van: null, wendell: null, hasPkg: false, pkg: null, objective: '', marker: null, cool: 0 };
S.M = M;
const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 30, 8, 1, true), beaconMat);
beacon.renderOrder = 4;
const ring = new THREE.Mesh(new THREE.RingGeometry(8, 10, 24), new THREE.MeshBasicMaterial({ color: 0xff4040 }));
ring.rotation.x = -Math.PI / 2;
// where the crate would land if dropped right now
const aimRing = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.3, 20), new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.85, depthWrite: false }));
aimRing.rotation.x = -Math.PI / 2; aimRing.visible = false; aimRing.renderOrder = 5;
const crate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 1.2).translate(0, 0.5, 0), new THREE.MeshToonMaterial({ color: 0xc89a5a }));
crate.castShadow = true;
function marker(x, z) {
  M.marker = x === null ? null : { x, z };
  beacon.visible = M.marker !== null;
  if (M.marker) beacon.position.set(x, 15, z);
}
function say(lines, after) { M.lines = lines.slice(); M.lineT = 0; M.after = after; }
function nextLine() {
  if (!M.lines.length || M.lineT < 0.25) return;
  M.lines.shift();
  M.lineT = 0;
  if (!M.lines.length && M.after) { const f = M.after; M.after = null; f(); }
}
const DALE = 'Dale', WEN = 'Wendell';
function startMission(i) {
  M.cur = i; M.step = 0;
  if (i === 0) {
    say([
      [DALE, "Kid! Just who I wanted. You know Wendell? Trailer park, west end, sells ice cream out of a van."],
      [DALE, "He's three months behind on his lot rent, and that lot is mine. Go knock on his door."],
      [DALE, 'Be polite. Then, if that doesn\'t work, be less polite.'],
    ], () => { M.step = 1; });
  } else {
    say([
      [DALE, 'Got a little delivery for you. There\'s a crate of, uh, powdered sugar up at Gully\'s Boat Yard.'],
      [DALE, 'Take it out to my seaplane at the end of the pier and fly it to the sandbar east of the island.'],
      [DALE, "Drop it on the marker from the air. Buyers'll grab it. Don't ask what they're baking."],
    ], () => { M.step = 1; crate.visible = true; });
  }
}
function passMission(cash) {
  S.money += cash;
  M.done++;
  M.cur = null;
  marker(null);
  S.over = null;
  S.banner = { text: 'MISSION PASSED', sub: `+$${cash}`, t: 4 };
  S.sound('pass');
  if (M.done >= 2) setTimeout(() => toast("That's all Dale's got for now. The island's yours.", 6), 4500);
}
function failMission(why) {
  if (M.van && M.van.driver === 'mission') { M.van.driver = 'ai'; M.van.mode = 'lane'; }
  if (M.wendell) { M.wendell.remove(); M.wendell = null; }
  M.van = null; M.cur = null; M.lines = []; M.hasPkg = false; crate.visible = false; ring.visible = false; aimRing.visible = false;
  marker(null);
  M.cool = 6;
  S.banner = { text: 'MISSION FAILED', sub: why, t: 4 };
}
function updateMission(dt) {
  M.lineT += dt;
  if (M.lines.length && M.lineT > 6) nextLine();
  M.cool -= dt;
  const p = S.player, onFoot = !S.playerCar;
  const near = (q, r) => Math.hypot(p.x - q.x, p.z - q.z) < r;
  if (M.cur === null) {
    M.objective = '';
    if (M.done < 2 && M.cool <= 0) {
      marker(W.places.dale.x, W.places.dale.z);
      if (onFoot && near(W.places.dale, 2.6) && !S.over && S.stars === 0) startMission(M.done);
      else if (onFoot && near(W.places.dale, 2.6) && S.stars > 0 && !M.warned) { M.warned = true; toast('"Lose the cops first, kid."'); }
      if (!near(W.places.dale, 4)) M.warned = false;
    } else marker(null);
    return;
  }
  if (M.cur === 0) {
    const door = W.places.wendell;
    if (M.step === 1) {
      M.objective = "Knock on Wendell's door at the Palms Trailer Park.";
      marker(door.x, door.z);
      if (onFoot && near(door, 2)) {
        M.step = 2;
        marker(null);
        M.wendell = addPerson('npc', PIX.WENDELL, door.x, door.z + 0.6);
        M.wendell.face = { x: 0, z: 1 };
        M.van = S.cars.find((c) => c.model === 'van' && !c.burnt) ?? addCar('van', W.places.van.x, W.places.van.z, W.places.van.yaw);
        say([[WEN, 'Rent? Ha. Right. Rent. Totally have it. Just... hold that thought!']], () => { M.step = 3; M.t = 0; });
      }
    } else if (M.step === 3) {
      M.t += dt;
      M.objective = 'Wendell is making a run for it!';
      const w = M.wendell, v = M.van;
      w.kind = 'npc';
      const dx = v.x - w.x, dz = v.z - w.z, d = Math.hypot(dx, dz);
      w.x += (dx / d) * 5 * dt; w.z += (dz / d) * 5 * dt; w.face = { x: dx / d, z: dz / d }; w.anim += dt * 9;
      if (d < 2.4 || M.t > 4) {
        w.remove(); M.wendell = null;
        v.driver = 'mission'; v.mode = 'flee'; v.asleep = false; v.reroad();
        v.path.unshift([v.x, 9 + TW(v.x)], [v.x, 3 + TW(v.x)]); v.pv.unshift(8, 8);
        M.nerve = 100; M.step = 4;
      }
    } else if (M.step === 4) {
      const v = M.van;
      M.objective = "Ram Wendell's ice cream van until he gives up.";
      marker(v.x, v.z);
      if (v.burnt || v.dead) { failMission("You wrecked Frosty's van. Dale wanted rent, not a fireball."); return; }
      if (Math.hypot(v.x - p.x, v.z - p.z) > 260) { failMission('Wendell got away.'); return; }
      if (M.nerve <= 0) {
        v.mode = 'stop';
        M.step = 5;
        say([[WEN, "Okay! OKAY! I give up! Here — six hundred bucks. It's all I've got!"], [WEN, "Tell Dale the van's paid off, at least. Please stop hitting it."]], () => { M.step = 6; });
      }
    } else if (M.step === 6) {
      M.objective = "Take the rent back to Dale at Pruitt's Bait & Tackle.";
      marker(W.places.dale.x, W.places.dale.z);
      if (near(W.places.dale, onFoot ? 2.6 : 7)) {
        M.step = 7;
        if (M.van && M.van.driver === 'mission') { M.van.driver = null; }
        say([[DALE, 'Every cent? Ha! Wendell owes you an ice cream.'], [DALE, "Keep the change, kid. Come back when you're ready for real work."]], () => passMission(600));
      }
    }
  } else if (M.cur === 1) {
    const cp = W.places.crate;
    if (M.step === 1) {
      M.objective = "Pick up the crate at Gully's Boat Yard.";
      marker(cp.x, cp.z);
      crate.position.set(cp.x, 0, cp.z);
      if (onFoot && near(cp, 2)) { M.hasPkg = true; crate.visible = false; M.step = 2; toast('Got the crate.'); S.sound('pickup'); }
    } else if (M.step === 2) {
      M.objective = 'Take the crate to the seaplane at the end of the pier.';
      marker(S.plane.x, S.plane.z);
      if (S.playerCar === S.plane) { M.step = 3; ring.visible = true; ring.position.set(W.places.drop.x, 0.1, W.places.drop.z); }
    } else if (M.step === 3) {
      M.objective = M.pkg ? 'Watch it fall...' : 'Fly east to the sandbar. Drop the crate on the marker with Space.';
      marker(W.places.drop.x, W.places.drop.z);
      if (M.pkg) {
        const k = M.pkg;
        k.vy -= 9.8 * dt;
        k.x += k.vx * dt; k.z += k.vz * dt; k.y += k.vy * dt;
        crate.position.set(k.x, k.y, k.z);
        crate.rotation.y += dt * 2;
        if (k.y <= 0) {
          const d = Math.hypot(k.x - W.places.drop.x, k.z - W.places.drop.z);
          M.pkg = null;
          S.fx.sparks(k.x, 0.5, k.z, [0.9, 0.85, 0.6]);
          if (d < 10) { crate.position.y = 0; M.step = 4; ring.visible = false; say([[DALE, '(radio) Right on the money! The buyers are cheering. Well, one of them is.'], [DALE, "(radio) Bring my plane back in one piece. Or don't. Insurance is a beautiful thing."]], () => passMission(1500)); }
          else { crate.visible = false; M.hasPkg = true; toast(`Missed by ${Math.round(d)} m. Dale packed a spare — go round again.`, 4); }
        }
      }
      if (S.playerCar !== S.plane && !M.pkg && M.step === 3) M.objective = 'Get back in the seaplane.';
      const pl = S.plane, aim = M.step === 3 && M.hasPkg && !M.pkg && S.playerCar === pl && pl.alt >= 5;
      aimRing.visible = aim;
      if (aim) {
        const tf = Math.sqrt((2 * pl.alt) / 9.8), ax = pl.x + pl.vx * 0.85 * tf, az = pl.z + pl.vz * 0.85 * tf;
        aimRing.position.set(ax, 0.15, az);
        const onIt = Math.hypot(ax - W.places.drop.x, az - W.places.drop.z) < 9;
        aimRing.material.color.setHex(onIt ? 0x5dff6a : 0xffe14a);
        if (onIt) M.objective = 'On target — drop it! (Space)';
      }
    }
  }
}
function dropCrate() {
  if (M.cur !== 1 || M.step !== 3 || !M.hasPkg || S.playerCar !== S.plane || M.pkg) return;
  const pl = S.plane;
  if (pl.alt < 5) { toast('Get some height first.'); return; }
  M.hasPkg = false;
  M.pkg = { x: pl.x, y: pl.alt, z: pl.z, vx: pl.vx * 0.85, vy: 0, vz: pl.vz * 0.85 };
  crate.visible = true;
}
S.planeCrash = (pl) => {
  S.fx.boom(pl.x, pl.z);
  S.sound('boom', pl.x, pl.z);
  pl.crashed = true;
  pl.group.visible = false;
  if (S.playerCar === pl) { S.player.hurt(999, pl.x, pl.z, false); }
};

// --- the world ticking ---------------------------------------------------------------------------
function collideCars(dt) {
  const cars = S.cars;
  for (const c of cars) {
    if (c.removed || c.asleep || c.sink > 0) continue;
    for (const [cx, cz] of c.circles()) {
      for (const k of contacts(cx, cz, c.rad)) {
        if (k.c.prop) {
          // street furniture gives way if hit hard enough: the car keeps most of its speed
          const vin = -(c.vx * k.nx + c.vz * k.nz);
          if (vin > 0 && PROPS.hitProp(k.c.prop, c.vx, c.vz, vin)) {
            const keep = k.c.prop.k.keep;
            c.vx *= keep; c.vz *= keep;
            c.dent?.(cx - k.nx * c.rad, cz - k.nz * c.rad, Math.min(0.3, vin * (1 - keep) * 0.05), 0.7);
            if (c === S.playerCar) S.shake = Math.max(S.shake, (1 - keep) * 0.9);
            continue;
          }
        }
        c.x += k.nx * k.pen; c.z += k.nz * k.pen;
        const rx = cx - c.x, rz = cz - c.z;
        const vcx = c.vx + c.w * rz, vcz = c.vz - c.w * rx;
        const vn = vcx * k.nx + vcz * k.nz;
        if (vn >= 0) continue;
        if (k.c.tall && -vn > (c._wv ?? 0)) { c._wv = -vn; c._wall = [cx - k.nx * c.rad, cz - k.nz * c.rad, k.nx, k.nz, k.c.col]; }
        const cr = rz * k.nx - rx * k.nz;
        const j = (-(1.25) * vn) / (1 / c.mass + (cr * cr) / c.I);
        c.vx += (j * k.nx) / c.mass; c.vz += (j * k.nz) / c.mass; c.w += (cr * j) / c.I;
        const tx = -k.nz, tz = k.nx, vt = c.vx * tx + c.vz * tz;
        c.vx -= tx * vt * 0.15; c.vz -= tz * vt * 0.15;
        if (-vn > (c._imp ?? 0)) { c._imp = -vn; c._io = null; c._px = cx - k.nx * c.rad; c._pz = cz - k.nz * c.rad; }
      }
    }
  }
  for (let i = 0; i < cars.length; i++) {
    const A = cars[i];
    if (A.removed || A.sink > 0) continue;
    for (let j = i + 1; j < cars.length; j++) {
      const B = cars[j];
      if (B.removed || B.sink > 0 || (A.asleep && B.asleep)) continue;
      const lim = (A.m.len + B.m.len) / 2 + 0.5;
      if (Math.abs(A.x - B.x) > lim || Math.abs(A.z - B.z) > lim) continue;
      for (const [ax, az] of A.circles()) for (const [bx, bz] of B.circles()) {
        const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), rr = A.rad + B.rad;
        if (d >= rr || d < 1e-6) continue;
        const nx = dx / d, nz = dz / d, pen = rr - d, tot = A.mass + B.mass;
        A.x += nx * pen * (B.mass / tot); A.z += nz * pen * (B.mass / tot);
        B.x -= nx * pen * (A.mass / tot); B.z -= nz * pen * (A.mass / tot);
        const rax = ax - A.x, raz = az - A.z, rbx = bx - B.x, rbz = bz - B.z;
        const vax = A.vx + A.w * raz, vaz = A.vz - A.w * rax, vbx = B.vx + B.w * rbz, vbz = B.vz - B.w * rbx;
        const vn = (vax - vbx) * nx + (vaz - vbz) * nz;
        if (vn >= 0) continue;
        const ca = raz * nx - rax * nz, cb = rbz * nx - rbx * nz;
        const jj = (-(1.3) * vn) / (1 / A.mass + 1 / B.mass + (ca * ca) / A.I + (cb * cb) / B.I);
        A.wake(); B.wake();
        A.vx += (jj * nx) / A.mass; A.vz += (jj * nz) / A.mass; A.w += (ca * jj) / A.I;
        B.vx -= (jj * nx) / B.mass; B.vz -= (jj * nz) / B.mass; B.w -= (cb * jj) / B.I;
        const mx2 = (ax + bx) / 2, mz2 = (az + bz) / 2;
        if (-vn > (A._imp ?? 0)) { A._imp = -vn; A._io = B; A._px = mx2; A._pz = mz2; }
        if (-vn > (B._imp ?? 0)) { B._imp = -vn; B._io = A; B._px = mx2; B._pz = mz2; }
      }
    }
  }
  for (const c of cars) if (c._imp) { const v = c._imp, o = c._io; c._imp = 0; c._io = null; c.impact(v, o, c._px, c._pz); }
  for (const c of cars) if (c._wall) { const [x, z, nx, nz, wc] = c._wall; PROPS.wallCrash(x, z, nx, nz, c._wv, wc); c._wall = null; c._wv = 0; }
}

let mgrT = 0;
function manage(dt) {
  mgrT -= dt;
  if (mgrT > 0) return;
  mgrT = 0.5;
  const f = S.focus;
  const traffic = S.cars.filter((c) => c.driver === 'ai' && !c.removed).length;
  // as many cars as the roads nearby can carry: busy in town, a few out on the country roads
  let roadLen = 0;
  for (const e of nearEdges()) { const A = W.nodes[e.a], B = W.nodes[e.b]; roadLen += Math.hypot(B.x - A.x, B.z - A.z) * (e.k === 'hw' ? 1.6 : e.k === 'dt' ? 0.5 : 1); }
  const want = Math.round(clamp(roadLen / 70, 4, 24));
  for (let i = traffic; i < want; i += 4) spawnTraffic();
  const peds = S.people.filter((p) => p.kind === 'ped' && !p.dead).length;
  // as many people as the paths nearby can hold: a crowd in town, a handful at a pier
  let walkPts = 0;
  for (const L of W.loops) for (const p of L.pts) if (Math.abs(p[0] - f.x) < 110 && Math.abs(p[1] - f.z) < 110) walkPts++;
  const pedWant = Math.min(42, Math.round(walkPts * 0.3));
  for (let i = peds; i < pedWant; i += 6) spawnPed();
  if (S.stars > 0) {
    const want = [0, 1, 1, 2, 3, 4, 5][S.stars];
    const active = S.cars.filter((c) => c.driver === 'cop' && !c.dead && !c.removed).length;
    if (active < want) spawnPolice();
  }
  for (const c of S.cars) {
    if (c === S.playerCar || c === M.van || c === S.plane || c.removed) continue;
    const d = Math.hypot(c.x - f.x, c.z - f.z);
    const temp = c.driver === 'ai' || c.driver === 'cop' || c.spawned || c.burnt || c.sink > 0;
    if (temp && d > 200) { c.remove(); continue; }
    if ((c.burnt || c.sink > 2) && d > 70 && !onScreen(c.x, c.z)) c.remove();
    if (c.driver === 'cop' && S.stars === 0 && d > 90 && !onScreen(c.x, c.z)) c.remove();
    if (!c.driver && c.spawned === undefined && c.parked === undefined) c.spawned = true;
  }
  S.cars = S.cars.filter((c) => !c.removed);
  for (const p of S.people) {
    if (p === S.player || p.kind === 'npc') continue;
    const d = Math.hypot(p.x - f.x, p.z - f.z);
    if (d > 130 || (p.dead && S.time > p.removeAt && !onScreen(p.x, p.z)) || (p.kind === 'cop' && S.stars === 0 && d > 50 && !onScreen(p.x, p.z))) p.remove();
  }
  S.people = S.people.filter((p) => !p.removed);
  for (const c of S.cars) if (c.driver === 'cop' && c.mode === 'stop' && (S.playerCar || Math.hypot(c.x - S.player.x, c.z - S.player.z) > 24) && S.stars > 0) c.mode = 'chase';
}

// walk into a shop and its roof and camera-side walls come away
function updateRooms() {
  const p = S.playerCar ? null : S.player;
  for (const R of W.interiors) {
    const pz = p ? p.z - TW(p.x) : 0;
    const inn = !!p && !p.dead && p.x > R.x0 && p.x < R.x1 && pz > R.z0 && pz < R.z1;
    if (inn !== R.open) { R.open = inn; for (const m of R.meshes) m.visible = !inn; if (inn && R.name) toast(R.name, 2); }
  }
  const R = W.interiors.find((q) => q.open);
  if (R) { roomLight.position.set(R.light.x, R.light.y, R.light.z); roomLight.distance = R.light.r; roomLight.intensity = 5 + 14 * (S.dusk ?? 0); }
  else roomLight.intensity = 0;
}
function updateDebris(dt) {
  S.debris = S.debris.filter((d) => {
    d.life -= dt;
    if (d.life <= 0) { S.scene.remove(d.mesh); return false; }
    d.vy -= 14 * dt;
    d.mesh.position.x += d.vx * dt; d.mesh.position.y += d.vy * dt; d.mesh.position.z += d.vz * dt;
    if (d.mesh.position.y < 0.1) { d.mesh.position.y = 0.1; d.vy = Math.abs(d.vy) * 0.3; d.vx *= 0.6; d.vz *= 0.6; d.spin *= 0.6; }
    d.mesh.rotation.y += d.spin * dt;
    d.mesh.rotation.x += d.spin * 0.5 * dt;
    return true;
  });
}

// --- light: a twenty-minute day ------------------------------------------------------------------
const C3 = (h) => new THREE.Color(h);
// Move the shadow camera only in whole shadow-map texels, so shadow edges don't crawl as you move.
const _m4 = new THREE.Matrix4(), _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3(), _c = new THREE.Vector3();
function placeSun(d) {
  _m4.lookAt(d, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
  _m4.extractBasis(_ax, _ay, _az);
  const tex = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;
  _c.set(S.focus.x, 0, S.focus.z);
  const px = Math.round(_c.dot(_ax) / tex) * tex, py = Math.round(_c.dot(_ay) / tex) * tex, pz = _c.dot(_az);
  _c.set(0, 0, 0).addScaledVector(_ax, px).addScaledVector(_ay, py).addScaledVector(_az, pz);
  sun.target.position.copy(_c);
  sun.position.copy(_c).addScaledVector(d, 120);
  S.sunYaw = Math.atan2(d.x, d.z);
  for (const m of casters) m.rotation.y = S.sunYaw;
}
const _signCol = new THREE.Color(), _white = new THREE.Color(1, 1, 1);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function updateSky(dt) {
  S.hour = (S.hour + (dt * 24) / 1200 * (keys.KeyT ? 60 : 1)) % 24;
  const h = S.hour, e = Math.sin(((h - 6) / 12) * Math.PI);
  const day = sm(-0.1, 0.2, e), gold = sm(0.45, 0.06, e) * day;
  // the sun stays fairly low all day, so shadows are always long enough to read
  // The sun moves in quarter-hour steps (about 12 s of play). Moving it every frame makes every
  // shadow edge re-rasterise and crawl; a step now and then is much calmer.
  const hs = Math.floor(h * 4) / 4, es = Math.sin(((hs - 6) / 12) * Math.PI);
  const a = ((hs - 6) / 12) * Math.PI, el = lerp(0.42, 0.95, clamp(es, 0, 1));
  let d = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), -Math.sin(a) * Math.cos(el) - 0.35).normalize();
  if (day < 0.5) d = new THREE.Vector3(-0.35, 1, -0.45).normalize();
  placeSun(d);
  const sunCol = C3(0xffffff).lerp(C3(0xffa070), gold);
  sun.color.copy(day > 0.02 ? sunCol : C3(0x7a8cff));
  sun.intensity = day > 0.02 ? 3.1 * day : 0;
  if (day < 0.5) { sun.color.copy(C3(0x8090ff)); sun.intensity = lerp(0.7, 0, day * 2); }
  amb.color.copy(C3(0x7c68c8).lerp(C3(0xb070a8), gold).lerp(C3(0x3a3f88), 1 - day));
  amb.intensity = lerp(1.15, 1.35, day);
  S.tint.copy(C3(0xffffff).lerp(C3(0xffd9c8), gold).lerp(C3(0x6670b0), 1 - day));
  for (const m of W.tint) m.color.copy(S.tint);
  // one darkness value drives the street lamps, lit windows and headlights, so they all come on together
  const dusk = sm(0.15, -0.05, e);
  S.night = dusk > 0.25;
  W.windowMat.emissive.setHex(S.night ? 0xb88a40 : 0x000000);
  W.poolMat.opacity = dusk;
  S.dusk = dusk;
  if (W.roomGlowMat) W.roomGlowMat.opacity = 0.15 + 0.55 * dusk;
  // shop signs are lit: they hold their colour after dark instead of sinking into the night tint
  _signCol.copy(S.tint).lerp(_white, 0.8 * dusk);
  for (const m of W.signs) m.color.copy(_signCol);
  scene.background.copy(C3(0x30b4b0).multiply(new THREE.Color(lerp(0.35, 1, day), lerp(0.4, 1, day), lerp(0.6, 1, day))));
}

// --- camera --------------------------------------------------------------------------------------
const _p = new THREE.Vector3();
function updateCamera(dt) {
  const v = S.playerCar;
  let tx, tz, ty = 0;
  if (v) {
    // look a little ahead; in the air the camera rises with the plane so it stays in the middle of the screen
    const lead = v === S.plane ? 0.4 : 0.55;
    tx = v.x + (v.vx || 0) * lead; tz = v.z + (v.vz || 0) * lead;
    if (v === S.plane) ty = v.alt + 0.8;
  } else { tx = S.player.x; tz = S.player.z; }
  const k = 1 - Math.exp(-5 * dt);
  S.focus.x += (tx - S.focus.x) * k;
  S.focus.z += (tz - S.focus.z) * k;
  S.focusY = (S.focusY ?? 0) + (ty - (S.focusY ?? 0)) * k;
  let sx = 0, sy = 0;
  if (S.shake > 0) { sx = rnd(-1, 1) * S.shake; sy = rnd(-1, 1) * S.shake; S.shake = Math.max(0, S.shake - dt * 2.2); }
  _p.set(S.focus.x, S.focusY, S.focus.z).addScaledVector(camBack, 160).addScaledVector(camRight, sx).addScaledVector(camUp, sy);
  const a = _p.dot(camRight), b = _p.dot(camUp), c = _p.dot(camBack);
  const sa = Math.round(a / T) * T, sb = Math.round(b / T) * T;
  cam.position.set(0, 0, 0).addScaledVector(camRight, sa).addScaledVector(camUp, sb).addScaledVector(camBack, c);
  const fa = (a - sa) / T, fb = (b - sb) / T;
  view.style.transform = `translate(${(-PX - fa * PX).toFixed(2)}px, ${(-PX + fb * PX).toFixed(2)}px)`;
}

// --- the see-through window --------------------------------------------------------------------
// Rays go from a few points on the player toward the camera; if one hits a building box or the leafy
// part of a tree sprite, the player is hidden and the hex window opens.
function rayBox(o, d, x0, y0, z0, x1, y1, z1) {
  let t0 = 0, t1 = 60;
  for (const [oo, dd, a, b] of [[o.x, d.x, x0, x1], [o.y, d.y, y0, y1], [o.z, d.z, z0, z1]]) {
    if (Math.abs(dd) < 1e-6) { if (oo < a || oo > b) return false; continue; }
    let ta = (a - oo) / dd, tb = (b - oo) / dd;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}
const _sp = new THREE.Vector3();
function hiddenFromCamera(x, z, inCar) {
  const hb = Math.hypot(camBack.x, camBack.z), bx = camBack.x / hb, bz = camBack.z / hb;
  const lat = inCar ? 1.1 : 0.45, ys = inCar ? [0.5, 1.3] : [0.35, 1.0, 1.7];
  const pts = [];
  for (const y of ys) for (const l of [-lat, 0, lat]) pts.push(new THREE.Vector3(x + rightG.x * l, y, z + rightG.z * l));
  for (const c of query(x + bx * 9, z + bz * 9, 14)) {
    if (c.room?.open) continue;
    if (c.t === 0 && c.tall) {
      for (const o of pts) if (rayBox(o, camBack, c.x0, 0, c.z0, c.x1, c.h ?? 6, c.z1)) return true;
    } else if (c.t === 2 && c.tall) {
      // a turned building: test the ray in the building's own frame
      const d = { x: camBack.x * c.cs - camBack.z * c.sn, y: camBack.y, z: camBack.x * c.sn + camBack.z * c.cs };
      for (const o of pts) {
        const ox = o.x - c.cx, oz = o.z - c.cz;
        if (rayBox({ x: ox * c.cs - oz * c.sn, y: o.y, z: ox * c.sn + oz * c.cs }, d, -c.hx, 0, -c.hz, c.hx, c.h ?? 6, c.hz)) return true;
      }
    } else if (c.t === 1 && c.spr) {
      _sp.set(c.x, 0, c.z);
      const Xt = _sp.dot(camRight), Yt = _sp.dot(camUp), Dt = _sp.dot(camBack);
      const [w, h] = c.spr;
      for (const o of pts) {
        if (Dt < o.dot(camBack) + 0.3) continue;
        const X = o.dot(camRight) - Xt, Y = o.dot(camUp) - Yt;
        if (Math.abs(X) < w * 0.42 && Y > h * 0.3 && Y < h * 0.95) return true;
      }
    }
  }
  return false;
}
const _hv = new THREE.Vector3();
function updateHex(dt) {
  const v = S.playerCar, p = v ?? S.player;
  const inCar = !!v && v !== S.plane;
  const want = !S.player.dead && (v !== S.plane) && hiddenFromCamera(p.x, p.z, inCar);
  const R = ((inCar ? 34 : 24) * 0.1) / T; // in render-target pixels
  S.hexR = (S.hexR ?? 0) + ((want ? R : 0) - (S.hexR ?? 0)) * Math.min(1, dt * 12);
  HEX.r.value = S.hexR < 1 ? 0 : Math.round(S.hexR);
  cam.updateMatrixWorld();
  _hv.set(p.x, inCar ? 0.8 : 1.0, p.z).project(cam);
  HEX.c.value.set(Math.floor((_hv.x * 0.5 + 0.5) * VW) + 0.5, Math.floor((_hv.y * 0.5 + 0.5) * VH) + 0.5);
  _hv.set(p.x, inCar ? 0.8 : 1.0, p.z).applyMatrix4(cam.matrixWorldInverse);
  HEX.depth.value = -_hv.z;
  HEX.margin.value = inCar ? 2.7 : 0.6;
}

// --- HUD -----------------------------------------------------------------------------------------
const FONT = '"Pixelify Sans", system-ui, sans-serif';
function txt(s, x, y, size, color = '#fff', align = 'left', weight = 600) {
  hud.font = `${weight} ${size}px ${FONT}`;
  hud.textAlign = align;
  hud.lineWidth = Math.max(3, size / 5);
  hud.strokeStyle = '#1e1628';
  hud.lineJoin = 'round';
  hud.strokeText(s, x, y);
  hud.fillStyle = color;
  hud.fillText(s, x, y);
}
function star(cx, cy, r, fill) {
  hud.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    hud[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  hud.closePath();
  hud.fillStyle = fill;
  hud.fill();
  hud.lineWidth = 3;
  hud.strokeStyle = '#1e1628';
  hud.stroke();
  // a thin light rim so empty stars still read over dark ground and at night
  hud.lineWidth = 1;
  hud.strokeStyle = 'rgba(255,255,255,0.55)';
  hud.stroke();
}
function wrap(s, maxW, size) {
  hud.font = `600 ${size}px ${FONT}`;
  const out = [];
  let line = '';
  for (const w of s.split(' ')) {
    const t = line ? line + ' ' + w : w;
    if (hud.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
const gunImgs = {};
for (const w of ['pistol', 'smg', 'shotgun', 'fist']) gunImgs[w] = PIX.gunCanvas(w);

// map icons, shared by the minimap and the full map
function blip(x, y, kind) {
  hud.lineWidth = 2.5; hud.strokeStyle = '#1e1628';
  if (kind === 'cop' || kind === 'copfoot') {
    const r = kind === 'cop' ? 4.5 : 3;
    hud.fillStyle = Math.floor(S.time * 4) % 2 ? '#ff4040' : '#4a78ff';
    hud.beginPath(); hud.arc(x, y, r, 0, Math.PI * 2); hud.fill(); hud.stroke();
  } else if (kind === 'health') {
    hud.fillStyle = '#fff'; hud.fillRect(x - 5, y - 5, 10, 10); hud.strokeRect(x - 5, y - 5, 10, 10);
    hud.fillStyle = '#e8453c'; hud.fillRect(x - 1, y - 4, 2, 8); hud.fillRect(x - 4, y - 1, 8, 2);
  } else if (kind === 'gun') {
    hud.fillStyle = '#9fd8ff'; hud.beginPath(); hud.moveTo(x, y - 5); hud.lineTo(x + 5, y); hud.lineTo(x, y + 5); hud.lineTo(x - 5, y); hud.closePath(); hud.fill(); hud.stroke();
  } else if (kind === 'door') {
    // a little shop door: the places you can walk into
    hud.fillStyle = '#5fe08a'; hud.fillRect(x - 4, y - 5, 8, 10); hud.strokeRect(x - 4, y - 5, 8, 10);
    hud.fillStyle = '#1e1628'; hud.fillRect(x - 2, y - 2, 4, 7);
  } else if (kind === 'plane') {
    hud.fillStyle = '#fff'; hud.fillRect(x - 6, y - 1.5, 12, 3); hud.fillRect(x - 1.5, y - 5, 3, 10); hud.strokeRect(x - 6, y - 1.5, 12, 3);
  } else {
    // a map pin: the mission giver gets a dollar sign, objectives a plain dot
    const r = 8;
    hud.fillStyle = '#ffd23a';
    hud.beginPath(); hud.arc(x, y - 6, r, Math.PI * 0.8, Math.PI * 2.2); hud.lineTo(x, y + 6); hud.closePath(); hud.fill(); hud.stroke();
    hud.fillStyle = '#1e1628';
    if (kind === 'dale') { hud.font = `700 12px ${FONT}`; hud.textAlign = 'center'; hud.fillText('$', x, y - 2); }
    else { hud.beginPath(); hud.arc(x, y - 6, 3, 0, Math.PI * 2); hud.fill(); }
  }
}
function playerArrow(x, y, k) {
  const v = S.playerCar;
  const fx = v ? v.fx : S.player.face.x, fz = v ? v.fz : S.player.face.z;
  hud.save(); hud.translate(x, y); hud.rotate(Math.atan2(-(fx * fwdG.x + fz * fwdG.z), fx * rightG.x + fz * rightG.z)); hud.scale(k, k);
  hud.beginPath(); hud.moveTo(9, 0); hud.lineTo(-6, -6); hud.lineTo(-3, 0); hud.lineTo(-6, 6); hud.closePath();
  hud.fillStyle = '#fff'; hud.fill(); hud.lineWidth = 2.5; hud.strokeStyle = '#1e1628'; hud.stroke();
  hud.restore();
}
const MAP_LABELS = [];
function drawBigMap(w, h) {
  if (!MAP_LABELS.length) {
    for (const [k, p] of Object.entries(W.places)) if (k === k.toUpperCase() && p && p.x !== undefined) MAP_LABELS.push([k, p.x, p.z]);
    MAP_LABELS.push(["PRUITT'S BAIT", W.places.pruitt.x, W.places.pruitt.z], ['POLICE', W.places.police.x, W.places.police.z], ['MARINA', W.places.marina.x, W.places.marina.z], ['PIER', W.places.plane.x, W.places.plane.z - 50], ['SANDBAR', W.places.drop.x, W.places.drop.z], ['PORT MERIDIAN', 635, -100]);
  }
  hud.fillStyle = 'rgba(30,22,40,0.94)'; hud.fillRect(0, 0, w, h);
  // frame the island (with the pier and sandbar) and the city over the bridge, then zoom and pan inside that frame
  const IW = MAPF.w, IH = MAPF.h;
  const k0 = Math.min((w - 40) / IW, (h - 120) / IH), k = k0 * S.mapZoom;
  const fw = IW * k0, fh = IH * k0, frx = (w - fw) / 2, fry = 64 + (h - 120 - fh) / 2;
  const half = (v, lim) => Math.max(0, lim / 2 - v / 2);
  S.mapPan.x = clamp(S.mapPan.x, MAPF.cx - half(fw / k, IW), MAPF.cx + half(fw / k, IW));
  S.mapPan.z = clamp(S.mapPan.z, MAPF.cz - half(fh / k, IH), MAPF.cz + half(fh / k, IH));
  const P = (x, z) => [frx + fw / 2 + (x - S.mapPan.x) * k, fry + fh / 2 + (z - S.mapPan.z) * k];
  hud.save();
  hud.beginPath(); hud.rect(frx, fry, fw, fh); hud.clip();
  hud.fillStyle = '#2a7f9e'; hud.fillRect(frx, fry, fw, fh);
  const [mx0, mz0] = P(MAP.x0, MAP.z0);
  hud.drawImage(W.minimap, mx0, mz0, (MAP.w / MAP.s) * k, (MAP.h / MAP.s) * k);
  // labels, skipping any that would overlap one already placed
  const placed = [];
  const size = clamp(Math.round(9 + S.mapZoom * 2), 11, 16);
  hud.font = `500 ${size}px ${FONT}`;
  for (const [n, x, z] of MAP_LABELS) {
    const [lx, ly] = P(x, z);
    const tw = hud.measureText(n).width + 6, box = [lx - tw / 2, ly - size - 6, lx + tw / 2, ly - 4];
    if (placed.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) continue;
    placed.push(box);
    txt(n, lx, ly - 6, size, '#fff', 'center', 500);
  }
  for (const R of W.interiors) { const [a, b] = P(R.door.x, R.door.z); blip(a, b, 'door'); }
  for (const kk of S.pickups) if (kk.gone <= 0) { const [a, b] = P(kk.x, kk.z); blip(a, b, kk.kind === 'health' ? 'health' : 'gun'); }
  for (const c of S.cars) if (c.driver === 'cop' && !c.dead) { const [a, b] = P(c.x, c.z); blip(a, b, 'cop'); }
  if (S.plane && !S.plane.crashed) { const [a, b] = P(S.plane.x, S.plane.z); blip(a, b, 'plane'); }
  if (M.marker) { const [a, b] = P(M.marker.x, M.marker.z); blip(a, b, M.cur === null ? 'dale' : 'goal'); }
  const pv = S.playerCar ?? S.player;
  const [a, b] = P(pv.x, pv.z);
  // the full map is north-up, so turn the arrow by the world direction instead of the screen one
  const v = S.playerCar, fx = v ? v.fx : S.player.face.x, fz = v ? v.fz : S.player.face.z;
  hud.save(); hud.translate(a, b); hud.rotate(Math.atan2(fz, fx)); hud.scale(1.3, 1.3);
  hud.beginPath(); hud.moveTo(9, 0); hud.lineTo(-6, -6); hud.lineTo(-3, 0); hud.lineTo(-6, 6); hud.closePath();
  hud.fillStyle = '#fff'; hud.fill(); hud.lineWidth = 2.5; hud.strokeStyle = '#1e1628'; hud.stroke(); hud.restore();
  hud.restore();
  hud.lineWidth = 4; hud.strokeStyle = '#ffd23a'; hud.strokeRect(frx - 2, fry - 2, fw + 4, fh + 4);
  txt('MERIDIAN COUNTY', w / 2, 46, 30, '#ffd23a', 'center', 700);
  const legend = [['dale', 'Dale'], ['goal', 'Objective'], ['gun', 'Weapon'], ['health', 'Health'], ['door', 'Walk-in shop'], ['cop', 'Police']];
  const step = Math.min(120, (w - 20) / legend.length);
  let lx = w / 2 - (legend.length * step) / 2 + 10;
  for (const [kind, label] of legend) { blip(lx, h - 40, kind); txt(label, lx + 12, h - 35, 14, '#fff', 'left', 500); lx += step; }
  txt('Scroll to zoom · drag to move · M to close', w / 2, h - 10, 13, '#b8b0d0', 'center', 500);
}

function drawHUD() {
  const w = innerWidth, h = innerHeight;
  hud.setTransform(DPR, 0, 0, DPR, 0, 0);
  hud.clearRect(0, 0, w, h);
  hud.imageSmoothingEnabled = false;
  if (!S.started) return;
  const small = w < 640;
  // top right: clock, money, stars, health, weapon
  const R = w - 18;
  const hh = Math.floor(S.hour), mm = Math.floor((S.hour % 1) * 60);
  txt(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, R, 34, 22, '#fff', 'right');
  txt(`$${S.money.toLocaleString()}`, R, 66, 30, '#8ef08a', 'right', 700);
  const blink = S.unseen > 2 && S.stars > 0 && S.stars < 6 && Math.floor(S.time * 3) % 2 === 0;
  for (let i = 0; i < 6; i++) {
    const on = i < S.stars;
    star(R - 12 - (5 - i) * 28, 92, 11, on ? (blink ? '#8a7a40' : '#ffd23a') : 'rgba(30,22,40,0.6)');
  }
  const hpW = 168;
  hud.fillStyle = '#1e1628'; hud.fillRect(R - hpW - 4, 110, hpW + 4, 14);
  hud.fillStyle = '#e8453c'; hud.fillRect(R - hpW - 2, 112, hpW * clamp(S.player.hp / 100, 0, 1), 10);
  hud.drawImage(gunImgs[S.weapon], R - 64, 132, 64, 36);
  txt(WEAP[S.weapon].name + (S.weapon !== 'fist' ? `  ${S.ammo[S.weapon]}` : ''), R - 72, 158, 18, '#fff', 'right');
  if (S.playerCar && S.playerCar !== S.plane) {
    const v = S.playerCar;
    hud.fillStyle = '#1e1628'; hud.fillRect(R - hpW - 4, 176, hpW + 4, 10);
    hud.fillStyle = v.hp > v.m.hp * 0.35 ? '#5fc0e8' : '#f0a040'; hud.fillRect(R - hpW - 2, 178, hpW * clamp(v.hp / v.m.hp, 0, 1), 6);
    txt(`${Math.round(Math.abs(v.speed) * 3.6)} km/h`, R, 206, 18, '#fff', 'right');
  } else if (S.playerCar === S.plane) {
    txt(`${Math.round(S.plane.speed * 3.6)} km/h   alt ${Math.round(S.plane.alt)} m`, R, 196, 18, '#fff', 'right');
  }
  // minimap: turned to match the screen, so up on the map is up on the screen
  const mr = touch.on ? 54 : small ? 64 : 92, mx = 18 + mr, my = touch.on ? 18 + mr : h - 18 - mr;
  const sc = 1.25 * (mr / 92);
  hud.save();
  hud.beginPath(); hud.arc(mx, my, mr, 0, Math.PI * 2); hud.closePath();
  hud.fillStyle = '#2a7f9e'; hud.fill();
  hud.clip();
  hud.translate(mx, my);
  hud.scale(sc, sc);
  hud.rotate(Math.atan2(-fwdG.x, -fwdG.z));
  hud.translate(-S.focus.x, -S.focus.z);
  hud.drawImage(W.minimap, MAP.x0, MAP.z0, MAP.w / MAP.s, MAP.h / MAP.s);
  hud.restore();
  const toMap = (x, z, rim = true) => {
    const dx = x - S.focus.x, dz = z - S.focus.z;
    let px = (dx * rightG.x + dz * rightG.z) * sc, py = -(dx * fwdG.x + dz * fwdG.z) * sc;
    const l = Math.hypot(px, py), lim = mr - 9;
    if (l > lim) { if (!rim) return null; px *= lim / l; py *= lim / l; }
    return [mx + px, my + py];
  };
  hud.save();
  hud.beginPath(); hud.arc(mx, my, mr, 0, Math.PI * 2); hud.clip();
  for (const c of S.cars) if (c.driver === 'cop' && !c.dead) { const q = toMap(c.x, c.z, false); if (q) blip(q[0], q[1], 'cop'); }
  for (const c of S.people) if (c.kind === 'cop' && !c.dead) { const q = toMap(c.x, c.z, false); if (q) blip(q[0], q[1], 'copfoot'); }
  for (const R of W.interiors) { const q = toMap(R.door.x, R.door.z, false); if (q) blip(q[0], q[1], 'door'); }
  for (const k of S.pickups) if (k.gone <= 0) { const q = toMap(k.x, k.z, false); if (q) blip(q[0], q[1], k.kind === 'health' ? 'health' : 'gun'); }
  hud.restore();
  if (M.marker) { const q = toMap(M.marker.x, M.marker.z); blip(q[0], q[1], M.cur === null ? 'dale' : 'goal'); }
  if (S.plane && !S.plane.crashed && M.cur === 1 && M.step < 3) { const q = toMap(S.plane.x, S.plane.z); blip(q[0], q[1], 'plane'); }
  playerArrow(mx, my, 1);
  hud.lineWidth = 4; hud.strokeStyle = '#1e1628'; hud.beginPath(); hud.arc(mx, my, mr, 0, Math.PI * 2); hud.stroke();
  if (!touch.on) txt('M  map', mx + mr - 6, my - mr + 4, 13, '#fff', 'left', 500);
  // objective and dialogue
  const cx = w / 2;
  if (M.lines.length) {
    const [who, line] = M.lines[0];
    const bw = Math.min(720, w - 40), bx = cx - bw / 2;
    const ls = wrap(line, bw - 36, 20);
    const bh = 54 + ls.length * 26, by = h - bh - (small ? 160 : 24);
    hud.fillStyle = 'rgba(30,22,40,0.88)'; hud.fillRect(bx, by, bw, bh);
    hud.fillStyle = '#ffd23a'; hud.fillRect(bx, by, 6, bh);
    txt(who, bx + 20, by + 30, 20, '#ffd23a', 'left', 700);
    ls.forEach((l, i) => txt(l, bx + 20, by + 58 + i * 26, 20, '#fff', 'left', 500));
    txt(touch.on ? 'tap' : 'E / click', bx + bw - 14, by + bh - 10, 14, '#b8b0d0', 'right', 500);
  } else if (M.objective) {
    const ls = wrap(M.objective, Math.min(640, w - (w < 520 ? 40 : 260)), 22);
    ls.forEach((l, i) => txt(l, cx, h - 40 - (ls.length - 1 - i) * 28 - (small ? 150 : 0), 22, '#ffe9a0', 'center'));
  } else if (M.cur === null && M.done < 2 && S.time < 25) {
    const ls = wrap("Dale has work for you at Pruitt's Bait & Tackle (D on the map).", Math.min(640, w - 40), 20);
    ls.forEach((l, i) => txt(l, cx, h - 40 - (ls.length - 1 - i) * 26 - (small ? 150 : 0), 20, '#ffe9a0', 'center', 500));
  }
  if (M.cur === 0 && M.step === 4) {
    txt('Nerve', cx - 110, 80, 18, '#fff', 'right');
    hud.fillStyle = '#1e1628'; hud.fillRect(cx - 100, 66, 204, 16);
    hud.fillStyle = '#f3a8c8'; hud.fillRect(cx - 98, 68, 200 * clamp(M.nerve / 100, 0, 1), 12);
  }
  if (S.arrest > 0.02 && !S.playerCar) {
    hud.fillStyle = '#1e1628'; hud.fillRect(cx - 100, 108, 204, 14);
    hud.fillStyle = '#4070ff'; hud.fillRect(cx - 98, 110, 200 * clamp(S.arrest, 0, 1), 10);
    txt('Being arrested — run!', cx, 100, 18, '#fff', 'center');
  }
  // toasts
  S.toasts.slice(-4).forEach((t, i) => {
    const ls = wrap(t.t, Math.min(420, w - 40), 18);
    ls.forEach((l, j) => txt(l, 20, (touch.on ? (w < 520 ? 236 : 2 * mr + 56) : 36) + i * 30 + j * 22, 18, '#fff', 'left', 500));
  });
  // big words
  const big = S.over ?? S.banner;
  if (big) {
    const col = S.over ? (S.over.text === 'BUSTED' ? '#6f9cff' : '#ff5a4a') : S.banner.text.includes('FAILED') ? '#ff8a6a' : '#ffd23a';
    if (S.over) { hud.fillStyle = `rgba(30,22,40,${clamp((4 - S.over.t) * 0.3, 0, 0.5)})`; hud.fillRect(0, 0, w, h); }
    txt(big.text, cx, h * 0.4, small ? 44 : 72, col, 'center', 700);
    if (big.sub) txt(big.sub, cx, h * 0.4 + 44, 24, '#fff', 'center', 500);
  }
  // weapon wheel
  if (S.wheel) {
    hud.fillStyle = 'rgba(30,22,40,0.55)'; hud.fillRect(0, 0, w, h);
    const a = Math.atan2(mouse.y - h / 2, mouse.x - w / 2);
    const sel = ((Math.round(a / (Math.PI / 2)) + 1) % 4 + 4) % 4;
    ORDER.forEach((wn, i) => {
      const ang = (i - 1) * (Math.PI / 2), px = cx + Math.cos(ang) * 110, py = h / 2 + Math.sin(ang) * 110;
      const have = S.ammo[wn] > 0;
      hud.fillStyle = i === sel && have ? '#ffd23a' : have ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.25)';
      hud.beginPath(); hud.arc(px, py, 46, 0, Math.PI * 2); hud.fill();
      hud.lineWidth = 4; hud.strokeStyle = '#1e1628'; hud.stroke();
      hud.drawImage(gunImgs[wn], px - 32, py - 24, 64, 36);
      txt(WEAP[wn].name + (wn !== 'fist' && have ? ` ${S.ammo[wn]}` : ''), px, py + 30, 15, '#fff', 'center');
    });
  }
  if (S.bigMap) { drawBigMap(w, h); return; }
  if (touch.on) {
    const pad = (s, label) => {
      const ox = s ? s.ox : null, oy = s ? s.oy : null;
      if (!s) return;
      hud.globalAlpha = 0.5; hud.fillStyle = '#1e1628'; hud.beginPath(); hud.arc(ox, oy, STICK_R, 0, Math.PI * 2); hud.fill();
      hud.globalAlpha = 0.8; hud.lineWidth = 3; hud.strokeStyle = '#fff'; hud.stroke();
      const v = stickVec(s);
      hud.globalAlpha = 0.9; hud.fillStyle = label === 'aim' && v.m > 0.65 ? '#ff6a4a' : '#ffd23a';
      hud.beginPath(); hud.arc(ox + v.x * STICK_R, oy + v.y * STICK_R, 24, 0, Math.PI * 2); hud.fill();
      hud.globalAlpha = 1;
    };
    pad(touch.move, 'move'); pad(touch.aim, 'aim');
    // hints where the sticks go, until you've used them
    if (!touch.used && S.time < 40) {
      const hy = h - (w < 520 ? 130 : 60);
      txt('drag here to move', w * 0.22, hy, 16, 'rgba(255,255,255,0.75)', 'center', 500);
      txt(w < 520 ? 'drag here to aim' : 'drag here to aim · push far to fire', w * 0.72, hy, 16, 'rgba(255,255,255,0.75)', 'center', 500);
    }
    if (touch.move || touch.aim) touch.used = true;
  }
  // crosshair and hit marker
  if (!S.playerCar && S.weapon !== 'fist' && !S.wheel && (!touch.on || touch.aim)) {
    hud.strokeStyle = '#fff'; hud.lineWidth = 2;
    const X = mouse.x, Y = mouse.y;
    hud.beginPath(); hud.moveTo(X - 10, Y); hud.lineTo(X - 4, Y); hud.moveTo(X + 4, Y); hud.lineTo(X + 10, Y); hud.moveTo(X, Y - 10); hud.lineTo(X, Y - 4); hud.moveTo(X, Y + 4); hud.lineTo(X, Y + 10); hud.stroke();
    if (S.hitmark > 0) {
      hud.strokeStyle = '#ff4a4a'; hud.lineWidth = 3;
      hud.beginPath(); hud.moveTo(X - 9, Y - 9); hud.lineTo(X - 4, Y - 4); hud.moveTo(X + 9, Y - 9); hud.lineTo(X + 4, Y - 4); hud.moveTo(X - 9, Y + 9); hud.lineTo(X - 4, Y + 4); hud.moveTo(X + 9, Y + 9); hud.lineTo(X + 4, Y + 4); hud.stroke();
    }
  }
  document.body.style.cursor = !S.playerCar && S.weapon !== 'fist' ? 'none' : 'default';
}

// --- start and loop ------------------------------------------------------------------------------
const startEl = document.getElementById('start');
const COARSE = matchMedia('(pointer: coarse)').matches;
if (COARSE) document.body.classList.add('coarse');
function start() {
  S.started = true;
  startEl.classList.add('gone');
  toast(touch.on ? 'Left thumb moves, right thumb aims and fires. GET IN takes a car.' : 'WASD to walk, mouse to aim and punch. F gets in and out of cars.', 7);
}

async function init() {
  try { await Promise.all([document.fonts.load('8px Silkscreen'), document.fonts.load('20px "Pixelify Sans"')]); } catch (e) { /* fonts are optional */ }
  S.fx = new FX(scene);
  buildWorld(scene);
  scene.add(beacon, ring, crate, aimRing);
  beacon.visible = false; ring.visible = false; crate.visible = false;
  const st = W.places.start;
  S.player = addPerson('player', PIX.PLAYER, st.x, st.z);
  S.focus = { x: st.x, z: st.z };
  addPerson('npc', PIX.DALE, W.places.dale.x, W.places.dale.z).face = { x: 0, z: 1 };
  for (const sp of W.parking) if (Math.random() < sp.p * 0.7) { const c = addCar(randomModel(), sp.x, sp.z, sp.yaw); c.parked = true; }
  for (const sp of W.police) { const c = addCar('police', sp.x, sp.z, sp.yaw); c.parked = true; }
  const v = W.places.van;
  const van = addCar('van', v.x, v.z, v.yaw); van.parked = true;
  const near = addCar('muscle', st.x + 6, 15.8, Math.PI, 0xe8902a); near.parked = true;
  S.plane = new Plane(W.places.plane.x, W.places.plane.z, Math.PI);
  for (const kind of ['pistol', 'smg', 'shotgun', 'health']) {
    const at = W.places[kind];
    const t = PIX.gunTex(kind);
    const s = new THREE.Sprite(upright(new THREE.SpriteMaterial({ map: t, alphaTest: 0.5, transparent: false })));
    s.scale.set(t.image.width * T * 1.4, t.image.height * T * 1.4, 1);
    s.center.set(0.5, 0);
    scene.add(s);
    W.tint.push(s.material);
    S.pickups.push({ kind, x: at.x, z: at.z, s, gone: 0 });
  }
  resize();
  for (let i = 0; i < 18; i++) spawnTraffic();
  for (let i = 0; i < 30; i++) spawnPed();
  // traffic spawned far away at first; pull some closer so the start isn't empty
  last = performance.now();
  requestAnimationFrame(frame);
  document.getElementById('loading').textContent = COARSE ? 'Tap to play' : 'Click to play';
  startEl.classList.add('ready');
}

let last = 0, acc = 0;
const STEP = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  tick(dt);
}
/** run the game for a while without the screen (for testing in a hidden tab) */
S.renderer = renderer;
S.debugRun = (secs) => { for (let t = 0; t < secs; t += 1 / 30) tick(1 / 30); };
function tick(dt) {
  if (S.wheel) dt *= 0.3;
  if (S.bigMap) dt = 0;
  S.time += dt;
  acc += dt;
  if (S.started) {
    while (acc >= STEP) {
      acc -= STEP;
      updatePlayer(STEP);
      for (const c of S.cars) { c.think(STEP); c.step(STEP); }
      collideCars(STEP);
    }
    for (const c of S.cars) c.tick(dt);
    updateHeadlights();
    for (const p of S.people) p.update(dt);
    updateLaw(dt);
    updateMission(dt);
    manage(dt);
    updateDebris(dt);
    PROPS.updateProps(dt);
    updateRooms();
    for (const k of S.pickups) {
      if (k.gone > 0) { k.gone -= dt; if (k.gone <= 0) k.s.visible = true; }
      snapTo(k.s, k.x, 0.4 + Math.round(Math.sin(S.time * 3) * 2) * T, k.z);
    }
    if (S.over) { S.over.t -= dt; if (S.over.t <= 0) respawn(); }
    if (S.banner) { S.banner.t -= dt; if (S.banner.t <= 0) S.banner = null; }
    S.toasts = S.toasts.filter((t) => (t.d -= dt) > 0);
    S.hitmark -= dt;
    if (engine) {
      const v = S.playerCar;
      const sp = v ? Math.abs(v === S.plane ? v.speed : v.speed) : 0;
      engine.o.frequency.value = 45 + sp * 4.5;
      engine.g.gain.value = v ? 0.035 : 0;
    }
  } else {
    acc = 0;
    S.focus.x += dt * 4;
    for (const c of S.cars) { c.think(dt); c.step(dt); c.tick(dt); }
    for (const p of S.people) p.update(dt);
    manage(dt);
  }
  updateSky(dt);
  S.fx.update(dt);
  updateCamera(dt);
  if (S.started) updateHex(dt);
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
  drawHUD();
  updateTouchButtons();
}

init().catch((e) => {
  document.getElementById('loading').textContent = 'Could not start: ' + e.message;
  console.error(e);
});
