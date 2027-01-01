// The physics that isn't cars or walking: bodies that fall limply, water, joints, and things that stand until something hits them.
import * as THREE from 'three';
const V = THREE.Vector3, Q = THREE.Quaternion, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), DT = 1 / 120;
const UP = new V(0, 1, 0);

// ---------- people who are knocked over ----------
// bone, the one it hangs from, kilos, thickness, where its bone ends, how stiff the joint is
const LIMBS = [
  ['pelvis', null, 13, .115, null, 0], ['spine_02', 'pelvis', 26, .15, 'head', 70], ['head', 'spine_02', 5, .105, null, 40],
  ['thigh_l', 'pelvis', 8, .075, 'calf_l', 9], ['thigh_r', 'pelvis', 8, .075, 'calf_r', 9], ['calf_l', 'thigh_l', 4.5, .055, 'foot_l', [-2.3, .02]], ['calf_r', 'thigh_r', 4.5, .055, 'foot_r', [-2.3, .02]],
  ['upperarm_l', 'spine_02', 2.4, .048, 'lowerarm_l', 2.5], ['upperarm_r', 'spine_02', 2.4, .048, 'lowerarm_r', 2.5], ['lowerarm_l', 'upperarm_l', 1.8, .042, 'hand', [-.02, 2.3]], ['lowerarm_r', 'upperarm_r', 1.8, .042, 'hand', [-.02, 2.3]],
];
export const canLimp = p => p.own && LIMBS.every(l => p.b[l[0]]);
export class Limp {
  constructor(p, v, spin = 1) {
    const g = this.g = p.game, R = g.R, n = p.t.node; this.p = p; n.updateWorldMatrix(true, true); this.L = []; const by = {}, hip = p.b.pelvis.getWorldPosition(new V()).y - p.p.y;
    this.hip = hip; const axis = new V(-v.z, 0, v.x).normalize(), wy = (Math.random() - .5) * 3 * spin;
    for (const [name, up, kg, r, end, stiff] of LIMBS) {
      const b = p.b[name], at = b.getWorldPosition(new V()), q = b.getWorldQuaternion(new Q()), body = g.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation(q).setLinearDamping(.08).setAngularDamping(1.1).setCcdEnabled(name === 'pelvis' || name === 'spine_02')), D = R.ColliderDesc; let c;
      const e = end && (end === 'hand' ? null : p.b[end]), to = e ? b.worldToLocal(e.getWorldPosition(new V())) : null;
      if (name === 'head') c = D.ball(r).setTranslation(0, .09, 0); else if (name === 'pelvis') c = D.capsule(.055, r).setRotation(new Q().setFromUnitVectors(UP, new V(0, 0, 1)));
      else { const d = to || b.children[0]?.position.clone() || new V(0, -.25, 0), l = Math.max(.08, d.length() + (end === 'hand' ? .1 : name.startsWith('calf') ? .05 : name === 'spine_02' ? -.08 : 0)); d.normalize(); c = D.capsule(Math.max(.01, l / 2 - r * .8), r).setTranslation(d.x * l / 2, d.y * l / 2, d.z * l / 2).setRotation(new Q().setFromUnitVectors(UP, d)); }
      const k = g.world.createCollider(c.setMass(kg).setFriction(.75).setRestitution(.05).setCollisionGroups(g.GROUP.fallen), body); g.byCollider.set(k.handle, p.t);
      const h = at.y - p.p.y, low = clamp(1.25 - h * .38, .6, 1.25); body.setLinvel({ x: v.x * low, y: v.y * (h > .5 ? 1 : .6), z: v.z * low }, true); body.setAngvel({ x: axis.x * -.6 * spin, y: wy, z: axis.z * -.6 * spin }, true);
      const s = by[name] = { name, bone: b, body, col: k, kg, p0: at.clone(), q0: q.clone(), p1: at, q1: q }; this.L.push(s);
      if (up) { const a = by[up], on = at.clone().sub(a.p1).applyQuaternion(a.q1.clone().invert()), zero = { x: 0, y: 0, z: 0 }; let j; if (Array.isArray(stiff)) { j = R.JointData.revolute(on, zero, { x: 0, y: 0, z: 1 }); j.limitsEnabled = true; j.limits = stiff; j = g.world.createImpulseJoint(j, a.body, body, true); } else { j = g.world.createImpulseJoint(R.JointData.spherical(on, zero), a.body, body, true); for (const ax of [R.JointAxis.AngX, R.JointAxis.AngY, R.JointAxis.AngZ]) j.rawSet.jointConfigureMotorPosition(j.handle, ax, 0, stiff, Math.sqrt(stiff) * 1.5); } j.setContactsEnabled(false); }
    }
    this.by = by;
  }
  step() { for (const s of this.L) { s.p0.copy(s.p1); s.q0.copy(s.q1); const t = s.body.translation(), r = s.body.rotation(); s.p1.set(t.x, t.y, t.z); s.q1.set(r.x, r.y, r.z, r.w); } }
  get at() { return this.by.pelvis.p1; }
  speed() { const v = this.by.pelvis.body.linvel(); return Math.hypot(v.x, v.y, v.z); }
  push(v) { for (const s of this.L) { const o = s.body.linvel(); s.body.setLinvel({ x: o.x + v.x, y: o.y + v.y, z: o.z + v.z }, true); } }
  hit(at, d, f) { let b = this.L[0], m = 1e9; for (const s of this.L) { const q = s.p1.distanceToSquared(at); if (q < m) { m = q; b = s; } } b.body.applyImpulseAtPoint({ x: d.x * f, y: d.y * f, z: d.z * f }, at, true); }
  data(a = 1) { const o = [], p = new V(), q = new Q(); p.lerpVectors(this.by.pelvis.p0, this.by.pelvis.p1, a); o.push(p.x, p.y, p.z); for (const s of this.L) { q.copy(s.q0).slerp(s.q1, a); o.push(q.x, q.y, q.z, q.w); } return o; }
  free() { const g = this.g; for (const s of this.L) { g.byCollider.delete(s.col.handle); g.world.removeRigidBody(s.body); } this.L = []; }
}
export function pose(p, d, hip) { // puts the skeleton where the fallen body is. d: hips, then one turn for each limb
  const n = p.t.node, q = new Q(), w = new Q(); n.position.set(d[0], d[1] - hip, d[2]); n.quaternion.setFromAxisAngle(UP, p.yaw); n.updateMatrixWorld(); const B = p.b.pelvis; B.position.copy(B.parent.worldToLocal(new V(d[0], d[1], d[2])));
  LIMBS.forEach(([name], i) => { const b = p.b[name]; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(w); q.fromArray(d, 3 + i * 4); b.quaternion.copy(w.invert().multiply(q)); });
}
export const mixPose = (a, b, f) => { const o = [], q = new Q(), r = new Q(); for (let i = 0; i < 3; i++) o.push(a[i] + (b[i] - a[i]) * f); for (let i = 3; i < a.length; i += 4) { q.fromArray(a, i).slerp(r.fromArray(b, i), f); o.push(q.x, q.y, q.z, q.w); } return o; };
export const limbs = LIMBS.map(l => l[0]);

