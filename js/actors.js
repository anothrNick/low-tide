// Everything that moves: cars (with their AI drivers), people, the seaplane, and the effects.
import { THREE, S, T, ART, Geo, vcMat, shadowOnly, casterGeo, casterMat, hexCut, upright, col, clamp, lerp, rnd, pick, angWrap, screenAngle, snapTo, rightG, gradMap } from './core.js';
import * as PIX from './pix.js';
import { W, walkable, contacts, dir, lanes, clearAt, speedOf, nearestEdge, nearestNode, route, clearLine, TW, HZ, footPath } from './world.js';

// --- effects -------------------------------------------------------------------------------------
const lin = (c) => { const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return [k.r, k.g, k.b]; };
export class FX {
  constructor(scene) {
    const MAX = (this.MAX = 3000);
    this.ps = [];
    const g = (this.g = new THREE.BufferGeometry());
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: 'attribute float size; attribute vec3 color; varying vec3 vC; void main(){ vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size; }',
      fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }',
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
    // tracers
    this.tr = [];
    const tg = (this.tg = new THREE.BufferGeometry());
    this.tpos = new Float32Array(64 * 6);
    tg.setAttribute('position', new THREE.BufferAttribute(this.tpos, 3));
    this.lines = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xfff0a0 }));
    this.lines.frustumCulled = false;
    scene.add(this.lines);
    this.flashes = [];
    this.flashMat = new THREE.SpriteMaterial({ map: PIX.flashTex(), alphaTest: 0.5, transparent: false });
    this.scene = scene;
  }
  emit(x, y, z, vx, vy, vz, life, c0, c1, s0, s1, grav = 0) {
    if (this.ps.length >= this.MAX) this.ps.shift();
    this.ps.push({ x, y, z, vx, vy, vz, t: 0, life, c0: lin(c0), c1: lin(c1), s0, s1, grav });
  }
  smoke(x, y, z, dark = false) {
    const g = dark ? 0.22 : 0.55;
    this.emit(x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3), rnd(-0.3, 0.3), rnd(1.2, 2.2), rnd(-0.3, 0.3), rnd(1.2, 2), [g, g, g + 0.04], [g + 0.25, g + 0.25, g + 0.3], 3, 7);
  }
  fire(x, y, z) {
    this.emit(x + rnd(-0.6, 0.6), y, z + rnd(-0.6, 0.6), rnd(-0.4, 0.4), rnd(2, 4), rnd(-0.4, 0.4), rnd(0.3, 0.7), [1, 0.9, 0.35], [0.85, 0.2, 0.1], 5, 2);
  }
  boom(x, z) {
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2, s = rnd(2, 11);
      this.emit(x, 1, z, Math.cos(a) * s, rnd(2, 10), Math.sin(a) * s, rnd(0.4, 1.0), [1, 0.95, 0.5], [0.8, 0.15, 0.05], rnd(6, 11), 2, 6);
    }
    for (let i = 0; i < 40; i++) this.emit(x + rnd(-2, 2), 1.5, z + rnd(-2, 2), rnd(-1, 1), rnd(2, 5), rnd(-1, 1), rnd(1.5, 3), [0.25, 0.22, 0.25], [0.55, 0.52, 0.56], 7, 13);
  }
  sparks(x, y, z, c = [1, 0.85, 0.4]) {
    for (let i = 0; i < 6; i++) this.emit(x, y, z, rnd(-3, 3), rnd(1, 4), rnd(-3, 3), rnd(0.15, 0.35), c, [0.6, 0.3, 0.1], 2, 1, 12);
  }
  blood(x, z) {
    for (let i = 0; i < 8; i++) this.emit(x, 1, z, rnd(-2, 2), rnd(0.5, 3), rnd(-2, 2), rnd(0.25, 0.5), [0.8, 0.1, 0.12], [0.45, 0.05, 0.08], 2, 2, 12);
  }
  tracer(ax, ay, az, bx, by, bz) { this.tr.push({ a: [ax, ay, az], b: [bx, by, bz], t: 0.05 }); }
  flash(x, y, z) {
    const s = new THREE.Sprite(this.flashMat);
    s.scale.set(0.9, 0.9, 1);
    snapTo(s, x, y, z);
    this.scene.add(s);
    this.flashes.push({ s, t: 0.05 });
  }
  update(dt) {
    let n = 0;
    const keep = [];
    for (const p of this.ps) {
      p.t += dt;
      if (p.t >= p.life) continue;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05) { p.y = 0.05; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; }
      const k = p.t / p.life;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.col[n * 3] = lerp(p.c0[0], p.c1[0], k); this.col[n * 3 + 1] = lerp(p.c0[1], p.c1[1], k); this.col[n * 3 + 2] = lerp(p.c0[2], p.c1[2], k);
      this.size[n] = Math.max(1, Math.round(lerp(p.s0, p.s1, k)));
      keep.push(p);
      n++;
    }
    this.ps = keep;
    this.g.setDrawRange(0, n);
    for (const a of ['position', 'color', 'size']) this.g.attributes[a].needsUpdate = true;
    this.tr = this.tr.filter((t) => (t.t -= dt) > 0).slice(-64);
    this.tr.forEach((t, i) => this.tpos.set([...t.a, ...t.b], i * 6));
    this.tg.setDrawRange(0, this.tr.length * 2);
    this.tg.attributes.position.needsUpdate = true;
    this.flashes = this.flashes.filter((f) => { f.t -= dt; if (f.t <= 0) { this.scene.remove(f.s); return false; } return true; });
  }
}

// --- cars ----------------------------------------------------------------------------------------
export const MODELS = {
  compact: { len: 3.9, w: 1.72, low: 0.62, cab: [0.3, 0.45], ch: 0.52, accel: 8, top: 26, mass: 950, grip: 24, hp: 150, rare: 28, colors: [0xc85a4a, 0xe0d6b0, 0x7f9fbf, 0x8fb383, 0xf1efe8] },
  sedan: { len: 4.6, w: 1.82, low: 0.62, cab: [0.3, 0.42], ch: 0.5, accel: 8.5, top: 30, mass: 1250, grip: 24, hp: 180, rare: 34, colors: [0xd9cdae, 0xb9bec6, 0x8fa0b0, 0x3f6a55, 0x7a2f35, 0xf1efe8] },
  pickup: { len: 5.0, w: 1.9, low: 0.72, cab: [0.28, 0.26], ch: 0.55, bed: true, accel: 8, top: 28, mass: 1600, grip: 22, hp: 230, rare: 20, colors: [0xd9cdae, 0xb8553a, 0x3f6fa3, 0x5a5f66, 0xf1efe8] },
  muscle: { len: 4.7, w: 1.86, low: 0.58, cab: [0.42, 0.32], ch: 0.42, stripes: true, accel: 11.5, top: 40, mass: 1400, grip: 21, hp: 180, rare: 8, colors: [0x46609a, 0x7d3f8c, 0xe8902a, 0xc0302a] },
  taxi: { len: 4.6, w: 1.82, low: 0.62, cab: [0.3, 0.42], ch: 0.5, taxi: true, accel: 8.5, top: 31, mass: 1250, grip: 24, hp: 180, rare: 6, colors: [0xf4c430] },
  sports: { len: 4.4, w: 1.94, low: 0.46, cab: [0.38, 0.3], ch: 0.38, accel: 15, top: 52, mass: 1350, grip: 30, hp: 150, rare: 2, colors: [0xf1efe8, 0x24242a, 0x2a4fc0, 0xd02a2a] },
  limo: { len: 7, w: 1.9, low: 0.62, cab: [0.22, 0.6], ch: 0.5, accel: 7, top: 30, mass: 2400, grip: 22, hp: 250, rare: 2, colors: [0xf1efe8, 0x24242a] },
  van: { len: 5.2, w: 2.0, low: 1.7, cab: [0, 0.2], ch: 0, van: true, accel: 6.5, top: 25, mass: 2000, grip: 20, hp: 340, rare: 0, colors: [0xfbe8f0] },
  police: { len: 4.7, w: 1.84, low: 0.62, cab: [0.3, 0.42], ch: 0.5, police: true, accel: 11, top: 42, mass: 1400, grip: 26, hp: 230, rare: 0, colors: [0x22232a] },
};
export const MODEL_NAMES = { compact: 'Puffin', sedan: 'Stanza', pickup: 'Hauler', muscle: 'Brute', taxi: 'Cab', sports: 'Veloce', limo: 'Stretch', van: "Frosty's Van", police: 'Police Cruiser' };
export function randomModel() {
  let tot = 0;
  for (const k in MODELS) tot += MODELS[k].rare;
  let x = Math.random() * tot;
  for (const k in MODELS) { x -= MODELS[k].rare; if (x <= 0) return k; }
  return 'sedan';
}

