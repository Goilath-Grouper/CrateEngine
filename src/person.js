// Walking people: the player on foot, and everyone else.
import * as THREE from 'three';
const V = THREE.Vector3, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
export function pistol() {
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: '#2b2f33', metalness: .85, roughness: .32 }), black = new THREE.MeshStandardMaterial({ color: '#141516', roughness: .75 }), box = (x, y, z, px, py, m, r = 0) => { const q = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m); q.position.set(px, py, 0); q.rotation.z = r; q.castShadow = true; g.add(q); return q; };
  box(.215, .034, .029, .095, .062, steel); box(.19, .02, .025, .085, .036, black); box(.05, .115, .028, .005, -.012, black, -.24); box(.006, .034, .01, .062, .012, steel, .2); box(.058, .006, .01, .066, -.006, black); box(.008, .01, .005, .19, .084, black); box(.01, .01, .018, .0, .084, black); const c = new THREE.Mesh(new THREE.CylinderGeometry(.0075, .0075, .02, 14).rotateZ(Math.PI / 2), black); c.position.set(.206, .064, 0); g.add(c); return g;
}
export class Person {
  constructor(game, thing, rig, clips) {
    const o = thing.def, R = game.R; this.game = game; this.t = thing; this.o = o; thing.person = this; this.rig = rig; this.isPlayer = o.kind === 'player';
    this.h = 1.76; this.r = .3; this.half = this.h / 2 - this.r; this.p = new V(...o.pos); this.yaw = o.rot[1] * Math.PI / 180; this.vel = new V(); this.move = new V(); this.vy = 0; this.ground = true; this.phase = Math.random() * 6; this.sp = 0; this.down = 0; this.cool = 0; this.aim = 0; this.pitch = 0; this.think_ = Math.random();
    thing.body = this.body = game.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.p.x, this.p.y + this.h / 2 + .02, this.p.z));
    this.col = game.world.createCollider(R.ColliderDesc.capsule(this.half, this.r).setCollisionGroups(game.GROUP.person).setDensity(0), this.body); game.byCollider.set(this.col.handle, thing);
    const c = this.ctl = game.world.createCharacterController(.02); c.enableAutostep(.42, .15, true); c.enableSnapToGround(.35); c.setMaxSlopeClimbAngle(.9); c.setMinSlopeSlideAngle(1); c.setApplyImpulsesToDynamicBodies(true); c.setCharacterMass(70);
    this.home = this.p.clone(); if (clips?.length) { this.mix = new THREE.AnimationMixer(rig); const f = r => clips.find(k => r.test(k.name)); this.act = { idle: f(/idle|stand/i) || clips[0], walk: f(/walk/i), run: f(/run|sprint|jog/i) }; for (const k in this.act) if (this.act[k]) { const a = this.act[k] = this.mix.clipAction(this.act[k]); a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); } }
    const b = n => rig.getObjectByName(n); this.b = {}; for (const n of ['pelvis', 'spine_02', 'head', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_r']) this.b[n] = b(n); this.own = !!(this.b.thigh_l && this.b.upperarm_l); if (this.own) { this.b.upperarm_l.rotation.order = this.b.upperarm_r.rotation.order = 'ZYX'; this.hip = this.b.pelvis?.position.y || 0; }
    if (o.gun || o.mind === 'shoot') this.giveGun();
  }
  giveGun() { if (this.gun) return; this.gun = pistol(); const g = this.gun; if (this.b.hand_r) { this.b.hand_r.add(g); g.position.set(.07, -.03, .02); } }
  step(dt) {
    const { body, game, col, ctl } = this; if (this.seat) return; if (this.cool > 0) this.cool -= dt;
    if (this.down > 0) { this.down -= dt; const t = body.translation(); this.p.set(t.x, t.y - this.r, t.z); if (this.down <= 0 && this.t.health > 0) this.getUp(); return; }
    const k = Math.min(1, dt * (this.ground ? 12 : 3)); this.vel.x += (this.move.x - this.vel.x) * k; this.vel.z += (this.move.z - this.vel.z) * k; this.vy -= game.w.gravity * 1.9 * dt; if (this.vy < -50) this.vy = -50;
    const d = { x: this.vel.x * dt, y: this.vy * dt, z: this.vel.z * dt }; if (this.ride?.vel && this.ground) { d.x += this.ride.vel.x * dt; d.z += this.ride.vel.z * dt; d.y += Math.min(0, this.ride.vel.y) * dt; }
    if (this.vy > 0) ctl.disableSnapToGround(); else ctl.enableSnapToGround(.35); ctl.computeColliderMovement(col, d, game.R.QueryFilterFlags.EXCLUDE_SENSORS, game.GROUP.personMove); const m = ctl.computedMovement(), t = body.translation(), was = this.ground; this.ground = ctl.computedGrounded();
    if (this.ground) { if (!was && this.vy < -13) this.t.hurt((-this.vy - 13) * 6); if (this.vy < 0) this.vy = -1; } else if (this.vy > 0 && m.y < d.y * .3) this.vy = 0;
    this.blocked = Math.hypot(m.x, m.z) < Math.hypot(d.x, d.z) * .35 && Math.hypot(d.x, d.z) > .005; const n = { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z }; body.setNextKinematicTranslation(n); this.p.set(n.x, n.y - this.h / 2 - .02, n.z); this.ride = null; if (this.ground) for (let i = 0; i < ctl.numComputedCollisions(); i++) { const c = ctl.computedCollision(i); if (c?.collider && c.normal1.y > .5) this.ride = game.byCollider.get(c.collider.handle); }
  }
  jump(h) { if (this.ground && !this.down) { this.vy = Math.sqrt(2 * this.game.w.gravity * 1.9 * h); this.ground = false; return true; } }
  knock(v, dmg) { // thrown by a car or a blast
    if (this.seat || this.t.gone) return; this.t.hurt(dmg); if (this.t.gone) return; const { body, game } = this, R = game.R; if (!this.down) { body.setBodyType(R.RigidBodyType.Dynamic, true); this.col.setDensity(140); this.col.setCollisionGroups(game.GROUP.fallen); body.setAngularDamping(1.6); }
    this.down = Math.max(this.down, 2.4); body.setLinvel(v, true); body.setAngvel({ x: v.z * .5 + Math.random(), y: Math.random() * 3, z: -v.x * .5 }, true);
  }
  getUp() { const { body, game } = this, t = body.translation(); this.down = 0; body.setBodyType(game.R.RigidBodyType.KinematicPositionBased, true); this.col.setDensity(0); this.col.setCollisionGroups(game.GROUP.person); body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); const y = t.y + this.h / 2 - this.r; body.setTranslation({ x: t.x, y, z: t.z }, true); this.p.set(t.x, y - this.h / 2, t.z); this.vel.set(0, 0, 0); this.vy = 0; this.t.snap(); }
  place(p) { if (this.down) this.getUp(); this.body.setTranslation({ x: p.x, y: p.y + this.h / 2 + .05, z: p.z }, true); this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.h / 2 + .05, z: p.z }); this.p.copy(p); this.vy = 0; this.vel.set(0, 0, 0); this.t.snap(); }
  think(dt) {
    const g = this.game, o = this.o; if (this.down || this.t.health <= 0) { this.move.set(0, 0, 0); return; } this.think_ -= dt; const me = g.meThing(), mp = me?.pos(), d = mp ? Math.hypot(mp.x - this.p.x, mp.z - this.p.z) : 1e9, dir = mp ? new V(mp.x - this.p.x, 0, mp.z - this.p.z).normalize() : new V(); let s = 0; this.aiming = false;
    if (g.over || g.frozen || o.mind === 'stand') this.move.set(0, 0, 0);
    else if (o.mind === 'chase' && d < 60) { s = d > 1.15 ? o.speed : 0; this.move.copy(dir).multiplyScalar(s); this.face(dir, dt); if (d < 1.5 && this.cool <= 0 && Math.abs(mp.y - this.p.y) < 1.6 && !me.car) { this.cool = .9; this.punch = .35; me.hurt(o.damage, this.t); g.audio.play('hit', this.p); } }
    else if (o.mind === 'shoot' && d < 45) { this.aiming = true; this.face(dir, dt); s = d > 16 ? o.speed : d < 7 ? -o.speed * .6 : 0; this.move.copy(dir).multiplyScalar(s); if (this.cool <= 0 && g.time > 1.5 && g.sees(this.p.clone().add(new V(0, 1.4, 0)), mp.clone().add(new V(0, .9, 0)), [this.t, me])) { this.cool = 1 + Math.random() * .8; const from = this.muzzle(), miss = d * .035; g.shoot(this.t, from, mp.clone().add(new V((Math.random() - .5) * miss, .95 + (Math.random() - .5) * miss, (Math.random() - .5) * miss)).sub(from).normalize(), o.damage); } }
    else if (o.mind === 'flee' && d < 18) { this.move.copy(dir).multiplyScalar(-o.speed); this.face(dir.negate(), dt); }
    else { if (this.think_ < 0 || this.blocked) { this.think_ = 2 + Math.random() * 4; const a = Math.random() * 6.3, back = this.p.distanceTo(this.home) > 14; this.go = Math.random() < .3 ? null : back ? this.home.clone().sub(this.p).setY(0).normalize() : new V(Math.cos(a), 0, Math.sin(a)); } if (this.go) { this.move.copy(this.go).multiplyScalar(Math.min(1.5, o.speed)); this.face(this.go, dt); } else this.move.set(0, 0, 0); }
    this.wall = s > 0 && this.blocked && this.ground ? (this.wall || 0) + dt : 0; if (this.wall > .25) { this.wall = 0; this.jump(1.1); }
  }
  muzzle() { const v = new V(); if (this.gun) { this.gun.children[0].getWorldPosition(v); return v; } return this.p.clone().add(new V(0, 1.35, 0)); }
  face(d, dt) { const y = Math.atan2(-d.z, d.x); let k = y - this.yaw; k = Math.atan2(Math.sin(k), Math.cos(k)); this.yaw += k * Math.min(1, dt * 12); }
  draw(dt) {
    const sp = Math.hypot(this.vel.x, this.vel.z); this.sp = lerp(this.sp, this.down || this.seat ? 0 : sp, Math.min(1, dt * 10)); const v = this.sp, b = this.b, run = clamp((v - 2) / 4, 0, 1);
    if (this.mix) { const w = clamp(v / 1.6, 0, 1), r = this.act.run ? run : 0; this.act.idle?.setEffectiveWeight(1 - w); this.act.walk?.setEffectiveWeight(w * (1 - r)); this.act.run?.setEffectiveWeight(w * (this.act.walk ? r : 1)); this.mix.update(dt * (v > .2 ? clamp(v / (run > .5 ? 5 : 1.5), .6, 1.6) : 1)); return; }
    if (!this.own) return; this.phase += dt * (v < .1 ? 0 : 3.4 + v * 1.45); this.idle = (this.idle || 0) + dt; this.punch = Math.max(0, (this.punch || 0) - dt); this.aim = lerp(this.aim, this.aiming ? 1 : 0, Math.min(1, dt * 12)); const s = Math.sin(this.phase), c = Math.cos(this.phase), k = clamp(v / 1.4, 0, 1), A = lerp(.42, .85, run) * k, set = (n, x, y, z) => { if (b[n]) b[n].rotation.set(x, y, z); };
    const air = this.ground || this.down || this.seat ? 0 : 1; this.airk = lerp(this.airk || 0, air, Math.min(1, dt * 10)); const j = this.airk;
    if (this.seat) { set('thigh_l', .06, 0, 1.45); set('thigh_r', -.06, 0, 1.45); set('calf_l', 0, 0, -1.2); set('calf_r', 0, 0, -1.2); set('upperarm_l', -.35, 0, .8); set('upperarm_r', .35, 0, .8); set('lowerarm_l', 0, 0, .4); set('lowerarm_r', 0, 0, .4); set('spine_02', 0, 0, .12); return; }
    if (this.down) { const f = Math.sin(this.idle * 9) * .3; set('upperarm_l', -.1, 0, 1 + f); set('upperarm_r', .1, 0, .7 - f); set('thigh_l', 0, 0, .5 + f); set('thigh_r', 0, 0, -.2 - f); set('calf_l', 0, 0, -.7); set('calf_r', 0, 0, -.4); return; }
    set('thigh_l', 0, 0, lerp(s * A + run * .12, .75, j)); set('thigh_r', 0, 0, lerp(-s * A + run * .12, .1, j)); set('calf_l', 0, 0, lerp(-(Math.max(0, c) * lerp(.9, 1.7, run) + .06) * k - .02, -1.1, j)); set('calf_r', 0, 0, lerp(-(Math.max(0, -c) * lerp(.9, 1.7, run) + .06) * k - .02, -.7, j)); set('foot_l', 0, 0, Math.max(0, -s) * -.25 * k); set('foot_r', 0, 0, Math.max(0, s) * -.25 * k);
    const br = Math.sin(this.idle * 1.8) * .02, el = lerp(.05, .95, run * k), a = this.aim, pun = Math.sin(this.punch / .35 * Math.PI) * 1.3; set('upperarm_l', lerp(-.55, -.25, j) - br, 0, lerp(-s * A * .75, .3, j) + a * .3); set('upperarm_r', lerp(lerp(.55, .3, j) + br, .72, a), 0, lerp(lerp(s * A * .75, -.2, j) + pun, 1.12 + this.pitch, a)); set('lowerarm_l', 0, 0, el + a * .25); set('lowerarm_r', 0, 0, lerp(el, .42, a));
    if (this.gun && b.upperarm_r) { const q = b.upperarm_r.quaternion.clone().multiply(b.lowerarm_r.quaternion).invert().multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), this.pitch)); this.gun.quaternion.identity().slerp(q, a); }
    if (this.talking && !this.down && v < .5) { const q = this.idle; set('upperarm_r', .42 + Math.sin(q * 2.1) * .08, 0, .35 + Math.sin(q * 2.7) * .22); set('lowerarm_r', 0, 0, 1.15 + Math.sin(q * 3.3) * .3); if (Math.sin(q * .9) > .1) { set('upperarm_l', -.42, 0, .25 + Math.sin(q * 2.3) * .18); set('lowerarm_l', 0, 0, .9 + Math.sin(q * 2.9) * .25); } }
    set('spine_02', 0, s * .08 * k, -run * .16 * k + br); set('head', 0, this.talking ? Math.sin(this.idle * 1.7) * .08 : 0, run * .08 * k + (this.talking ? Math.sin(this.idle * 5.3) * .035 : 0)); if (b.pelvis) b.pelvis.position.y = this.hip + Math.abs(c) * .035 * k - .02 * k;
  }
}