// ---------- water ----------
export class Pools {
  constructor(g) { this.g = g; this.P = g.things.filter(t => t.kind === 'water'); this.seen = new Map(); this.T = 0; }
  get any() { return this.P.length > 0; }
  top(p, who) { // the height of the water over this spot, or nothing when it's dry
    for (const t of this.P) { if (t.gone || t.hidden) continue; const s = t.def.size, q = p.clone().sub(t.p1).applyQuaternion(t.q1.clone().invert()); if (Math.abs(q.x) > s[0] / 2 || Math.abs(q.z) > s[2] / 2) continue; const y = t.p1.y; if (p.y > y + 2 || y - p.y > 40) continue; if (y - p.y < .4) return y;
      let k = this.seen.get(who); if (!k || this.g.time - k.at > .3) { const R = this.g.R, h = this.g.world.castRay(new R.Ray({ x: p.x, y: p.y + .1, z: p.z }, UP), y - p.y - .1, true, R.QueryFilterFlags.ONLY_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS, this.g.GROUP.solid); this.seen.set(who, k = { at: this.g.time, roof: !!h }); } if (!k.roof) return y; } return null; // a roof in between: this is a room under a pool, not the pool
  }
  float(body, who, pts, vol, size, mass, leak = 0) { // pushes up at a few points, and slows what moves through the water
    const G = this.g.w.gravity; let wet = 0, deep = 0; for (const p of pts) { const y = this.top(p, who); if (y === null) continue; const f = clamp((y - p.y) / size + .5, 0, 1); if (!f) continue; wet += f / pts.length; deep = Math.max(deep, y - p.y); const u = 1000 * G * vol * (1 - leak) / pts.length * f * DT; body.applyImpulseAtPoint({ x: 0, y: u, z: 0 }, p, true); }
    if (wet) { const v = body.linvel(), l = Math.hypot(v.x, v.y, v.z), k = Math.exp(-DT * wet * (.7 + l * .32) * clamp(vol * 1000 / mass, .35, 3)), a = body.angvel(), r = Math.exp(-DT * wet * 2.4); body.setLinvel({ x: v.x * k, y: v.y * Math.exp(-DT * Math.min(1, wet * 3) * (.8 * Math.sqrt(1000 * G * vol / size / mass) + 1 + l * .3)), z: v.z * k }, true); body.setAngvel({ x: a.x * r, y: a.y * r, z: a.z * r }, true); this.splash(who, wet, l, pts[0]); } else if (who.wet) who.wet = 0; return { wet, deep };
  }
  splash(who, wet, v, p) { const was = who.wet || 0; who.wet = wet; if (v > 2.5 && (!was || v > 5 && this.g.time - (who.splT || 0) > .09)) { const first = !was && this.g.time - (who.splT || -9) > .4; who.splT = this.g.time; const y = this.top(p, who); if (y === null) return; this.g.fx.splash(new V(p.x, y, p.z), clamp(v / 9, .3, 1.6) * (first ? 1 : .35), first ? 16 : 3); if (first) this.g.audio.play('splash', p, clamp(v / 10, .3, 1)); } }
  step() {
    if (!this.any) return; for (const t of this.g.things) {
      if (t.person?.limp) { for (const s of t.person.limp.L) { const y = this.top(s.p1, t); if (y === null) continue; const f = clamp((y - s.p1.y) / .25 + .5, 0, 1); if (!f) continue; const v = s.body.linvel(), k = Math.exp(-DT * 3 * f); s.body.setLinvel({ x: v.x * k, y: v.y * k + this.g.w.gravity * 1.06 * f * DT, z: v.z * k }, true); } continue; }
      if (t.car) { const c = t.car, [L, H, W] = c.size, pts = [[.36, .36], [.36, -.36], [-.36, .36], [-.36, -.36]].map(([x, z]) => new V(x * L, H * .42, z * W).applyQuaternion(c.q).add(c.p)); const r = this.float(t.body, t, pts, L * H * W * .36, H, c.mass, (c.flood || 0) * .8); c.soaked = r.wet; if (r.wet > .25) { c.flood = Math.min(1, (c.flood || 0) + DT * r.wet / 5); c.rest = 0; } else if (c.flood) c.flood = Math.max(0, c.flood - DT / 4); c.under = r.deep > H * .6 ? (c.under || 0) + DT : 0; if (c.under > 3.5) { c.under = 0; c.flood = 0; if (this.g.isMine(t) && t === this.g.me) { this.g.after(0, () => this.g.respawn()); } else c.reset(); } continue; }
      const b = t.body; if (!b || t.person || !b.isDynamic() || b.isSleeping()) continue; const { h } = t.box(), c = t.center(), ax = [new V(h.x, 0, 0), new V(0, h.y, 0), new V(0, 0, h.z)].map(v => v.applyQuaternion(t.q1)), size = 2 * ax.reduce((a, v) => a + Math.abs(v.y), 0), flat = ax.sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z)), k = t.kind === 'ball' ? .05 : .7, P = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => c.clone().addScaledVector(flat[0], i * k).addScaledVector(flat[1], j * k));
      this.float(b, t, P, 8 * h.x * h.y * h.z * ({ ball: .524, cylinder: .785, cone: .262, model: .5 }[t.kind] || 1), Math.max(.05, size), t.mass || 50);
    }
  }
}