const GLASS = 0x223f4a;
const _cg = new Map();
function carGeo(model, color) {
  const key = model + color;
  if (_cg.has(key)) return _cg.get(key);
  const m = MODELS[model], g = new Geo(), L = m.len, Wd = m.w, y0 = 0.3, lo = m.low;
  g.boxSub(0, y0 + lo / 2, 0, Wd, lo, L, color, 4, m.van ? 4 : 2, Math.round(L * 1.8));
  if (m.van) {
    g.box(0, y0 + lo - 0.5, -L / 2 - 0.02, Wd * 0.86, 0.6, 0.06, GLASS);
    for (const s of [-1, 1]) g.box(s * (Wd / 2 + 0.02), y0 + lo - 0.5, -L / 2 + 0.7, 0.06, 0.55, 0.9, GLASS);
    g.box(-Wd / 2 - 0.02, y0 + lo * 0.6, 0.6, 0.06, 0.7, 1.8, GLASS);
    g.box(0, y0 + lo * 0.35, 0, Wd + 0.03, 0.22, L + 0.03, 0x7ad0e0);
    g.cyl(0, y0 + lo, 0.6, 0.06, 0.9, 0xd09a5a, 8, 0.45);
    g.box(0, y0 + lo + 1.15, 0.6, 0.85, 0.55, 0.85, 0xf3a8c8);
  } else {
    const cz = -L / 2 + (m.cab[0] + m.cab[1] / 2) * L, cl = m.cab[1] * L;
    g.boxSub(0, y0 + lo + m.ch / 2, cz, Wd * 0.86, m.ch, cl, GLASS, 3, 2, Math.max(2, Math.round(cl * 2)));
    g.boxSub(0, y0 + lo + m.ch + 0.03, cz, Wd * 0.8, 0.06, cl * 0.8, m.police ? 0xf1efe8 : color, 3, 1, 3);
    if (m.bed) g.box(0, y0 + lo + 0.01, L / 2 - L * 0.21, Wd * 0.82, 0.02, L * 0.36, 0x3a3744);
    if (m.stripes) for (const s of [-0.22, 0.22]) g.box(s, y0 + lo + 0.004, 0, 0.18, 0.02, L * 0.99, 0xf1efe8);
    if (m.taxi) g.box(0, y0 + lo + m.ch + 0.18, cz, 0.6, 0.25, 0.3, 0xf1efe8);
    if (m.police) g.box(0, y0 + lo * 0.55, cz, Wd + 0.03, lo * 0.6, cl * 1.15, 0xf1efe8);
  }
  for (const s of [-1, 1]) {
    g.box(s * (Wd / 2 - 0.3), y0 + lo * 0.65, -L / 2 - 0.02, 0.35, 0.16, 0.06, 0xfff2c0);
    g.box(s * (Wd / 2 - 0.25), y0 + lo * 0.65, L / 2 + 0.02, 0.3, 0.14, 0.06, 0xd02a2a);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const wx = sx * (Wd / 2 - 0.08), wz = sz * L * 0.32;
    g.box(wx, 0.33, wz, 0.26, 0.62, 0.62, 0x222228);
    g.box(sx * (Wd / 2 + 0.06), 0.33, wz, 0.03, 0.34, 0.34, 0xd4d8de);
    g.box(sx * (Wd / 2 + 0.075), 0.33, wz, 0.02, 0.12, 0.12, 0x8a8f98);
    // the wheel arch, a dark lip in the body over each wheel
    g.box(sx * (Wd / 2 + 0.01), 0.68, wz, 0.04, 0.08, 0.8, 0x2a2630);
  }
  // a chrome strip down each side, and door seams
  if (!m.van) for (const sx of [-1, 1]) {
    g.box(sx * (Wd / 2 + 0.012), y0 + lo * 0.55, 0, 0.02, 0.05, L * 0.62, 0xc8ccd4);
    for (const dz of [-0.08, 0.16]) g.box(sx * (Wd / 2 + 0.012), y0 + lo * 0.6, dz * L, 0.02, lo * 0.7, 0.03, 0x3a3540);
  }
  const geo = g.geometry();
  _cg.set(key, geo);
  return geo;
}
// the bonnet is its own part (it can come off), so it carries its own copy of any stripes
const _hg = new Map();
function hoodGeo(model, color) {
  const key = model + color;
  if (_hg.has(key)) return _hg.get(key);
  const m = MODELS[model], hl = m.cab[0] * m.len, g = new Geo();
  g.box(0, 0, 0, m.w * 0.92, 0.06, hl * 0.92, color);
  if (m.stripes) for (const s of [-0.22, 0.22]) g.box(s, 0.033, 0, 0.18, 0.012, hl * 0.92, 0xf1efe8);
  const geo = g.geometry();
  _hg.set(key, geo);
  return geo;
}
const burntMat = hexCut(new THREE.MeshToonMaterial({ vertexColors: true, color: 0x4a4250, gradientMap: vcMat.gradientMap }));
const _paint = new Map();
const paintMat = (c) => { if (!_paint.has(c)) _paint.set(c, hexCut(new THREE.MeshToonMaterial({ color: c, gradientMap: vcMat.gradientMap }))); return _paint.get(c); };
const GLASS_LIN = col(GLASS), HEAD_LIN = col(0xfff2c0), TAIL_LIN = col(0xd02a2a), SCRAPE = col(0x4a4450), HOLE = col(0x121318), CRACK = col(0x9fb4c4), DEADLAMP = col(0x3a343c);
const _v = new THREE.Vector3();
const bumperMat = new THREE.MeshToonMaterial({ color: 0xb8bcc4, gradientMap: vcMat.gradientMap });
const aoMat = new THREE.MeshBasicMaterial({ map: PIX.aoTex(), color: 0x1e1628, transparent: true, opacity: 0.6, depthWrite: false });
const coneMat = new THREE.MeshBasicMaterial({ map: PIX.coneTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const sirenR = new THREE.MeshBasicMaterial({ color: 0xff3030 }), sirenB = new THREE.MeshBasicMaterial({ color: 0x3060ff }), sirenOff = new THREE.MeshBasicMaterial({ color: 0x55555f });

export class Car {
  constructor(model, color, x, z, yaw) {
    const m = (this.m = MODELS[model]);
    this.model = model;
    this.color = color ?? pick(m.colors);
    this.x = x; this.z = z; this.yaw = yaw; this.vx = 0; this.vz = 0; this.w = 0;
    this.mass = m.mass; this.I = (m.mass * (m.len * m.len + m.w * m.w)) / 12; this.rad = m.w / 2;
    this.hp = m.hp; this.fire = 0; this.dead = false; this.burnt = false; this.asleep = true;
    this.driver = null; this.mode = ''; this.th = 0; this.st = 0; this.hb = false;
    this.path = []; this.pv = []; this.a = null; this.b = null; this.lane = 2; this.route = [];
    this.stuck = 0; this.rev = 0; this.revSteer = 0; this.siren = false; this.cops = 0; this.honk = 0; this.sink = 0; this.replan = 0;
    this.roll = 0; this.rollv = 0; this.pitch = 0; this.pitchv = 0; this.vfPrev = 0; this.smokeT = 0;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.mesh = new THREE.Mesh(carGeo(model, this.color), vcMat);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.body.add(this.mesh);
    this.parts = [];
    if (!m.van) {
      const hl = m.cab[0] * m.len;
      const hood = new THREE.Mesh(hoodGeo(model, this.color), vcMat);
      hood.position.set(0, 0.3 + m.low + 0.03, -m.len / 2 + hl / 2);
      hood.castShadow = true;
      this.body.add(hood);
      this.parts.push(hood);
    }
    for (const s of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(m.w * 0.96, 0.22, 0.16), bumperMat);
      b.position.set(0, 0.42, s * (m.len / 2 + 0.08));
      b.castShadow = true;
      this.body.add(b);
      this.parts.push(b);
    }
    if (m.police) {
      this.bar = [];
      for (const s of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.26), sirenOff);
        const cz = -m.len / 2 + (m.cab[0] + m.cab[1] / 2) * m.len;
        b.position.set(s * 0.3, 0.3 + m.low + m.ch + 0.13, cz);
        this.body.add(b);
        this.bar.push(b);
      }
    }
    // a contact shadow so the car sits on the road instead of floating over its sun shadow
    this.ao = new THREE.Mesh(new THREE.PlaneGeometry(m.w + 0.5, m.len + 0.5), aoMat);
    this.ao.rotation.x = -Math.PI / 2;
    this.ao.position.y = 0.06;
    this.ao.renderOrder = 1;
    this.group.add(this.ao);
    this.cone = new THREE.Mesh(new THREE.PlaneGeometry(4, 9), coneMat);
    this.cone.rotation.x = -Math.PI / 2;
    this.cone.position.set(0, 0.1, -m.len / 2 - 4.5);
    this.cone.visible = false;
    this.cone.renderOrder = 2;
    this.group.add(this.cone);
    S.scene.add(this.group);
    this.sync();
  }
  get fx() { return -Math.sin(this.yaw); }
  get fz() { return -Math.cos(this.yaw); }
  get rx() { return Math.cos(this.yaw); }
  get rz() { return -Math.sin(this.yaw); }
  get speed() { return this.vx * this.fx + this.vz * this.fz; }
  /** the three circles the car is made of, for collisions */
  circles() {
    const o = this.m.len / 2 - this.rad, fx = this.fx, fz = this.fz;
    return [[this.x + fx * o, this.z + fz * o], [this.x, this.z], [this.x - fx * o, this.z - fz * o]];
  }
  wake() { this.asleep = false; }

  step(dt) {
    if (this.sink > 0) return;
    if (this.asleep) return;
    const m = this.m, fx = this.fx, fz = this.fz, rx = this.rx, rz = this.rz;
    let vf = this.vx * fx + this.vz * fz, vs = this.vx * rx + this.vz * rz;
    const top = m.top * (this.hp < m.hp * 0.3 ? 0.6 : 1);
    const th = this.dead || !this.driver ? 0 : this.th;
    if (th > 0.01) {
      if (vf < -0.5) vf += 18 * th * dt;
      else vf += m.accel * th * Math.max(0, 1 - (vf / top) ** 2) * dt;
    } else if (th < -0.01) {
      if (vf > 0.5) vf -= 18 * -th * dt;
      else if (vf > -9) vf -= 5 * -th * dt;
    } else vf -= Math.sign(vf) * Math.min(Math.abs(vf), (this.driver ? 2.2 : 5) * dt);
    vf -= vf * 0.04 * dt;
    if (this.hb) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 6 * dt);
    const grip = this.hb ? 4.5 : m.grip;
    vs -= Math.sign(vs) * Math.min(Math.abs(vs), grip * dt);
    this.vx = fx * vf + rx * vs;
    this.vz = fz * vf + rz * vs;
    const sa = this.st * lerp(0.62, 0.19, clamp(Math.abs(vf) / 35, 0, 1));
    let target = (-sa * vf) / (m.len * 0.6);
    if (this.hb) target *= 1.4;
    if (!this.driver || this.dead) target = 0;
    this.w += (target - this.w) * (1 - Math.exp(-(this.hb ? 3 : this.driver ? 9 : 2) * dt));
    this.yaw += this.w * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const along = (vf - this.vfPrev) / dt;
    this.vfPrev = vf;
    const lat = -this.w * vf;
    this.pitchv += (clamp(along * 0.006, -0.07, 0.07) - this.pitch) * 140 * dt - this.pitchv * 9 * dt;
    this.pitch += this.pitchv * dt;
    this.rollv += (clamp(lat * 0.011, -0.09, 0.09) - this.roll) * 140 * dt - this.rollv * 9 * dt;
    this.roll += this.rollv * dt;
    if (!this.driver && Math.abs(vf) < 0.05 && Math.abs(vs) < 0.05 && Math.abs(this.w) < 0.02 && Math.abs(this.pitchv) < 0.01) {
      this.vx = this.vz = this.w = 0;
      this.asleep = true;
    }
  }

  impact(dv, other, px, pz) {
    if (dv < 4) return;
    if (px !== undefined) this.dent(px, pz, Math.min(0.6, (dv - 4) * 0.04), 0.6 + Math.min(1.0, dv * 0.05));
    if (dv < 5 || this.burnt) return;
    const before = this.hp;
    this.hp -= (dv - 5) * 3;
    if (other) this.lastHit = other;
    S.onImpact(this, other, dv);
    this.afterDamage(before);
  }
  damage(n, byPlayer, px, pz) {
    if (this.burnt) return;
    const before = this.hp;
    this.hp -= n;
    if (byPlayer) this.lastHit = 'player';
    if (px !== undefined) this.dent(px, pz, Math.min(0.3, n * 0.004), 0.4 + Math.min(1.2, n * 0.012));
    this.afterDamage(before);
  }
  afterDamage(before) {
    for (const t of [0.75, 0.5, 0.3]) if (before > this.m.hp * t && this.hp <= this.m.hp * t) this.detach();
    if (before > this.m.hp * 0.55 && this.hp <= this.m.hp * 0.55) this.shatter();
    if (this.hp <= 0 && !this.dead) this.ignite();
  }
  /** this car's own copy of its shape, made the first time it gets bent */
  ownGeometry() {
    if (this.own) return this.mesh.geometry;
    this.own = true;
    this.mesh.geometry = this.mesh.geometry.clone();
    return this.mesh.geometry;
  }
  /** push the body in around a world point; scraped paint and smashed lamps go with it */
  dent(px, pz, depth, radius) {
    if (depth < 0.02 || this.sink > 0) return;
    const g = this.ownGeometry(), pos = g.attributes.position, colr = g.attributes.color;
    this.group.updateMatrixWorld(true);
    this.mesh.worldToLocal(_v.set(px, 0.7, pz));
    const lx = _v.x, lz = _v.z, ll = Math.hypot(lx, lz) || 1;
    const ix = -lx / ll, iz = -lz / ll;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const d = Math.hypot(x - lx, z - lz, (y - 0.7) * 0.6);
      if (d >= radius) continue;
      const f = (1 - d / radius) ** 1.4;
      // never push past the middle of the car
      // a crumple: the same jitter for the same point, so neighbouring faces stay joined
      const hsh = (k) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 11.13) * 43758.5453; return v - Math.floor(v) - 0.5; };
      const j = depth * f * 0.55;
      const nx = x + ix * depth * f + hsh(1) * j, nz = z + iz * depth * f + hsh(3) * j;
      pos.setXYZ(i, Math.abs(nx) < this.m.w * 0.22 && Math.abs(x) >= this.m.w * 0.22 ? x : nx, y - (y > 1 ? depth * f * 0.3 : 0) + hsh(2) * j * 0.6, nz);
      const r = colr.getX(i), gg = colr.getY(i), b = colr.getZ(i);
      const near = (k) => Math.abs(r - k[0]) + Math.abs(gg - k[1]) + Math.abs(b - k[2]) < 0.02;
      if (near(HEAD_LIN) || near(TAIL_LIN)) {
        if (near(HEAD_LIN) && f > 0.35) { colr.setXYZ(i, DEADLAMP[0], DEADLAMP[1], DEADLAMP[2]); if (x < 0) this.lampL = true; else this.lampR = true; }
        else if (near(TAIL_LIN) && f > 0.35) colr.setXYZ(i, DEADLAMP[0], DEADLAMP[1], DEADLAMP[2]);
      }
      else if (!near(GLASS_LIN) && !near(HOLE) && !near(CRACK)) { const t = 0.6 * f; colr.setXYZ(i, lerp(r, SCRAPE[0], t), lerp(gg, SCRAPE[1], t), lerp(b, SCRAPE[2], t)); }
    }
    pos.needsUpdate = true; colr.needsUpdate = true;
    g.computeVertexNormals();
  }
  /** windows burst: every pane becomes either a dark hole or crazed glass */
  shatter() {
    if (this.shattered) return;
    this.shattered = true;
    const g = this.ownGeometry(), colr = g.attributes.color;
    for (let i = 0; i < colr.count; i += 6) {
      if (Math.abs(colr.getX(i) - GLASS_LIN[0]) + Math.abs(colr.getY(i) - GLASS_LIN[1]) + Math.abs(colr.getZ(i) - GLASS_LIN[2]) > 0.02) continue;
      const k = Math.random() < 0.55 ? HOLE : CRACK;
      for (let j = i; j < i + 6 && j < colr.count; j++) colr.setXYZ(j, k[0], k[1], k[2]);
    }
    colr.needsUpdate = true;
    for (let n = 0; n < 3; n++) S.fx.sparks(this.x + rnd(-0.6, 0.6), 1.3, this.z + rnd(-0.8, 0.8), [0.75, 0.9, 1]);
  }
  detach() {
    const p = this.parts.pop();
    if (!p) return;
    p.updateWorldMatrix(true, false);
    const wp = new THREE.Vector3();
    p.getWorldPosition(wp);
    this.body.remove(p);
    p.position.copy(wp);
    p.rotation.y = this.yaw;
    S.scene.add(p);
    S.debris.push({ mesh: p, vx: this.vx * 0.6 + rnd(-2, 2), vy: rnd(2, 4), vz: this.vz * 0.6 + rnd(-2, 2), spin: rnd(-6, 6), life: 12 });
  }
  ignite() {
    this.dead = true;
    this.fire = 4.5;
    S.onCarDead(this);
  }
  burn() {
    this.burnt = true;
    this.fire = 0;
    this.mesh.material = burntMat;
    while (this.parts.length) this.detach();
    this.cone.visible = false;
    if (this.bar) for (const b of this.bar) b.material = sirenOff;
  }

  /** smoke, fire, lights; called every frame */
  tick(dt) {
    if (this.sink > 0) {
      this.sink += dt;
      this.group.position.y = -this.sink * 0.8;
      return;
    }
    this.smokeT -= dt;
    if (this.smokeT <= 0 && !this.burnt) {
      this.smokeT = 0.09;
      const hx = this.x + this.fx * this.m.len * 0.35, hz = this.z + this.fz * this.m.len * 0.35;
      if (this.dead) { S.fx.fire(hx, 1.2, hz); S.fx.fire(this.x, 1.2, this.z); S.fx.smoke(hx, 1.6, hz, true); }
      else if (this.hp < this.m.hp * 0.35) S.fx.smoke(hx, 1.1, hz, this.hp < this.m.hp * 0.15);
    }
    if (this.dead && !this.burnt) {
      this.fire -= dt;
      if (this.fire <= 0) S.explode(this.x, this.z, this);
    }
    if (this.bar) {
      const on = this.siren && !this.burnt, ph = Math.floor(S.time * 6) % 2;
      this.bar[0].material = on ? (ph ? sirenR : sirenOff) : sirenOff;
      this.bar[1].material = on ? (ph ? sirenOff : sirenB) : sirenOff;
    }
    this.cone.visible = S.night && !!this.driver && !this.dead && !(this.lampL && this.lampR);
    if (this.honk > 0) this.honk -= dt;
    this.sync();
  }
  sync() {
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;
  }
  remove() {
    S.scene.remove(this.group);
    if (this.own) this.mesh.geometry.dispose();
    this.removed = true;
  }

  // --- the AI driver ---
  placeOnEdge(a, b, t, lane) {
    const A = W.nodes[a], d = dir(a, b);
    this.a = a; this.b = b; this.lane = lane;
    this.x = A.x + d.x * t - d.z * lane;
    this.z = A.z + d.z * t + d.x * lane;
    this.yaw = Math.atan2(-d.x, -d.z);
    const B = W.nodes[b], cb = clearAt(b, a);
    this.path = [[B.x - d.x * cb - d.z * lane, B.z - d.z * cb + d.x * lane]];
    this.pv = [speedOf(a, b)];
    this.sync();
  }
  reroad() {
    const e = nearestEdge(this.x, this.z, this.fx, this.fz);
    this.a = e.a; this.b = e.b;
    this.lane = lanes(e.a, e.b)[0];
    const B = W.nodes[e.b], d = dir(e.a, e.b), cb = clearAt(e.b, e.a);
    this.path = [[B.x - d.x * cb - d.z * this.lane, B.z - d.z * cb + d.x * this.lane]];
    this.pv = [speedOf(e.a, e.b)];
    this.route = [];
  }
  extend() {
    const a = this.a, b = this.b, B = W.nodes[b];
    let c = null;
    while (this.route.length && !c) { const n = this.route.shift(); if (B.nbrs.includes(n)) c = n; else this.route = []; }
    if (!c) {
      let opts = B.nbrs.filter((n) => n !== a);
      if (!opts.length) opts = [a];
      if (this.mode === 'flee' && S.player) {
        const p = S.focus;
        opts.sort((u, v) => Math.hypot(W.nodes[v].x - p.x, W.nodes[v].z - p.z) - Math.hypot(W.nodes[u].x - p.x, W.nodes[u].z - p.z));
        c = Math.random() < 0.75 ? opts[0] : pick(opts);
      } else c = pick(opts);
    }
    const off2 = pick(lanes(b, c));
    const d1 = dir(a, b), d2 = dir(b, c), ca = clearAt(b, a), cc = clearAt(b, c);
    const p0 = [B.x - d1.x * ca - d1.z * this.lane, B.z - d1.z * ca + d1.x * this.lane];
    const p3 = [B.x + d2.x * cc - d2.z * off2, B.z + d2.z * cc + d2.x * off2];
    const k = c === a ? 11 : Math.max(3, Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * 0.5);
    const p1 = [p0[0] + d1.x * k, p0[1] + d1.z * k], p2 = [p3[0] - d2.x * k, p3[1] - d2.z * k];
    const straight = d1.x * d2.x + d1.z * d2.z > 0.9;
    const v = straight ? speedOf(b, c) : c === a ? 5 : 7;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8, u = 1 - t;
      const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
      const z = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
      this.path.push([x, z]);
      this.pv.push(v);
    }
    const Cn = W.nodes[c], ce = clearAt(c, b);
    this.path.push([Cn.x - d2.x * ce - d2.z * off2, Cn.z - d2.z * ce + d2.x * off2]);
    this.pv.push(speedOf(b, c));
    this.a = b; this.b = c; this.lane = off2;
  }
  advance() {
    const p = this.path;
    while (p.length > 1) {
      const a = p[0], b = p[1];
      if ((this.x - a[0]) * (b[0] - a[0]) + (this.z - a[1]) * (b[1] - a[1]) > 0 || Math.hypot(this.x - a[0], this.z - a[1]) < 2) { p.shift(); this.pv.shift(); }
      else break;
    }
    let left = 0, px = this.x, pz = this.z;
    for (const q of p) { left += Math.hypot(q[0] - px, q[1] - pz); px = q[0]; pz = q[1]; }
    let guard = 0;
    while (left < 50 && guard++ < 4) {
      const before = p[p.length - 1];
      this.extend();
      let x0 = before[0], z0 = before[1];
      for (let i = p.indexOf(before) + 1; i < p.length; i++) { left += Math.hypot(p[i][0] - x0, p[i][1] - z0); x0 = p[i][0]; z0 = p[i][1]; }
    }
  }
  look(dist) {
    let acc = 0, px = this.x, pz = this.z;
    for (const q of this.path) {
      const s = Math.hypot(q[0] - px, q[1] - pz);
      if (acc + s >= dist) { const t = (dist - acc) / s; return [px + (q[0] - px) * t, pz + (q[1] - pz) * t]; }
      acc += s; px = q[0]; pz = q[1];
    }
    return [px, pz];
  }
  gap() {
    let best = 99;
    const fx = this.fx, fz = this.fz, rx = this.rx, rz = this.rz;
    for (const o of S.cars) {
      if (o === this || o.removed) continue;
      const dx = o.x - this.x, dz = o.z - this.z;
      if (dx * dx + dz * dz > 900) continue;
      const ah = dx * fx + dz * fz, latS = dx * rx + dz * rz;
      if (ah >= 0 && ah <= 24 && Math.abs(latS) <= 2.3) {
        // oncoming traffic that will pass alongside is in its own lane (on a bend it drifts into view)
        if (o.fx * fx + o.fz * fz < -0.5) {
          const closing = this.vx * fx + this.vz * fz - (o.vx * fx + o.vz * fz);
          const t = ah / Math.max(closing, 0.1), lv = (o.vx - this.vx) * rx + (o.vz - this.vz) * rz;
          if (Math.abs(latS + lv * Math.min(t, 3)) > 1.5) continue;
        }
        best = Math.min(best, Math.max(0, (ah - 6.5) * 0.9) + Math.max(0, o.vx * fx + o.vz * fz) * 0.6);
        continue;
      }
      // a car on a crossing path: where will it be, relative to us, in a moment? Give way to the right.
      if (ah < -2 || latS < 0 || Math.hypot(o.vx, o.vz) < 1) continue;
      for (const t of [0.5, 1, 1.5]) {
        const qx = dx + (o.vx - this.vx) * t, qz = dz + (o.vz - this.vz) * t;
        const ah2 = qx * fx + qz * fz, lat2 = Math.abs(qx * rx + qz * rz);
        if (ah2 > -1 && ah2 < 9 && lat2 < 2) { best = Math.min(best, Math.max(0, (Math.max(ah, 0) - 4) * 0.7)); break; }
      }
    }
    for (const p of S.people) {
      if (p.dead || p.hidden) continue;
      const dx = p.x - this.x, dz = p.z - this.z;
      const ah = dx * fx + dz * fz;
      if (ah < 0 || ah > 11 || Math.abs(dx * rx + dz * rz) > 1.8) continue;
      best = Math.min(best, Math.max(0, (ah - 4) * 0.8));
      if (p === S.player && ah < 9 && this.honk <= 0) { this.honk = 3; S.sound('horn', this.x, this.z); }
    }
    return best;
  }
  think(dt) {
    if (!this.driver || this.dead || this.driver === 'player' || this.sink > 0) return;
    this.asleep = false;
    this.hb = false;
    const vf = this.speed;
    if (this.mode === 'stop') { this.th = vf > 0.3 ? -1 : 0; this.st = 0; this.hb = true; return; }
    if (this.rev > 0) { this.rev -= dt; this.th = -0.8; this.st = -this.revSteer; return; }
    let tx, tz, want;
    let direct = false;
    if (this.mode === 'chase') {
      const P = S.copTarget();
      const dist = Math.hypot(P.x - this.x, P.z - this.z);
      if (dist < 45 && clearLine(this.x, this.z, P.x, P.z)) {
        direct = true;
        tx = P.x + (P.vx || 0) * 0.5; tz = P.z + (P.vz || 0) * 0.5;
        want = 45;
        // a suspect on foot: roll up and stop short of them, don't mow them down
        if (!S.playerCar) want = clamp((dist - 11) * 0.8, 2, 24);
        if (!S.playerCar && dist < 14) { this.mode = 'stop'; S.dismount(this); return; }
        this.wasDirect = true;
      } else {
        if (this.wasDirect || !this.path.length) { this.reroad(); this.wasDirect = false; }
        this.replan -= dt;
        if (this.replan <= 0) { this.replan = 2; const tn = nearestNode(P.x, P.z); if (tn !== this.b) this.route = route(this.b, tn); }
      }
    }
    if (!direct) {
      this.advance();
      [tx, tz] = this.look(4 + Math.abs(vf) * 0.5);
      want = this.pv[0] ?? 10;
      const [fx2, fz2] = this.look(16);
      const ang2 = Math.abs(angWrap(Math.atan2(fx2 - this.x, fz2 - this.z) - Math.atan2(this.fx, this.fz)));
      if (ang2 > 0.35) want = Math.min(want, ang2 > 0.9 ? 5 : 8); // slower still into a sharp turn
      if (this.mode === 'chase') want *= 1.6;
      else if (this.mode === 'flee') want = Math.min(want * 1.45, this.gap() + 5);
      else {
        const g = this.gap();
        // waited a long time behind something that isn't moving (two cars nose to nose at a
        // junction): creep forward and let the collision push sort it out
        if (g < want && vf < 0.5) this.wait = (this.wait ?? 0) + dt; else this.wait = 0;
        if (this.wait > 5) { this.creep = 1.6; this.wait = 0; }
        if (this.creep > 0) { this.creep -= dt; want = Math.min(want, Math.max(g, 3)); }
        else want = Math.min(want, g);
      }
    }
    const dx = tx - this.x, dz = tz - this.z;
    const lx = dx * this.rx + dz * this.rz, lz = dx * this.fx + dz * this.fz;
    this.st = clamp(Math.atan2(lx, lz) * 2, -1, 1);
    this.th = clamp((want - vf) * 0.5, -1, 1);
    if (this.th > 0.3 && Math.abs(vf) < 0.8) this.stuck += dt;
    else this.stuck = 0;
    if (this.stuck > 1.3) { this.rev = 1.1; this.revSteer = this.st; this.stuck = 0; }
  }
}

