// Cars: springs, tyres, gears, crash damage and the computer driver.
import * as THREE from 'three';
import { noise } from './build.js';
const V = THREE.Vector3, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const W1 = new THREE.Quaternion(), G = [3.1, 2.05, 1.5, 1.16, .93, .76], FINAL = 3.5, REDLINE = 6900, IDLE = 850;
const torque = r => r < IDLE ? .6 : clamp(.62 + .55 * Math.sin(clamp((r - 700) / 7600, 0, 1) * Math.PI) - (r > 6200 ? (r - 6200) / 1900 : 0), 0, 1.2);
const SURF = { normal: 1, asphalt: 1, concrete: 1, wood: .9, dirt: .72, grass: .62, sand: .5, snow: .4, ice: .16, sticky: 1.6, grid: 1 };

export class Car {
  constructor(game, thing, parts) {
    const o = thing.def, R = game.R; this.game = game; this.t = thing; this.o = o; this.parts = parts; thing.car = this;
    const b = parts.box, L = b.max.x - b.min.x, H = b.max.y - b.min.y, W = Math.min(b.max.z - b.min.z, 2.6); this.size = [L, H, W];
    const body = this.body = thing.body = game.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...o.pos).setRotation(thing.node.quaternion).setCcdEnabled(true).setAngularDamping(.25).setCanSleep(false));
    const m = this.mass = Math.max(200, o.weight), rw = parts.wheels[0].userData.r, y0 = Math.max(.2, rw * .62), belt = H * .62, cy = rw + .1;
    const add = (hx, hy, hz, x, y) => { const c = game.world.createCollider(R.ColliderDesc.roundCuboid(Math.max(.05, hx - .07), Math.max(.03, hy - .07), Math.max(.05, hz - .07), .07).setTranslation(x, y, 0).setDensity(0).setFriction(.22).setRestitution(.12).setCollisionGroups(game.GROUP.car).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(m * 25), body); game.byCollider.set(c.handle, thing); return c; };
    this.colliders = [add(L / 2 - .03, (belt - y0) / 2, W / 2 - .04, (b.max.x + b.min.x) / 2, (belt + y0) / 2), add(L * .2, (H - belt) / 2 + .06, W * .39, (b.max.x + b.min.x) / 2 - L * .05, (H + belt) / 2 - .06)];
    body.setAdditionalMassProperties(m, { x: 0, y: cy, z: 0 }, { x: m / 12 * (H * H + W * W) * 1.15, y: m / 12 * (L * L + W * W) * .95, z: m / 12 * (L * L + H * H) }, { x: 0, y: 0, z: 0, w: 1 }, true);
    this.wheels = parts.wheels.map(n => { const p = n.position, front = p.x > 0; n.rotation.order = 'YXZ'; return { n, r: n.userData.r, w: n.userData.w, at: p.clone(), front, left: p.z < 0, w_: 0, spin: 0, comp: 0, slip: 0, N: 0, on: false, steer: 0, drive: o.drive === 'all' || (o.drive === 'front') === front }; });
    this.base = Math.abs(this.wheels[0].at.x - this.wheels[2].at.x) || 2.6; this.sag = .11; this.droop = .15; this.k = m * 9.8 / 4 / this.sag; this.c = 2 * Math.sqrt(this.k * m / 4);
    const sp = this.sp = o.sp || {}; this.red = sp.redline || REDLINE; const rk = this.rk = this.red / REDLINE, wide = sp.spread || 1; this.G = G.map((g, i) => i ? g * (1 + (1 / wide - 1) * i / 5) : g * (sp.first || 1)); this.final = FINAL * (sp.final || 1); this.shiftT = sp.shiftTime || .16; this.bite = sp.bite || 1; this.warm = 1; this.temp = 82; this.hot = 0; this.hold = false; this.clutch = false; this.kick = 0; // hold: kept still on the line; clutch: the engine turns free
    this.nDrive = this.wheels.filter(w => w.drive).length; this.tq = o.power * 745.7 / (5600 * rk * Math.PI / 30) / 1.1;
    this.gear = 1; this.rpm = IDLE; this.steer = 0; this.shift = 0; this.load = 0; this.nitro = o.nitro; this.damage = 0; this.dead = false; this.in = { gas: 0, brake: 0, steer: 0, hand: 0, nitro: 0 }; this.flip = 0; this.stuck = 0; this.back = 0; this.air = 0; this.boosted = 0; this.lastHit = -9;
    this.Iy = m / 12 * (L * L + W * W) * .95; this.rest = 0; this.tow = 1; this.nearGround = new R.Cylinder(1, 1); this.lie = new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), Math.PI / 2);
    this.p = new V(); this.q = new THREE.Quaternion(); this.v = new V(); this.f = new V(); this.u = new V(); this.s = new V(); this.speed = 0; this.surface = 'normal'; this.lane = (Math.random() - .5) * .5; this.mood = .94 + Math.random() * .1;
    if (o.lights) this.lamps();
  }
  lamps() { const b = this.parts.box; for (const z of [-.6, .6]) { const l = new THREE.SpotLight('#ffedcc', 380, 75, .5, .6, 1.45); l.position.set(b.max.x - .1, .7, z); l.target.position.set(b.max.x + 14, -.1, z * 1.6); l.shadow.camera.near = .7; l.shadow.bias = -.0008; l.shadow.normalBias = .03; l.shadow.radius = 1.6; this.parts.body.add(l, l.target); (this.beams ||= []).push(l); } }
  asleep() { // a parked car costs nothing until something touches it
    const i = this.in, b = this.body; if (i.gas || i.brake || i.steer || i.nitro || this.hold || this.boosted > 0) { this.rest = 0; return false; } if (this.rest > 1) { if (b.isSleeping()) return true; this.rest = 0; return false; }
    if (this.contacts === 4 && this.still !== false && this.v.lengthSq() < .004 && Math.abs(b.angvel().y) < .03) { this.rest += 1 / 120; if (this.rest > 1) { b.setLinvel({ x: 0, y: 0, z: 0 }, false); b.setAngvel({ x: 0, y: 0, z: 0 }, false); b.sleep(); return true; } } else this.rest = 0; return false;
  }
  read() { const b = this.body, t = b.translation(), r = b.rotation(), v = b.linvel(); this.p.set(t.x, t.y, t.z); this.q.set(r.x, r.y, r.z, r.w); this.v.set(v.x, v.y, v.z); this.f.set(1, 0, 0).applyQuaternion(this.q); this.u.set(0, 1, 0).applyQuaternion(this.q); this.s.set(0, 0, 1).applyQuaternion(this.q); this.speed = this.v.dot(this.f); }
  step(dt) {
    if (this.asleep()) return; this.read(); const { body, game, o } = this, i = this.in, R = game.R, vf = this.speed, va = Math.abs(vf), hurt = this.dead ? 0 : 1 - this.damage * .45, com = body.worldCom(), C = new V(com.x, com.y, com.z), av = body.angvel(), W = new V(av.x, av.y, av.z);
    // forward and reverse share the same two pedals
    let gas = i.gas, brk = i.brake, rev = false; if (vf < 1.5 && i.brake > .05 && i.gas < .05) { rev = true; gas = i.brake; brk = 0; } else if (vf < -1 && i.gas > .05) { brk = i.gas; gas = 0; } if (game.frozen) { this.rev_ = gas; gas = 0; brk = 1; rev = false; }
    const lim = Math.min(.62, Math.atan(this.base * 11 * o.grip / Math.max(9, vf * vf)) * 1.25 + .05), slide = va > 5 ? Math.atan2(this.v.dot(this.s), va) : 0;
    const want = clamp(i.steer * lim + clamp(slide, -.5, .5) * .75 * o.assist * (vf > 0 ? 1 : 0), -.62, .62); this.steer += clamp(want - this.steer, -dt * 3.6, dt * 3.6);
    // engine
    if (this.shift > 0) this.shift -= dt; const drv = this.wheels.filter(w => w.drive), ww = drv.reduce((a, w) => a + w.w_, 0) / Math.max(1, drv.length), rk = this.rk, ratio = (rev ? -3.2 : this.G[this.gear - 1]) * this.final, free = Math.abs(ww * ratio) * 30 / Math.PI, launch = Math.max((game.frozen ? this.rev_ || 0 : gas) * 3400 * rk * clamp(1 - va / 9, 0, 1), this.kick * clamp(1 - va / 16, 0, 1)); let rpm = Math.max(IDLE, this.clutch ? 0 : free, launch); if (this.clutch) rpm = IDLE + gas * ((this.sp.control ? .64 : 1.02) * this.red - IDLE); if (this.dead) rpm = 0; if (va > 16) this.kick = 0;
    this.rpm += (Math.min(rpm, this.red + 150) - this.rpm) * Math.min(1, dt * (this.clutch ? 5 : 14)); if (!rev && this.shift <= 0 && !this.manual) { const g = this.G, road = va / this.wheels[2].r * g[this.gear - 1] * this.final * 30 / Math.PI; if (road > 6250 * rk && this.gear < g.length) { this.gear++; this.shift = this.shiftT; } else if (this.gear > 1 && road < (2900 + gas * 900) * rk && road * g[this.gear - 2] / g[this.gear - 1] < 5900 * rk) { this.gear--; this.shift = .1; } } if (rev) this.gear = 1;
    this.rev = rev; const fr = this.rpm / this.red, up = clamp((fr - .65) / .2, 0, 1); let T = gas * torque(this.rpm / rk) * this.tq * hurt * (this.shift > 0 ? .15 : 1) * (free > this.red ? 0 : 1) * lerp(this.sp.low || 1, this.sp.high || 1, up * up * (3 - 2 * up)) * (this.temp > 115 ? .75 : 1); if (this.bog > 0) { this.bog -= dt; T *= .6; } if (this.clutch) T = 0; if (this.soaked > .5) T = 0; if (this.sp.heat) this.warmUp(dt, gas, fr); this.load = lerp(this.load, this.shift > 0 ? 0 : gas, dt * 12);
    this.nos = i.nitro && this.nitro > 0 && !this.dead && !rev && !game.frozen; if (this.nos) { this.nitro = Math.max(0, this.nitro - dt); T *= 1.25 * (this.sp.nosPow ? 1 + (this.sp.nosPow - 1) * .3 : 1); } 
    this.round = !this.street && game.cars.length < 24 && va > .5; let contacts = 0, moving = false; const imp = (f, at) => body.applyImpulseAtPoint({ x: f.x * dt, y: f.y * dt, z: f.z * dt }, { x: at.x, y: at.y, z: at.z }, true);
    this.squeal = 0; const reach = .35;
    for (const w of this.wheels) { // where the ground is under each wheel
      const at = w.at.clone().applyQuaternion(this.q).add(this.p), o0 = at.clone().addScaledVector(this.u, reach), down = { x: -this.u.x, y: -this.u.y, z: -this.u.z }; const wr = w.off ? w.r * .5 : w.r; let hit = game.world.castRayAndGetNormal(new R.Ray(o0, down), reach + wr + this.droop, true, R.QueryFilterFlags.EXCLUDE_SENSORS, game.GROUP.ray, undefined, body);
      if (this.round && !w.off) { const sh = this.nearGround; sh.halfHeight = w.w * .32; sh.radius = w.r; const k = game.world.castShape(o0, W1.copy(this.q).multiply(this.lie), down, sh, 0, reach + this.droop, false, R.QueryFilterFlags.EXCLUDE_SENSORS, game.GROUP.ray, undefined, body), up = k && k.normal1.x * this.u.x + k.normal1.y * this.u.y + k.normal1.z * this.u.z; if (k && k.time_of_impact > .001 && up > .3 && (!hit || k.time_of_impact + w.r < hit.timeOfImpact - .004)) hit = { timeOfImpact: k.time_of_impact + w.r, normal: k.normal1, collider: k.collider, at: k.witness1 }; }
      w.pcomp = w.comp; w.on = !!hit; if (!hit) { w.comp = Math.max(0, w.comp - dt * 3); w.N = 0; w.hit = null; continue; }
      w.d = hit.timeOfImpact; w.comp = reach + wr + this.droop - w.d; w.hit = hit; w.nrm = new V(hit.normal.x, hit.normal.y, hit.normal.z); if (w.nrm.dot(this.u) < 0) w.nrm.negate(); if (hit.at) w.nrm.addScaledVector(this.u, 1).normalize(); w.pt = hit.at ? new V(hit.at.x, hit.at.y, hit.at.z) : o0.addScaledVector(this.u, -w.d); w.o = at; contacts++;
    }
    for (let a = 0; a < 4; a++) {
      const w = this.wheels[a], mate = this.wheels[a ^ 1]; let Tw = w.drive && !w.off ? T * ratio / this.nDrive * .9 : 0; if (w.off) w.w_ = 0;
      if (!w.on) { w.slip = 0; w.w_ += Tw / 3 * dt; w.w_ *= 1 - dt * .4; if (i.hand && !w.front || brk > .3) w.w_ *= 1 - Math.min(1, dt * 20); w.w_ = clamp(w.w_, -260, 260); w.spin += w.w_ * dt; continue; }
      const arm = w.pt.clone().sub(C), vel = W.clone().cross(arm).add(this.v), other = game.byCollider.get(w.hit.collider.handle), hb = w.hit.collider.parent(); if (other?.vel) vel.sub(other.vel);
      const cv = clamp((w.comp - w.pcomp) / dt, -4, 4); let N = this.k * (w.comp - (this.droop - this.sag)) + this.c * (cv > 0 ? .5 * Math.min(cv, .5) + .1 * Math.max(0, cv - .5) : .85 * Math.max(cv, -1.2) + .3 * Math.min(0, cv + 1.2)) + this.k * (w.front ? .3 : .22) * (w.comp - (mate.on ? mate.comp : 0)); const end = w.comp - this.droop - .1; if (end > 0) N += this.k * (4 * end + 90 * end * end) * (cv < 0 ? .4 : 1) + this.c * .3 * clamp(cv, 0, 1.5); N = clamp(N, 0, this.mass * 9.8 * 4.5); w.N = N;
      imp(w.nrm.clone().multiplyScalar(N), w.pt); if (hb && !hb.isFixed()) moving = true; if (hb && hb.isDynamic()) hb.applyImpulseAtPoint({ x: 0, y: -N * dt, z: 0 }, w.pt, true);
      const st = (w.front ? this.steer : 0) + (w.toe || 0), fw = this.f.clone().multiplyScalar(Math.cos(st)).addScaledVector(this.s, Math.sin(st)); fw.addScaledVector(w.nrm, -fw.dot(w.nrm)).normalize(); const sd = new V().crossVectors(fw, w.nrm).normalize(), vx = vel.dot(fw), vy = vel.dot(sd);
      const surf = game.surfaceOf(other, w.hit); w.surf = surf; let mu = 1.18 * o.grip * (w.drive ? this.warm : 1) * (game.gripAt ? game.gripAt(surf, this, w) : 1) * (SURF[surf] ?? 1) * clamp(1.12 - .12 * N / (this.mass * 2.45), .8, 1.1); const J = w.drive ? 2.6 : 1.3, r = w.r;
      const slipv = w.w_ * r - vx; const tc = this.hold ? 0 : Math.min(1, o.assist * (1 + (this.bite - 1) * .25)); if (w.drive && Tw && tc > 0) Tw *= 1 - tc * clamp((Math.abs(slipv) - 1.2 - va * .05) / 3, 0, .96);
      let lock = i.hand && !w.front; if (lock) mu *= .72;
      const Bt = lock ? 1e5 : brk * this.mass * (w.front ? 3.4 : 2.2) * r * (this.sp.brake || 1) + 12 + (w.drive && gas < .05 && !this.clutch && !rev && va > 2 ? this.tq * .1 * fr * ratio / this.nDrive : 0) + (w.toe ? Math.abs(w.toe) * 900 : 0); w.w_ += Tw / J * dt; { const dw = Bt / J * dt; w.w_ = Math.abs(w.w_) < dw ? 0 : w.w_ - Math.sign(w.w_) * dw; }
      const s2 = w.off ? -vx * .9 : w.w_ * r - vx, me = this.mass / 4, sat = x => { x = Math.min(x, 1.5); return x < 1 ? x * (1.5 - .5 * x * x) : 1; };
      // one tyre, one amount of grip: what goes into pulling or stopping is missing from turning
      const cap = mu * N * (w.off ? .55 : 1), xs = clamp(s2 / (.5 + va * .07), -1.7, 1.7), al = Math.atan2(Math.abs(vy), Math.abs(vx) + .6), ys = clamp(al / .13, 0, 3) * -Math.sign(vy), mix = Math.hypot(xs, ys) || 1e-6, sl = Math.hypot(s2, vy), fall = lerp(1, clamp((w.front ? .82 : .86) * Math.pow(this.bite, .3), .72, .95), clamp((sl - 2.5) / 9, 0, 1)), F = cap * sat(mix) * fall;
      const mx = Math.abs(s2) / (dt * (r * r / J + 1.6 / me)), my = Math.abs(vy) * me * .55 / dt; let Fx = clamp(F * xs / mix, -mx, mx), Fy = clamp(F * ys / mix, -my, my);
      w.w_ -= Fx * r / J * dt; w.w_ = clamp(w.w_, -320, 320); w.spin += w.w_ * dt; w.slip = N > 200 ? Math.max(0, sl - 2.4) : 0; if (surf !== 'dirt' && surf !== 'grass' && surf !== 'sand' && surf !== 'snow') this.squeal = Math.max(this.squeal, w.slip);
      const at = w.pt.clone().addScaledVector(w.nrm, r * .3); imp(fw.multiplyScalar(Fx).addScaledVector(sd, Fy), at);
    }
    for (const [a, b] of [[0, 1], [2, 3]]) { const x = this.wheels[a], y = this.wheels[b]; if (x.drive && !x.off && !y.off) { const m = (x.w_ + y.w_) / 2, k = Math.min(1, dt * (4 + gas * 14)); x.w_ += (m - x.w_) * k; y.w_ += (m - y.w_) * k; } }
    const ring = this.wheels[0].on && game.byCollider.get(this.wheels[0].hit.collider.handle); if (ring && ring.def.kind === 'loop') this.ride(ring, W.dot(this.u), dt); this.still = !moving; if (contacts > 2 && va > 5 && vf > 0 && o.assist > 0) this.steady(dt, slide, W.dot(this.u), i, gas);
    this.was = { x: av.x, y: av.y, z: av.z }; this.draft(dt, va);
    const wind = this.game.weather?.blow(); if (wind) { const r = this.v.clone().sub(wind), k = .42 * (this.sp.drag || 1), F = this.v.clone().multiplyScalar(this.v.length()).sub(r.clone().multiplyScalar(r.length())).multiplyScalar(k), side = F.dot(this.s); F.addScaledVector(this.s, side * 1.5).setY(0); imp(F, C); }
    this.contacts = contacts; const drag = .42 * this.tow * this.v.length() * (this.sp.drag || 1) + (this.chuteOut ? 5.5 * this.v.length() : 0); imp(this.v.clone().multiplyScalar(-drag - (contacts ? 9 : 0)), C); if (contacts > 1) imp(this.u.clone().multiplyScalar(-vf * vf * .9), C);
    if (this.nos) imp(this.f.clone().multiplyScalar(this.mass * 5.2 * (this.sp.nosPow || 1)), C.clone().addScaledVector(this.u, -.1));
    if (!contacts) { this.air += dt; const k = this.mass * 1.1 * dt; body.applyTorqueImpulse(this.s.clone().multiplyScalar((i.brake - i.gas) * k * .8).addScaledVector(this.f, i.steer * k * .7), true); } else { if (this.air > .7 && this.t === game.me) game.fire(this.t, 'landed', { seconds: this.air }); this.air = 0; }
    if (this.u.y < .25 && this.v.length() < 2) { this.flip += dt; if (this.flip > 2.2) this.reset(); } else this.flip = 0;
    if (this.boosted > 0) this.boosted -= dt; if (this.hold) { const q = body.linvel(); body.setLinvel({ x: 0, y: q.y, z: 0 }, true); const a = body.angvel(); body.setAngvel({ x: a.x, y: 0, z: a.z }, true); }
  }
  ride(t, yaw, dt) { // a loop comes out beside where it went in, so lean the car across as it goes round
    const [l, h, w] = t.def.size, inv = t.q1.clone().invert(), p = this.p.clone().sub(t.p1).applyQuaternion(inv), f = this.f.clone().applyQuaternion(inv), s = this.s.clone().applyQuaternion(inv); let a = Math.atan2(p.x * h / l, -p.y) / (Math.PI * 2); if (a < 0) a += 1; if (Math.abs(a - .5) > .47 || Math.abs(s.z) < .5) return;
    const way = f.x * Math.cos(a * 6.283) + f.y * Math.sin(a * 6.283) > 0 ? 1 : -1, want = clamp(way * w / 2 / (Math.PI * h) + ((a - .5) * w / 2 - p.z) * .06, -.16, .16), turn = clamp(-(want - f.z) * 7 / s.z, -1.2, 1.2); this.body.applyTorqueImpulse(this.u.clone().multiplyScalar((turn - yaw) * this.Iy * Math.min(1, dt * 12)), true);
  }
  draft(dt, va) { // tucked in behind another car, the air is easier to push through
    this.airT = (this.airT || 0) - dt; if (this.airT < 0) { this.airT = .1; let best = 0; if (va > 20) for (const c of this.game.cars) { if (c === this || c.speed < 12) continue; const r = c.p.clone().sub(this.p), x = r.dot(this.f), z = Math.abs(r.dot(this.s)); if (x > 2 && x < 26 && z < 1.9 && c.f.dot(this.f) > .85) best = Math.max(best, (1 - (x - 2) / 24) * (1 - z / 1.9 * .6)); } this.draftK = best; } this.tow += (1 - (this.draftK || 0) * .42 - this.tow) * Math.min(1, dt * 3);
  }
  steady(dt, slide, yaw, i, gas) { // helps hold a slide instead of letting it turn into a spin. Steering help in the car's settings sets how much
    const a = this.o.assist, most = lerp(1.25, i.hand ? .95 : gas > .5 ? .62 : .4, a), over = Math.abs(slide) - most, want = clamp(-this.speed * Math.tan(this.steer) / this.base, -2.4, 2.4); let t = 0;
    if (over > 0) t -= Math.sign(slide) * over * 14 * a; if (slide * yaw > 0 && Math.abs(slide) > most * .55) t -= yaw * 5.5 * a * clamp(Math.abs(slide) / most, 0, 1.5); else t += (want - yaw) * clamp(Math.abs(yaw) - Math.abs(want) - .25, 0, 1) * 2.2 * a;
    this.body.applyTorqueImpulse(this.u.clone().multiplyScalar(clamp(t, -9, 9) * this.Iy * dt), true);
  }
  warmUp(dt, gas, fr) { const h = this.sp.heat; let d = gas * (fr > .94 ? 9 : fr > .7 ? 3.2 : .8) * h + (this.nos ? 5 * h : 0) - (this.temp - 80) / 9; this.temp = clamp(this.temp + d * dt, 80, 140); if (this.temp > 115) { this.hot += dt; if (this.temp > 128 && this.hot > 3 && !this.dead) { this.dead = true; this.blown = true; this.damage = Math.max(this.damage, .5); this.game.fire(this.t, 'broken', {}); this.game.fx.burst('fire', this.p.clone().addScaledVector(this.f, this.size[0] * .35).addScaledVector(this.u, .8), 24); this.game.audio.play('explosion', this.p, .6); } } }
  change(by) { // the driver's own gear lever. Says how good the shift was
    const g = this.gear + by, f = this.rpm / this.red; if (g < 1 || g > this.G.length || this.shift > 0 || this.clutch) return ''; if (by < 0 && this.rpm * this.G[g - 1] / this.G[this.gear - 1] > this.red * 1.04) return 'Too fast for that gear'; this.gear = g; this.shift = by > 0 ? this.shiftT * (f > .88 ? .8 : 1) : .1; if (by < 0) return ''; if (f >= .87 && f <= .985) { this.goodShifts = (this.goodShifts || 0) + 1; return 'Perfect shift'; } return f < .87 ? 'Early shift' : 'Late shift'; }
  reset(at) { // back on its wheels, on the road if it has one
    const b = this.body; this.read(); let p = at?.pos || this.p, y = at ? at.yaw : Math.atan2(-this.f.z, this.f.x); if (!at && this.path) { const k = this.path[this.near(this.p)]; if (k.p.distanceTo(this.p) > this.path.w * .6 || p.y < k.p.y - 2) p = k.p; y = Math.atan2(-k.t.z, k.t.x); }
    b.setTranslation({ x: p.x, y: p.y + .7, z: p.z }, true); const q = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), y); b.setRotation(q, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); this.t.snap(); if (this.wheels.some(w => w.off)) { this.game.rec?.log('m', this.t, []); this.refit(); } this.flood = 0; this.rest = 0; this.under = 0; this.flip = 0; this.stuck = 0; this.gear = 1; for (const w of this.wheels) w.w_ = 0;
  }
  draw(dt, a) { for (const w of this.wheels) { const y = w.at.y + clamp(w.comp - this.droop, -this.droop, .16); w.vis = w.vis === undefined ? y : lerp(w.vis, y, Math.min(1, dt * 30)); w.n.position.y = w.vis; w.n.rotation.y = w.front ? -this.steer : 0; w.n.rotation.z = -w.spin; } }

  // ---------- crash damage ----------
  hit(speed, point, dir) { // speed: how much the crash slowed the car, in m/s; dir: which way the push went
    const now = this.game.time; const level = this.game.w.crash || 'full'; if (speed < 2.2 || level === 'none') return; const s = speed / this.o.tough; if (level === 'full') this.bend(s, point, dir); this.damage = Math.min(1, this.damage + Math.max(0, s - 2.5) * .017);
    if (now - this.lastHit > .06) { this.lastHit = now; this.dent(point, dir, clamp(s * .021, 0, .42)); }
    if (this.damage >= 1 && !this.dead) { this.dead = true; this.game.fire(this.t, 'broken', {}); this.game.fx.burst('fire', this.p.clone().addScaledVector(this.f, this.size[0] * .35).addScaledVector(this.u, .8), 20); }
  }
  bend(s, point, dir) { // hard knocks near a wheel bend it, and the hardest take it off
    if (s < 5 || this.street) return; for (const w of this.wheels) { if (w.off) continue; const at = w.at.clone().applyQuaternion(this.q).add(this.p), d = at.distanceTo(point); if (d > w.r + .75) continue; const k = 1 - d / (w.r + .9); w.toe = clamp((w.toe || 0) + (Math.random() < .5 ? -1 : 1) * (s - 4) * .005 * (.4 + k), -.075, .075); if (s > 10 && Math.random() < (s - 9) * .1 * (.5 + k) + Math.max(0, this.damage - .5) * .3) this.lose(w); }
  }
  lose(w) { if (w.off || this.wheels.filter(k => k.off).length > 2) return; w.off = true; w.toe = 0; w.n.visible = false; w.mark = null; const out = this.s.clone().multiplyScalar(w.left ? -1 : 1); this.game.rec?.log('w', this.t, [this.wheels.indexOf(w)]); this.game.looseWheel(this, w, out); this.game.audio.play('crash', this.p, .6, 1.4); if (this.game.isMine(this.t)) this.game.toastTo(this, 'You lost a wheel'); this.game.fx.sparks(w.pt || this.p, 18, this.v); }
  refit() { for (const w of this.wheels) { w.off = false; w.toe = 0; w.n.visible = true; w.n.rotation.x = 0; } this.flood = 0; }
  dent(wp, wd, depth, quiet) {
    if (depth < .015) return; if (!quiet) this.game.rec?.log('d', this.t, [wp.clone(), wd.clone(), depth, this.p.clone(), this.q.clone()]); if (!this.skin) this.makeSkin(); const inv = new THREE.Matrix4().compose(this.p, this.q, new V(1, 1, 1)).invert(), p = wp.clone().applyMatrix4(inv), d = wd.clone().transformDirection(inv), [L, H, W] = this.size, rad = .55 + depth * 2.1, seed = this.game.time * 10 | 0;
    if (Math.sign(d.x) === Math.sign(p.x) && Math.abs(d.x) > .5) d.negate(); const tmp = new V();
    for (const m of this.skin) {
      const a = m.pos.array, r0 = m.rest; let any = false;
      for (let i = 0; i < a.length; i += 3) { const x = a[i], y = a[i + 1], z = a[i + 2], q = Math.hypot(x - p.x, (y - p.y) * .75, z - p.z); if (q > rad) continue; const k = Math.pow(1 - q / rad, 1.4), n = .55 + .9 * noise(x * 6 + 40, z * 6 + y * 5 + 40, seed), f = depth * k * n; tmp.set(a[i] + d.x * f, a[i + 1] + d.y * f * .5 - f * .12, a[i + 2] + d.z * f); const lim = .5, dx = tmp.x - r0[i], dy = tmp.y - r0[i + 1], dz = tmp.z - r0[i + 2], l = Math.hypot(dx, dy, dz), c = l > lim ? lim / l : 1; a[i] = r0[i] + dx * c; a[i + 1] = r0[i + 1] + dy * c; a[i + 2] = r0[i + 2] + dz * c; any = true; }
      if (any) { m.pos.needsUpdate = true; this.relight(m); if (m.glass && depth > .12 && !m.broken) { m.broken = true; m.mesh.visible = false; this.game.fx.shards(wp, 26); this.game.audio.play('glass', wp, .8); } }
    }
    for (const w of this.wheels) { const q = w.at.distanceTo(p); if (q < rad) w.n.rotation.x = (w.n.rotation.x || 0) + (Math.random() - .5) * depth * .5; }
  }
  makeSkin() { // a copy of the bodywork that can bend, in the car's own space
    this.skin = []; const root = this.parts.body; this.t.node.updateWorldMatrix(true, true); const inv = this.t.node.matrixWorld.clone().invert(); const list = []; root.traverse(m => { if (m.isMesh) list.push(m); });
    for (const m of list) {
      const M = inv.clone().multiply(m.matrixWorld), g = m.geometry.clone(), n = g.attributes.position.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), v = new V(), NM = new THREE.Matrix3().getNormalMatrix(M);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(M); v.toArray(pos, i * 3); if (g.attributes.normal) { v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(NM).normalize(); v.toArray(nor, i * 3); } }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); const q = new THREE.Mesh(g, m.material); q.castShadow = m.castShadow; q.receiveShadow = true; this.t.node.add(q);
      const weld = new Map(), id = new Uint32Array(n); for (let i = 0; i < n; i++) { const k = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 3] / 4, nor[i * 3 + 1] / 4, nor[i * 3 + 2] / 4].map(x => Math.round(x * 500)).join(); let w = weld.get(k); if (w === undefined) weld.set(k, w = weld.size); id[i] = w; }
      this.skin.push({ mesh: q, pos: g.attributes.position, nor: g.attributes.normal, rest: pos.slice(), rn: nor.slice(), id, count: weld.size, index: g.index?.array, glass: /glass|window/i.test(m.material.name) }); m.visible = false;
    }
  }
  relight(m) { const a = m.pos.array, s = new Float32Array(m.count * 3), ix = m.index, n = ix ? ix.length : a.length / 3; for (let t = 0; t < n; t += 3) { const i = ix ? ix[t] : t, j = ix ? ix[t + 1] : t + 1, k = ix ? ix[t + 2] : t + 2, ax = a[j * 3] - a[i * 3], ay = a[j * 3 + 1] - a[i * 3 + 1], az = a[j * 3 + 2] - a[i * 3 + 2], bx = a[k * 3] - a[i * 3], by = a[k * 3 + 1] - a[i * 3 + 1], bz = a[k * 3 + 2] - a[i * 3 + 2], x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; for (const q of [i, j, k]) { const d = m.id[q] * 3; s[d] += x; s[d + 1] += y; s[d + 2] += z; } }
    const N = m.nor.array, r = m.rest; for (let i = 0; i < N.length; i += 3) { if (Math.abs(a[i] - r[i]) + Math.abs(a[i + 1] - r[i + 1]) + Math.abs(a[i + 2] - r[i + 2]) < .001) continue; const d = m.id[i / 3] * 3, l = Math.hypot(s[d], s[d + 1], s[d + 2]) || 1; N[i] = s[d] / l; N[i + 1] = s[d + 1] / l; N[i + 2] = s[d + 2] / l; } m.nor.needsUpdate = true; }
  repair() { this.refit(); this.damage = 0; this.dead = false; if (this.skin) for (const m of this.skin) { m.pos.array.set(m.rest); m.nor.array.set(m.rn); m.pos.needsUpdate = m.nor.needsUpdate = true; m.mesh.visible = true; m.broken = false; } for (const w of this.wheels) w.n.rotation.x = 0; }

  // ---------- following a road ----------
  near(p, from = -1) { const a = this.path, n = a.length - 1; let b = 0, d = 1e18; const go = i => { const q = a[i].p.distanceToSquared(p); if (q < d) { d = q; b = i; } }; if (from < 0) for (let i = 0; i < n; i++) go(i); else for (let i = -12; i <= 25; i++) go(a.loop ? (from + i + n) % n : clamp(from + i, 0, n)); return b; }
  think(dt) {
    if (this.pilot && !this.dead) return this.pilot(dt); const i = this.in, g = this.game, o = this.o; if (this.dead || g.over) { i.gas = 0; i.brake = this.dead ? .2 : .5; i.steer = 0; i.hand = 0; i.nitro = 0; return; } i.hand = 0; i.nitro = 0;
    let to, vmax = 95; const ram = o.brain === 'ram' || !this.path;
    if (ram) { const me = g.meThing(); if (!me) { i.gas = 0; i.brake = 1; return; } const mv = me.velocity(), d = me.pos().distanceTo(this.p); to = me.pos().clone().addScaledVector(mv, clamp(d / 28, 0, 1.2)); if (g.w.mode === 'derby' || d < 200) vmax = 18 + 25 * o.skill; else vmax = 40; }
    else {
      this.at = this.near(this.p, this.at ?? -1); const a = this.path, n = a.length - 1, step = a.length_ / n, get = m => a[a.loop ? (this.at + Math.round(m / step)) % n : Math.min(n, this.at + Math.round(m / step))];
      const v = Math.max(5, this.speed), look = get(6 + v * .55), off = clamp(this.lane + (this.dodge || 0), -.75, .75) * (a.w / 2 - 1.4); to = look.p.clone().addScaledVector(look.r, off);
      if (o.brain === 'cruise') vmax = 11; else { const mu = 8.6 * o.grip * (SURF[a.surface] ?? 1) * lerp(.62, 1.08, o.skill) * this.mood; for (let m = 0; m < v * 2.6 + 12; m += 4) { const k = Math.abs(get(m).k), top = Math.sqrt(mu / Math.max(k, 1e-4)); vmax = Math.min(vmax, Math.sqrt(top * top + 2 * mu * .72 * m)); } vmax = Math.min(vmax, 90) * lerp(.86, 1.03, o.skill); if (this.nitro > .5 && vmax > this.speed + 14 && this.speed > 18 && Math.abs(i.steer) < .15) i.nitro = 1; }
      if (!a.loop && this.at >= n - 4) { i.gas = 0; i.brake = .7; i.steer = 0; return; }
      let dg = 0; for (const c of g.cars) if (c !== this) { const r = c.p.clone().sub(this.p), x = r.dot(this.f), z = r.dot(this.s); if (x > 0 && x < 6 + v * .6 && Math.abs(z) < 2.3 && c.speed < this.speed + 2) dg += z > 0 ? -.6 : .6; } this.dodge = lerp(this.dodge || 0, dg, dt * 3);
    }
    const r = to.sub(this.p), x = r.dot(this.f), z = r.dot(this.s), ang = Math.atan2(z, x); if (this.back > 0) { this.back -= dt; i.gas = 0; i.brake = 1; i.steer = -clamp(ang * 2, -1, 1); return; }
    i.steer = clamp(ang * 2.6, -1, 1); const dv = vmax - this.speed; i.gas = dv > 0 ? clamp(dv * .5, .15, 1) : 0; i.brake = dv < -2 ? clamp(-dv * .16, 0, 1) : 0; if (ram && Math.abs(ang) > 1.9 && r.length() < 14) { this.back = .9; }
    if (Math.abs(ang) > .7 && this.speed > 14) i.gas *= .4; if (!g.frozen && Math.abs(this.speed) < 1.2 && i.gas > .1) { this.stuck += dt; if (this.stuck > 1.6) { this.back = 1.4; this.stuck = 0; this.tries = (this.tries || 0) + 1; if (this.tries > 3 && !ram) { this.reset(); this.tries = 0; } } } else { this.stuck = 0; if (this.speed > 8) this.tries = 0; }
  }
}