// ---------- hinges, ropes and springs ----------
export class Ties {
  constructor(g) { this.g = g; this.L = []; for (const t of g.things) for (const a of t.def.abilities) if (a.type === 'joined') this.add(t, a); }
  add(t, a) {
    const g = this.g, R = g.R, W = g.world, o = a.to && a.to !== 'me' ? g.things.find(k => k.name === a.to) : null; if (!t.body?.isDynamic()) return g.tell('warn', `${t.name} has to be able to move before it can be joined. Set When hit to Can be knocked around`); if (a.to && a.to !== 'me' && !o?.body) g.tell('warn', `${t.name} should be joined to ${a.to}, but that isn't there or can't be touched`);
    const { h, c } = t.box(), E = { middle: [0, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0], front: [1, 0, 0], back: [-1, 0, 0], left: [0, 0, -1], right: [0, 0, 1] }[a.edge] || [0, 0, 0], own = new V(c.x + E[0] * h.x, c.y + E[1] * h.y, c.z + E[2] * h.z), at = own.clone().applyQuaternion(t.q1).add(t.p1); let body = o?.body, far, held = false;
    if (!body) { const p = at.clone(); if (a.how === 'rope' || a.how === 'spring') p.y += a.length; body = W.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(p.x, p.y, p.z)); held = true; far = new V(); } else if (a.how === 'rope' || a.how === 'spring') { const k = o.center(); far = k.sub(o.p1).applyQuaternion(o.q1.clone().invert()); } else far = at.clone().sub(o.p1).applyQuaternion(o.q1.clone().invert());
    const oq = o && body === o.body ? o.q1.clone() : new Q(), inv = oq.clone().invert(); let d; if (a.how === 'rope') d = R.JointData.rope(Math.max(.1, held ? a.length : far.clone().applyQuaternion(oq).add(o.p1).distanceTo(at)), far, own); else if (a.how === 'spring') d = R.JointData.spring(Math.max(0, held ? a.length : far.clone().applyQuaternion(oq).add(o.p1).distanceTo(at)), (t.mass || 50) * a.stiff * 4, (t.mass || 50) * a.stiff * .12, far, own);
    else if (a.how === 'hinge') { const x = new V(...({ up: [0, 1, 0], side: [0, 0, 1], front: [1, 0, 0] }[a.axis] || [0, 1, 0])), f1 = inv.clone().multiply(t.q1), ax1 = x.clone().applyQuaternion(f1); d = R.JointData.revoluteWithAxes(far, own, ax1, x); }
    else d = R.JointData.fixed(far, inv.clone().multiply(t.q1), own, new Q()); const j = W.createImpulseJoint(d, body, t.body, true); if (a.how !== 'rope' && a.how !== 'spring') j.setContactsEnabled(false); const k = { j, t, o, a, own, far, body, held, oq0: inv.clone().multiply(t.q1), ax: a.how === 'hinge' ? { up: UP, side: new V(0, 0, 1), front: new V(1, 0, 0) }[a.axis] || UP : null }; t.tied = true;
    if (a.how === 'rope' || a.how === 'spring') { k.line = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1, 6), new THREE.MeshStandardMaterial({ color: a.how === 'rope' ? '#3b3631' : '#8d9496', roughness: .7, metalness: a.how === 'rope' ? 0 : .8 })); k.line.castShadow = true; g.scene.add(k.line); } this.L.push(k);
  }
  step() { // doors that close by themselves
    for (const k of this.L) { if (k.cut) continue; if (k.t.gone || k.o?.gone) { this.cut(k); continue; } if (!k.ax || !(k.a.closes > 0) || k.t.body.isSleeping()) continue; const base = k.held ? new Q() : k.o.q1, off = base.clone().multiply(k.oq0).invert().multiply(k.t.q1), ang = 2 * Math.atan2(off.x * k.ax.x + off.y * k.ax.y + off.z * k.ax.z, off.w), an = Math.atan2(Math.sin(ang), Math.cos(ang)), w = k.ax.clone().applyQuaternion(k.t.q1), av = k.t.body.angvel(), sp = av.x * w.x + av.y * w.y + av.z * w.z, { h } = k.t.box(), I = (k.t.mass || 50) * (Math.max(h.x, h.z) ** 2) * 1.33; k.t.body.applyTorqueImpulse(w.multiplyScalar((-an * k.a.closes * 6 - sp * Math.sqrt(k.a.closes) * 2.4) * I * DT), Math.abs(an) > .01 || Math.abs(sp) > .02); }
  }
  hit(t, f) { for (const k of this.L) if (!k.cut && k.t === t && k.a.force > 0 && f > k.a.force) { this.g.after(0, () => this.cut(k)); } }
  cut(k) { if (k.cut) return; k.cut = true; if (this.g.world) { try { this.g.world.removeImpulseJoint(k.j, true); } catch { } } if (k.line) this.g.scene.remove(k.line); }
  draw() { const d = new V(); for (const k of this.L) { if (!k.line || k.cut) continue; const n = k.t.node, a = k.own.clone().applyQuaternion(n.quaternion).add(n.position), b = k.held ? new V().copy(k.body.translation()) : k.far.clone().applyQuaternion(k.o.node.quaternion).add(k.o.node.position); d.subVectors(b, a); const l = d.length() || .01; k.line.position.copy(a).addScaledVector(d, .5); k.line.scale.set(1, l, 1); k.line.quaternion.setFromUnitVectors(UP, d.divideScalar(l)); } }
}