// --- people --------------------------------------------------------------------------------------
const proxyGeo = casterGeo(PIX.PWT * T, PIX.PHT * T);
const HURT = new THREE.Color(1, 0.32, 0.3);
const POOL_GEO = new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2);
const POOL_MAT = new THREE.MeshToonMaterial({ color: 0x6e0f1a, gradientMap: gradMap, polygonOffset: true, polygonOffsetFactor: -2 });
const WARM = new THREE.Color(1.15, 1.05, 0.88);
export class Person {
  constructor(kind, o, x, z) {
    this.kind = kind; this.o = o; this.x = x; this.z = z; this.vx = 0; this.vz = 0;
    this.hp = kind === 'player' ? 100 : kind === 'cop' ? 80 : 50;
    this.dead = false; this.hidden = false; this.face = { x: 0, z: 1 }; this.aim = null;
    this.weapon = kind === 'cop' ? 'pistol' : '';
    this.mx = 0; this.mz = 0; this.speed = 1.5; this.anim = 0;
    this.loop = -1; this.k = 0; this.step = Math.random() < 0.5 ? 1 : -1; this.crossing = null;
    this.panic = 0; this.from = null; this.down = 0; this.cd = rnd(0.5, 1.5); this.punch = 0; this.hostile = false;
    this.walkSpeed = rnd(1.15, 1.7);
    // hit reactions: a red flash, a tumble through the air, lying down and getting back up, a fall when killed
    this.flash = 0; this.rot = 0; this.ty = 0; this.tum = null; this.lie = -1; this.fall = 0; this.getup = 0; this.pool = null; this.jolt = null;
    this.mat = upright(new THREE.SpriteMaterial({ alphaTest: 0.5, transparent: false, map: PIX.person(o, 0, 0) }));
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.scale.set(PIX.PWT * T, PIX.PHT * T, 1);
    this.sprite.center.set(0.5, 0);
    this.proxy = new THREE.Mesh(proxyGeo, casterMat(this.mat.map));
    this.proxy.castShadow = true;
    S.scene.add(this.sprite, this.proxy);
    this.draw();
  }
  remove() { S.scene.remove(this.sprite, this.proxy); if (this.pool) S.scene.remove(this.pool); this.removed = true; }
  hide(v) { this.hidden = v; this.sprite.visible = this.proxy.visible = !v; }

