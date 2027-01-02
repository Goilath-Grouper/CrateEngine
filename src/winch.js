// A rope and a motor on the front of a car, for pulling itself out of trouble.
import * as THREE from 'three';
const V = THREE.Vector3, REACH = 28;
export class Winch {
  constructor(car) { this.c = car; this.g = car.game; this.on = null; }
  hook() { const c = this.c; return c.p.clone().addScaledVector(c.f, c.size[0] / 2 - .05).addScaledVector(c.u, .5); }
  find() { // the best thing ahead that stands firm
    const g = this.g, c = this.c, from = this.hook(), ok = ['model', 'box', 'cylinder', 'sign', 'trafficlight', 'cone']; let best = null, top = 0;
    for (const t of g.things) { if (t.hidden || t.gone || !ok.includes(t.kind) || !t.body || t.fell_ || t.body.isDynamic() && (t.mass || 0) < c.mass * .6) continue; const b = t.box(), q = t.pos().clone(); if (b.h.y < .35) continue; if (b.h.y > 1.2) q.y = Math.min(t.center().y, Math.max(t.center().y - b.h.y + .9, from.y)); else q.copy(t.center()); const d = q.clone().sub(from), l = d.length(); if (l > REACH || l < 3) continue; const a = d.dot(c.f) / l; if (a < .45) continue; const s = a * 2 - l / REACH; if (!best || s > top) { top = s; best = { t, p: q, name: t.def.name }; } }
    if (best) { const d = best.p.clone().sub(from), l = d.length(); d.normalize(); const k = g.world.castRay(new g.R.Ray(from, d), l + 1, false, g.R.QueryFilterFlags.EXCLUDE_SENSORS, g.GROUP.ray, undefined, c.body), h = k && g.byCollider.get(k.collider.handle); if (h === best.t) best.p = from.clone().addScaledVector(d, k.timeOfImpact); best.off = best.p.clone().sub(best.t.pos()); return best; }
    const f = c.f.clone().setY(0).normalize(), a = from.clone().addScaledVector(f, 16), k = g.world.castRay(new g.R.Ray({ x: a.x, y: a.y + 12, z: a.z }, { x: 0, y: -1, z: 0 }), 40, true, g.R.QueryFilterFlags.EXCLUDE_SENSORS, g.GROUP.ray, undefined, c.body); if (!k) return null; a.y += 12 - k.timeOfImpact + .15; return { p: a, name: '', stake: true };
  }
  toggle() {
    const g = this.g, c = this.c; if (this.on) { this.off(); g.toastTo(c, 'Winch off'); return; } const k = this.find(); if (!k) return g.toastTo(c, 'Nothing to hook the winch to'); this.on = k; k.len = k.p.distanceTo(this.hook()) + .1; k.was = k.len; k.slack = 0; g.toastTo(c, k.stake ? 'Winch on a ground stake' : `Winch on ${k.name}`); g.audio.play('click', c.p, .8);
    const m = new THREE.MeshStandardMaterial({ color: '#2b2d2c', roughness: .6, metalness: .5 }); this.line = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 1, 6).rotateX(Math.PI / 2), m); this.line.castShadow = true; g.scene.add(this.line); if (k.stake) { this.stake = new THREE.Mesh(new THREE.CylinderGeometry(.035, .02, .9, 8), new THREE.MeshStandardMaterial({ color: '#b9791f', roughness: .7 })); this.stake.position.copy(k.p); this.stake.rotation.z = -.25; this.stake.castShadow = true; g.scene.add(this.stake); } this.draw();
  }
  off() { this.on = null; for (const k of ['line', 'stake']) if (this[k]) { this.g.scene?.remove(this[k]); this[k].geometry.dispose(); this[k].material.dispose(); this[k] = null; } }
  at() { const k = this.on; return k.t ? k.t.pos().clone().add(k.off) : k.p; }
  step(dt) {
    const k = this.on, c = this.c; if (!k) return; if (k.t && (k.t.gone || k.t.hidden || k.t.fell_)) return this.off(); const h = this.hook(), a = this.at(), d = a.clone().sub(h), l = d.length(); if (l < 2.6 || l > REACH + 14) { this.off(); this.g.toastTo(c, 'Winch off'); return; } d.divideScalar(l);
    if (!this.g.frozen && !c.dead) k.len = Math.max(2.2, Math.min(k.len, l + .25) - dt * .85); const over = l - k.len; if (over <= 0) { k.pull = 0; return; } const r = h.clone().sub(c.p), w = c.body.angvel(), v = c.v.clone().add(new V(w.x, w.y, w.z).cross(r)).dot(d), F = Math.max(0, Math.min(c.mass * 13, over * c.mass * 60 - v * c.mass * 3)); k.pull = F / (c.mass * 13); if (l < k.was - .25) { k.was = l; k.slack = 0; } else if ((k.slack += dt) > 5) { this.off(); this.g.toastTo(c, 'The winch can\'t pull any further'); return; } c.rest = 0; c.body.applyImpulseAtPoint({ x: d.x * F * dt, y: d.y * F * dt * .5, z: d.z * F * dt }, { x: h.x, y: h.y, z: h.z }, true); if (k.t?.body?.isDynamic()) k.t.body.applyImpulse({ x: -d.x * F * dt, y: 0, z: -d.z * F * dt }, true);
  }
  draw() { if (!this.on || !this.line) return; const n = this.c.t.node, h = new V(this.c.size[0] / 2 - .05, .5, 0).applyQuaternion(n.quaternion).add(n.position), a = this.at(), d = a.clone().sub(h), l = d.length(); this.line.position.copy(h).addScaledVector(d, .5); this.line.quaternion.setFromUnitVectors(new V(0, 0, 1), d.normalize()); this.line.scale.set(1, 1, l); }
}