// ---------- things that stand until something hits them ----------
export function topple(g, t, v, at) { // turns a fixed post, lamp or sign into a loose one. v: how fast what hit it was going
  if (t.fell_ || t.gone) return; t.fell_ = true; const R = g.R, b = t.body, { h, c } = t.box(), m = t.mass; if (t.unbatch) t.unbatch(); g.rec?.stood(t);
  while (b.numColliders()) { const k = b.collider(0); g.byCollider.delete(k.handle); g.world.removeCollider(k, false); }
  b.setBodyType(R.RigidBodyType.Dynamic, true); const thin = Math.min(h.x, h.z) < h.y * .35, D = R.ColliderDesc, cols = thin ? [D.cuboid(Math.min(h.x, .12), h.y * .97, Math.min(h.z, .12)).setTranslation(h.x > .5 ? 0 : c.x, c.y, h.z > .5 ? 0 : c.z), D.cuboid(h.x, h.y * .03, h.z).setTranslation(c.x, c.y + h.y * .96, c.z)] : [D.cuboid(h.x * .96, h.y * .97, h.z * .96).setTranslation(c.x, c.y, c.z)];
  for (const k of cols) { const q = g.world.createCollider(k.setDensity(0).setFriction(.6).setRestitution(.1).setCollisionGroups(g.GROUP.moves).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(m * 60), b); g.byCollider.set(q.handle, t); }
  b.setAdditionalMassProperties(m, { x: thin && h.x > .5 ? 0 : c.x, y: c.y * .9, z: thin && h.z > .5 ? 0 : c.z }, { x: m / 3 * (h.y * h.y + .05), y: m / 3 * (h.x * h.x + h.z * h.z + .05), z: m / 3 * (h.y * h.y + .05) }, { x: 0, y: 0, z: 0, w: 1 }, true); b.enableCcd(true); b.setAngularDamping(.25); t.snap();
  if (v) { const l = Math.min(1, 16 / (v.length() || 1)), w = .55 * l / Math.max(.6, h.y); b.setLinvel({ x: v.x * .55, y: .8 + Math.hypot(v.x, v.z) * .05, z: v.z * .55 }, true); b.setAngvel({ x: -v.z * w, y: (Math.random() - .5) * .6, z: v.x * w }, true); } for (let i = 0; i < b.numColliders(); i++) { const k = b.collider(i); k.setCollisionGroups(((2 << 16) | (0xffff ^ 4)) >>> 0); g.after(.45, () => { if (!t.gone && k.isValid()) k.setCollisionGroups(g.GROUP.moves); }); } for (const l of g.things) if (l.kind === 'light' && !l.gone && l.p1.distanceTo(t.p1) < h.y * 2 + 1 && Math.hypot(l.p1.x - t.p1.x, l.p1.z - t.p1.z) < Math.max(h.x, h.z) * 2 + .6) { l.node.visible = false; l.hidden = true; }
  g.fx.sparks(at || t.center(), 14);
}