  hurt(n, fromX, fromZ, byPlayer) {
    if (this.dead || this.kind === 'npc') return;
    this.hp -= n;
    S.fx.blood(this.x, this.z);
    this.flash = 0.16;
    if (fromX !== undefined) {
      // a shove away from whatever hit them, and which way they'd fall
      const dx = this.x - fromX, dz = this.z - fromZ, l = Math.hypot(dx, dz) || 1;
      this.jolt = { x: dx / l, z: dz / l, t: 0.12 };
      this.lie = dx * rightG.x + dz * rightG.z >= 0 ? -1 : 1;
      if (!this.tum && n >= 30 && this.hp > 0 && this.kind !== 'player') this.tumble(dx / l * 3, dz / l * 3, 2.5, 0.8);
    }
    if (this.kind === 'player') S.onPlayerHurt(n);
    if (this.hp <= 0) return this.die(byPlayer);
    if (this.kind === 'ped') this.scare(fromX, fromZ, 8);
    if (this.kind === 'cop' && byPlayer) this.hostile = true;
  }
  die(byPlayer) {
    this.dead = true;
    this.mx = this.mz = 0;
    this.proxy.visible = false;
    this.removeAt = S.time + 40;
    this.draw();
    S.onDeath(this, byPlayer);
  }
  scare(x, z, t) {
    if (this.kind !== 'ped' || this.dead) return;
    this.panic = Math.max(this.panic, t + rnd(0, 3));
    this.from = { x, z };
    this.crossing = null;
  }
  knock(car, dv) {
    if (this.dead || this.hidden) return;
    // thrown along with the car and up over the bonnet, spinning, then a bounce and a skid
    const dx = this.x - car.x, dz = this.z - car.z, l = Math.hypot(dx, dz) || 1;
    this.tumble(car.vx * 0.75 + (dx / l) * 2, car.vz * 0.75 + (dz / l) * 2, 2 + dv * 0.32, 0);
    this.x += (dx / l) * 0.2; this.z += (dz / l) * 0.2;
    this.hurt(dv > 7.5 ? 999 : dv * 3, car.x, car.z, car.driver === 'player');
  }
  tumble(vx, vz, vy, spinK) {
    const side = (vx * rightG.x + vz * rightG.z) >= 0 ? -1 : 1;
    this.lie = side;
    this.tum = { vx, vz, vy, spin: side * (spinK || 1) * rnd(7, 12) * Math.min(1, 0.3 + vy / 6), bounce: 1, ground: false };
    this.down = Math.max(this.down, 9);
    this.getup = 0;
  }
  /** the hit reactions, run every frame (also while dead, so the body finishes falling) */
  animate(dt) {
    if (this.flash > 0) this.flash -= dt;
    if (this.jolt) {
      const j = this.jolt, k = Math.min(dt, j.t);
      if (!this.tum && walkable(this.x + j.x * 2.2 * k, this.z + j.z * 2.2 * k)) { this.x += j.x * 2.2 * k; this.z += j.z * 2.2 * k; }
      j.t -= dt;
      if (j.t <= 0) this.jolt = null;
    }
    const t = this.tum;
    if (t) {
      const nx = this.x + t.vx * dt, nz = this.z + t.vz * dt;
      if (walkable(nx, nz)) { this.x = nx; this.z = nz; } else { t.vx *= -0.3; t.vz *= -0.3; }
      for (const c of contacts(this.x, this.z, 0.35)) {
        this.x += c.nx * c.pen; this.z += c.nz * c.pen;
        const vn = t.vx * c.nx + t.vz * c.nz;
        if (vn < 0) { t.vx -= c.nx * vn * 1.4; t.vz -= c.nz * vn * 1.4; }
      }
      if (!t.ground) {
        t.vy -= 24 * dt;
        this.ty += t.vy * dt;
        this.rot += t.spin * dt;
        if (this.ty <= 0) {
          this.ty = 0;
          if (t.bounce > 0 && t.vy < -4) { t.vy = -t.vy * 0.3; t.bounce--; t.vx *= 0.55; t.vz *= 0.55; t.spin *= 0.5; S.sound?.('punch', this.x, this.z); }
          else {
            t.ground = true;
            const a = angWrap(this.rot);
            this.lie = a >= 0 ? 1 : -1;
          }
        }
      } else {
        // skid to a stop, settling flat
        const f = Math.exp(-7 * dt);
        t.vx *= f; t.vz *= f;
        this.rot = lerp(angWrap(this.rot), this.lie * Math.PI / 2, 1 - Math.exp(-18 * dt));
        if (Math.hypot(t.vx, t.vz) < 0.3) {
          this.tum = null;
          this.rot = this.lie * Math.PI / 2;
          if (this.dead) this.fall = 1;
          else this.down = rnd(1.2, 2.2);
        }
      }
      return;
    }
    if (this.dead) {
      if (this.fall < 1) {
        // knees go, then the body topples
        this.fall = Math.min(1, this.fall + dt / 0.45);
        this.rot = this.lie * (Math.PI / 2) * this.fall * this.fall;
      }
      if (this.fall >= 1 && !this.pool) this.bleed();
      if (this.pool && this.pool.scale.x < this.pool.userData.s) {
        const g = Math.min(this.pool.userData.s, this.pool.scale.x + dt * 0.12);
        this.pool.scale.set(g, 1, g * this.pool.userData.k);
      }
      return;
    }
    if (this.rot !== 0 && this.down <= 0) {
      // getting back up
      this.getup += dt;
      this.rot = this.lie * (Math.PI / 2) * Math.max(0, 1 - this.getup / 0.4);
      if (this.getup >= 0.4) { this.rot = 0; this.getup = 0; }
    }
  }
  bleed() {
    const off = -this.lie * 1.05;
    this.pool = new THREE.Mesh(POOL_GEO, POOL_MAT);
    // the highway medians are a raised kerb, so a body there bleeds onto its top
    const gy = this.x > -561 && this.x < 440 && Math.abs(this.z - TW(this.x) - HZ(this.x)) < 1.15 ? 0.215 : 0.04;
    this.pool.position.set(this.x + rightG.x * off, gy + Math.random() * 0.01, this.z + rightG.z * off);
    this.pool.rotation.y = rnd(0, Math.PI);
    this.pool.userData = { s: rnd(0.8, 1.25), k: rnd(0.55, 0.85) };
    this.pool.scale.set(0.15, 1, 0.1);
    this.pool.receiveShadow = true;
    S.scene.add(this.pool);
  }

  // --- walking the sidewalks ---
  target() {
    if (this.crossing) return W.loops[this.crossing[0]].pts[this.crossing[1]];
    return W.loops[this.loop].pts[this.k];
  }
  next() {
    if (this.crossing) { [this.loop, this.k] = this.crossing; this.crossing = null; return; }
    const opts = W.cross.get(this.loop * 1000 + this.k);
    if (opts && Math.random() < 0.3) { this.crossing = pick(opts); return; }
    const L = W.loops[this.loop], n = L.pts.length;
    if (L.closed) this.k = (this.k + this.step + n) % n;
    else {
      this.k += this.step;
      if (this.k < 0 || this.k >= n) { this.step = -this.step; this.k += this.step * 2; }
    }
  }
  rejoin() {
    let best = 1e9;
    W.loops.forEach((l, li) => l.pts.forEach((p, k) => {
      const d = Math.hypot(p[0] - this.x, p[1] - this.z);
      if (d < best) { best = d; this.loop = li; this.k = k; }
    }));
    this.crossing = null;
  }
  pedAI(dt) {
    if (this.panic > 0) {
      this.panic -= dt;
      let ax = this.x - this.from.x, az = this.z - this.from.z;
      const l = Math.hypot(ax, az) || 1;
      this.mx = ax / l; this.mz = az / l;
      this.speed = 4.6;
      if (this.blocked) { const t = this.mx; this.mx = -this.mz; this.mz = t; }
      if (this.panic <= 0) this.rejoin();
      return;
    }
    if (this.loop < 0) this.rejoin();
    this.speed = this.walkSpeed;
    const t = this.target();
    const dx = t[0] - this.x, dz = t[1] - this.z, d = Math.hypot(dx, dz);
    if (d < 0.7) { this.next(); return; }
    this.mx = dx / d; this.mz = dz / d;
  }
  copAI(dt) {
    this.cd -= dt;
    this.aim = null;
    if (S.stars === 0) {
      const dx = this.x - S.focus.x, dz = this.z - S.focus.z, l = Math.hypot(dx, dz) || 1;
      this.mx = dx / l; this.mz = dz / l; this.speed = 1.6;
      return;
    }
    const P = S.copTarget();
    const dx = P.x - this.x, dz = P.z - this.z, dist = Math.hypot(dx, dz) || 1;
    // cops only draw at three stars, or once you've attacked one of them
    const lethal = S.stars >= 3 || this.hostile;
    if (!S.playerCar && !S.player.dead && !lethal && P.seen) {
      this.speed = 4.8;
      if (dist > 1.1) this.walkTo(P.x, P.z, dt); else { this.mx = this.mz = 0; }
      if (dist < 1.6) S.arresting(dt);
      return;
    }
    if (lethal && P.seen && dist < 15 && clearLine(this.x, this.z, P.x, P.z)) {
      this.speed = 3.2;
      if (dist < 9) { this.mx = this.mz = 0; } else { this.mx = dx / dist; this.mz = dz / dist; }
      this.aim = { x: dx / dist, z: dz / dist };
      // a beat to draw before the first shot, then a slower rate of fire
      if (!this.drawn) { this.drawn = true; this.cd = Math.max(this.cd, rnd(0.9, 1.6)); }
      if (this.cd <= 0) { this.cd = rnd(1.2, 2.2); S.shoot(this, this.aim.x, this.aim.z, 'pistol'); }
      return;
    }
    this.speed = 5;
    this.walkTo(P.x, P.z, dt);
  }
  /** head for (x, z): straight there when nothing's in the way, else along a route round the buildings */
  walkTo(x, z, dt) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz) || 1;
    const blocked = !clearLine(this.x, this.z, x, z) || (this.stuckFor ?? 0) > 1.2;
    this.stuckFor = this.detour ? (this.stuckFor ?? 0) + dt : 0;
    if (!blocked && !this.route2) { this.mx = dx / d; this.mz = dz / d; return; }
    this.replan2 = (this.replan2 ?? 0) - dt;
    const goalMoved = this.route2 && Math.hypot(this.route2.gx - x, this.route2.gz - z) > 4;
    if (!this.route2 || goalMoved || this.replan2 <= 0) {
      this.replan2 = 1.5;
      // parked and stopped cars are in the way too
      const cars = S.cars.filter((c) => !c.removed && c.sink === 0 && Math.abs(c.x - (this.x + x) / 2) < 70 && Math.abs(c.z - (this.z + z) / 2) < 70);
      const inCar = (px, pz) => cars.some((c) => { const ddx = px - c.x, ddz = pz - c.z; return Math.abs(ddx * c.fx + ddz * c.fz) < c.m.len / 2 + 0.45 && Math.abs(ddx * c.rx + ddz * c.rz) < c.m.w / 2 + 0.45; });
      const pts = footPath(this.x, this.z, x, z, inCar);
      this.route2 = pts && pts.length ? { pts, gx: x, gz: z } : null;
      this.stuckFor = 0;
    }
    if (!this.route2) { this.mx = dx / d; this.mz = dz / d; return; }
    const pts = this.route2.pts;
    while (pts.length > 1 && Math.hypot(pts[0][0] - this.x, pts[0][1] - this.z) < 1.2) pts.shift();
    // once there's a clear straight line, drop the route
    if (!blocked && pts.length <= 2) { this.route2 = null; this.mx = dx / d; this.mz = dz / d; return; }
    const [tx, tz] = pts[0], ex = tx - this.x, ez = tz - this.z, el = Math.hypot(ex, ez) || 1;
    this.mx = ex / el; this.mz = ez / el;
  }

  update(dt) {
    if (this.hidden) { this.draw(); return; }
    this.animate(dt);
    if (this.dead) { this.draw(); return; }
    if (this.kind === 'ped') this.pedAI(dt);
    else if (this.kind === 'cop') this.copAI(dt);
    else if (this.kind === 'npc') { this.mx = this.mz = 0; }
    if (this.tum || this.down > 0 || this.rot !== 0) { if (!this.tum) this.down -= dt; this.mx = this.mz = 0; this.aim = null; }
    const ox = this.x, oz = this.z;
    // someone who stops getting anywhere (a parked car, a wall corner) steps round it for a moment
    if (this.detour) {
      this.detour.t -= dt;
      if (this.detour.t <= 0 || (!this.mx && !this.mz)) this.detour = null;
      else { const ax = this.mx + this.detour.x * 1.4, az = this.mz + this.detour.z * 1.4, l = Math.hypot(ax, az) || 1; this.mx = ax / l; this.mz = az / l; }
    }
    const vx = this.mx * this.speed, vz = this.mz * this.speed;
    const nx = this.x + vx * dt, nz = this.z + vz * dt;
    this.blocked = false;
    if (walkable(nx, nz)) { this.x = nx; this.z = nz; }
    else if (walkable(nx, this.z)) this.x = nx;
    else if (walkable(this.x, nz)) this.z = nz;
    else this.blocked = true;
    for (const c of contacts(this.x, this.z, 0.35)) { this.x += c.nx * c.pen; this.z += c.nz * c.pen; }
    for (const car of S.cars) {
      if (car.removed || car.sink > 0) continue;
      const ddx = this.x - car.x, ddz = this.z - car.z;
      if (ddx * ddx + ddz * ddz > 25) continue;
      // the car's real rectangle (plus a person's width), not its collision circles: the circles leave
      // the corners open, and someone standing in a corner gets drawn inside the car
      const lf = ddx * car.fx + ddz * car.fz, lr = ddx * car.rx + ddz * car.rz;
      const pf = car.m.len / 2 + 0.32 - Math.abs(lf), pr = car.m.w / 2 + 0.32 - Math.abs(lr);
      if (pf <= 0 || pr <= 0) continue;
      const sf = Math.sign(lf) || 1, sr = Math.sign(lr) || 1;
      const n = pf < pr ? { x: car.fx * sf, z: car.fz * sf } : { x: car.rx * sr, z: car.rz * sr };
      const pen = Math.min(pf, pr);
      const rel = -(car.vx * n.x + car.vz * n.z);
      if (rel < -4 && !this.dead && !this.tum) {
        // the car feels it: a person takes some of its speed and puts a small dent in it
        const k = (80 / (car.m.mass * 0.06 + 80)) * 1.6, vn = -rel;
        car.vx -= n.x * vn * k * 0.5; car.vz -= n.z * vn * k * 0.5;
        car.dent?.(this.x, this.z, Math.min(0.18, vn * 0.012), 0.7);
        this.knock(car, vn);
        S.onRunOver(this, car, vn);
      }
      this.x += n.x * pen; this.z += n.z * pen;
    }
    if (this.blocked) this.blocked = Math.hypot(this.x - ox, this.z - oz) < 0.01;
    if (this.kind !== 'player' && (this.mx || this.mz) && !this.detour && !this.route2) {
      const got = ((this.x - ox) * this.mx + (this.z - oz) * this.mz) / (this.speed * dt || 1);
      this.stall = got < 0.3 ? (this.stall ?? 0) + dt : 0;
      if (this.stall > 0.3) {
        this.stall = 0;
        this.side = -(this.side ?? (Math.random() < 0.5 ? 1 : -1));
        this.detour = { x: -this.mz * this.side, z: this.mx * this.side, t: rnd(0.7, 1.2) };
      }
    }
    this.vx = (this.x - ox) / dt; this.vz = (this.z - oz) / dt;
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 0.3) { this.anim += dt * sp * 1.7; if (!this.aim) this.face = { x: this.vx / sp, z: this.vz / sp }; }
    else this.anim = 0;
    if (this.aim) this.face = this.aim;
    if (this.punch > 0) this.punch -= dt;
    this.draw();
  }
  draw() {
    const flat = this.dead && !this.tum && this.fall >= 1;
    this.proxy.visible = !this.dead && !this.tum && this.rot === 0 && !this.hidden;
    if (flat) {
      // lying flat: the body picture, head away from whatever dropped them
      this.mat.map = PIX.deadPerson(this.o);
      this.mat.rotation = 0;
      this.sprite.center.set(0, 0.5);
      this.sprite.scale.set(-this.lie * PIX.DWT * T, PIX.DHT * T, 1);
    } else {
      this.sprite.center.set(0.5, 0);
      this.sprite.scale.set(PIX.PWT * T, PIX.PHT * T, 1);
      // turned in 22.5 degree steps, like an old sprite engine would
      this.mat.rotation = Math.round(this.rot / (Math.PI / 8)) * (Math.PI / 8);
      const ang = screenAngle(this.face.x, this.face.z);
      const a = (ang * 180) / Math.PI;
      // eight facings: 0 front, 4 front-right, 1 right, 5 back-right, 2 back, 7 back-left, 3 left, 6 front-left
      const oct = ((Math.round(a / 45) % 8) + 8) % 8;
      const d4 = [1, 5, 2, 7, 3, 6, 0, 4][oct];
      const frame = this.anim > 0 ? Math.floor(this.anim) % 4 : 0;
      let aim = -1, wpn = '';
      if (this.punch > 0) { aim = (((Math.round(ang / (Math.PI / 8)) % 16) + 16) % 16); wpn = 'fist'; }
      else if (this.aim && this.weapon && this.weapon !== 'fist') { aim = (((Math.round(ang / (Math.PI / 8)) % 16) + 16) % 16); wpn = this.weapon; }
      this.mat.map = PIX.person(this.o, d4, frame, aim, wpn);
    }
    this.mat.color.copy(S.tint);
    if (S.night && S.lightAt) { const b = S.lightAt(this.x, this.z); if (b > 0) this.mat.color.lerp(WARM, Math.min(1, b * 1.3)); }
    if (this.flash > 0) this.mat.color.multiply(HURT);
    const shiver = this.flash > 0 && !this.dead ? (Math.random() < 0.5 ? -0.1 : 0.1) : 0;
    snapTo(this.sprite, this.x + rightG.x * shiver, 0.02 + this.ty, this.z + rightG.z * shiver);
    this.proxy.position.set(this.x, 0.02, this.z);
    this.proxy.material.map = this.mat.map;
    this.proxy.rotation.y = S.sunYaw ?? 0;
  }
}

// --- the seaplane --------------------------------------------------------------------------------
export class Plane {
  constructor(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw; this.alt = 0; this.speed = 0; this.bank = 0; this.driver = null;
    const g = new Geo();
    g.box(0, 0.8, 0, 1.3, 1.3, 7, 0xf4f4f0);
    g.box(0, 0.8, 0, 1.32, 0.25, 7.02, 0xd2473f);
    g.box(0, 1.5, -1.2, 1.1, 0.5, 1.6, GLASS);
    g.box(0, 1.75, -0.6, 11, 0.15, 1.6, 0xf4f4f0);
    g.box(0, 1.6, 3.2, 0.12, 1.6, 1.1, 0xd2473f);
    g.box(0, 1.0, 3.3, 3.2, 0.1, 0.9, 0xf4f4f0);
    for (const s of [-1, 1]) {
      g.box(s * 1.5, -0.55, -0.4, 0.55, 0.5, 6, 0xe8e4da);
      g.box(s * 1.0, 0, -1.4, 0.1, 1.1, 0.1, 0x55555f);
      g.box(s * 1.0, 0, 0.8, 0.1, 1.1, 0.1, 0x55555f);
    }
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.body.add(g.mesh());
    this.prop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.05), toonDark);
    this.prop.position.set(0, 0.8, -3.55);
    this.body.add(this.prop);
    S.scene.add(this.group);
    this.sync();
  }
  get fx() { return -Math.sin(this.yaw); }
  get fz() { return -Math.cos(this.yaw); }
  get vx() { return this.fx * this.speed; }
  get vz() { return this.fz * this.speed; }
  step(dt, th, st) {
    if (this.crashed) return;
    const onWater = !walkable(this.x, this.z) || this.alt > 0;
    const air = this.alt > 0.3;
    if (th > 0) this.speed += th * 6.5 * dt;
    else this.speed -= (th < 0 ? 9 : air ? 1.2 : 3) * dt;
    this.speed = clamp(this.speed, 0, 38);
    // out past the edge of the county the plane swings back round on its own
    const out = Math.max(-1250 - this.x, this.x - 1180, -1280 - this.z, this.z - 420);
    if (air && out > 0) {
      const want = Math.atan2(this.x + 30, this.z + 440), d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      st = clamp(-d * 2, -1, 1);
    }
    // banking: the plane leans into the turn (right wing down for a right turn) and the lean turns it
    const bankTo = -st * (air ? 0.6 : 0.12);
    this.bank += (bankTo - this.bank) * Math.min(1, dt * (air ? 2.6 : 6));
    if (air) this.yaw += this.bank * 1.5 * dt;
    // on the water it can pivot on the spot (water rudder), so a nose against the shore is never stuck
    else this.yaw -= st * 1.0 * clamp(this.speed / 8, 0.45, 1) * dt;
    const nx = this.x + this.fx * this.speed * dt, nz = this.z + this.fz * this.speed * dt;
    const beached = this.alt <= 0 && walkable(this.x, this.z);
    // run aground: it can pivot and crawl back off, but only towards water close ahead
    if (beached) this.speed = walkable(this.x + this.fx * 8, this.z + this.fz * 8) ? 0 : Math.min(this.speed, 4);
    if (!beached && this.alt <= 0 && walkable(nx, nz) && !(nx > -92 && nx < -88)) { this.speed = 0; }
    else { this.x = nx; this.z = nz; }
    // lift: above flying speed it climbs, below it sinks, easing in and out; it levels off at cruising height
    const lift = this.speed < 15 && this.alt <= 0 ? -1 : clamp((this.speed - 18) * 0.45, -5, 5);
    const ceil = 26, climb = this.alt >= ceil - 0.5 && lift > 0 ? (ceil - this.alt) * 2 : lift;
    this.vy = (this.vy ?? 0) + (climb - (this.vy ?? 0)) * Math.min(1, dt * 1.8);
    this.alt = clamp(this.alt + this.vy * dt, 0, ceil);
    if (this.alt <= 0) this.vy = Math.max(0, this.vy);
    if (this.alt < 0.01 && this.wasUp && walkable(this.x, this.z) && this.speed > 6) S.planeCrash(this);
    this.wasUp = this.alt > 0.5;
    if (!onWater) this.alt = Math.max(0, this.alt);
    this.pitch = clamp((this.vy ?? 0) * 0.05, -0.18, 0.22);
    this.prop.rotation.z += (this.speed > 0.5 || this.driver ? 30 : 0) * dt;
    this.sync();
  }
  sync() {
    this.group.position.set(this.x, 0.5 + this.alt, this.z);
    this.group.rotation.y = this.yaw;
    this.body.rotation.order = 'YXZ';
    this.body.rotation.x = this.pitch ?? 0;
    this.body.rotation.z = this.bank;
  }
}
const toonDark = new THREE.MeshToonMaterial({ color: 0x2a2830, gradientMap: vcMat.gradientMap });
