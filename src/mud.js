// Ground that gives way: every wheel presses, digs and pushes the earth aside, and it stays that way.
// The ground is kept as small tiles of depth. A tile only exists where something has driven or where there's mud,
// and it takes the place of that bit of the ground or the hills.
import './mip.js';
import * as THREE from 'three';
import { textures, hillMaterial, TILE } from './surface.js';
import { terrainHeights, roadPath, material, groundColor } from './build.js';
const V = THREE.Vector3, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), T = 8, FAR = 1024, step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
// how deep each ground can be pressed, in metres: just marks, soft, deep mud
const GIVE = { grass: [.045, .17, .42], dirt: [.06, .2, .45], sand: [.1, .26, .45], snow: [.14, .32, .5], gravel: [.02, .09, .3] };
export const SOFT = { auto: 'Marks and shallow dents', hard: 'Not at all', soft: 'Soft, with ruts', deep: 'Deep mud' };
const SOIL = { grass: ['#6b5138', '#2e2013'], dirt: ['#7a5c40', '#35251a'], sand: ['#b89a68', '#77603c'], snow: ['#b9c4cf', '#8796a5'], gravel: ['#77706a', '#3d3833'], mud: ['#5b432d', '#2a1c11'] };
const OFF = [-.8, -.6, -.4, -.2, 0, .2, .4, .6, .8], DROP = OFF.map(x => 1 - Math.sqrt(1 - x * x));
const VARY = 'varying vec3 mW;varying vec4 vA;varying vec3 vT;\n';

// cuts the tiles out of the surface they replace
function cutOut(m, mask) {
  if (m.userData.cut) { m.userData.cut.value = mask.value; return m; } const was = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), u = { value: mask.value }; Object.defineProperty(m.userData, 'cut', { value: u, enumerable: false });
  m.onBeforeCompile = function (s, r) {
    was?.call(m, s, r); s.uniforms.mMask = u; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 mQ;').replace('#include <project_vertex>', '#include <project_vertex>\nmQ=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 mQ;uniform sampler2D mMask;bool mIn(vec2 q){return texelFetch(mMask,ivec2(floor(q/${T}.))&255,0).r>.5;}`).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nvec2 mE=min(max(fwidth(mQ.xz)*1.1,.04),3.);if(abs(mQ.x)<${FAR}.&&abs(mQ.z)<${FAR}.&&mIn(mQ.xz)&&mIn(mQ.xz+mE)&&mIn(mQ.xz-mE)&&mIn(mQ.xz+vec2(mE.x,-mE.y))&&mIn(mQ.xz+vec2(-mE.x,mE.y)))discard;`);
  }; m.customProgramCacheKey = () => (key ? key() : '') + ' cut'; m.needsUpdate = true; return m;
}
const SOILED = `
{ float ar=vA.y;vec2 w=mW.xz;float n1=sfV(w*1.7),n2=sfV(w*7.3+3.),n3=sfV(w*.35+11.),n4=sfV(w*31.+5.);
  float k=max(smoothstep(.1,.6,vA.x+(n2-.5)*.45*step(.02,vA.x)),smoothstep(.3,.62,ar+(n1-.5)*.34+(n2-.5)*.22));
  float wet=clamp(max(sfWet,mK.x*ar)*(.82+.3*n3)+vA.w*.35*mK.x,0.,1.);vec4 dt=texture2D(mD,w*.21,MIPB),dq=texture2D(mD,w*.063+.3,MIPB);float g=dot(dt.rgb,vec3(.33)),g2=dot(dq.rgb,vec3(.33));
  float px=max(fwidth(vT.x*5.),.0001),tr=vT.z*(1.-smoothstep(.25,.6,px))*(1.-smoothstep(.9,1.05,abs(vT.y))),side=step(0.,vT.y)*.5,z=abs(fract(vT.x*5.+abs(vT.y)*1.1+side)-.5)*2.,lug=smoothstep(.38,.6,z)*step(.07,abs(vT.y));
  vec3 c=mix(mC,mCw,wet)*(.52+1.5*g)*(.72+.75*g2)*(.84+.3*n1);c*=1.-.3*tr*lug;c*=1.-.35*clamp(vA.w*2.2,0.,1.)*(1.-wet*.5);
  if(sfW.y>0.)c=mix(c,vec3(.62,.66,.71)*(.75+.35*n1),sfW.y*(1.-.75*smoothstep(.05,.14,vA.w)));
  diffuseColor.rgb=mix(diffuseColor.rgb,c,k);
  vec3 md=normalize(vNormal);float H=((n2-.5)*.022+(n4-.5)*.006+(g-.3)*.03)*(1.-.45*wet)-tr*lug*.03;
#ifdef M_HILL
  normal=normalize(normal+(md-normalize(normalMatrix*hN)));
#endif
  vec3 a=dFdx(-vViewPosition),b=dFdy(-vViewPosition),r1=cross(b,md),r2=cross(md,a);float det=dot(a,r1);vec3 gr=sign(det)*(dFdx(H)*r1+dFdy(H)*r2);vec3 mn=normalize(abs(det)*md-gr);
  normal=normalize(mix(normal,mn,k));roughnessFactor=mix(roughnessFactor,clamp(mix(.95,.4,wet)+(n2-.5)*.22-(g-.3)*.3,.24,1.),k);metalnessFactor*=1.-k;
  float pd=smoothstep(.003,.022,vA.z);if(pd>0.){vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);vec2 q=vec2(sfV(w*2.+sfAir.x*.35)-.5,sfV(w*2.+9.-sfAir.x*.3)-.5)*.02;up=normalize(up+(viewMatrix*vec4(q.x,0.,q.y,0.)).xyz);
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(c*.8,mCw*.55,smoothstep(0.,.16,vA.z)),pd);normal=normalize(mix(normal,up,pd));roughnessFactor=mix(roughnessFactor,.06,pd);} }
#include <lights_physical_fragment>`;
function soiled(m, soil, wet, hill) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m), d = textures('dirt'), u = { mD: { value: d.map }, mC: { value: new THREE.Color(soil[0]) }, mCw: { value: new THREE.Color(soil[1]) }, mK: { value: new THREE.Vector4(wet, 0, 0, 0) } }; m.userData.soil = u;
  m.onBeforeCompile = function (s, r) {
    was.call(m, s, r); Object.assign(s.uniforms, u); const vs = s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 mA;attribute vec3 mT;' + (hill ? 'attribute vec3 bn;uniform vec3 mO;' : 'uniform float mTile;') + VARY).replace('#include <project_vertex>', '#include <project_vertex>\nmW=(modelMatrix*vec4(transformed,1.)).xyz;vA=mA;vT=mT;');
    if (hill) { s.uniforms.mO = { value: hill }; s.vertexShader = vs.replace('hP=position;hN=normal;', 'hP=(modelMatrix*vec4(position,1.)).xyz-mO;hN=bn;'); }
    else { s.uniforms.mTile = { value: TILE[m.userData.tex] || 4 }; s.vertexShader = vs.replace('#include <uv_vertex>', '#include <uv_vertex>\n{vec2 q=(modelMatrix*vec4(position,1.)).xz;vMapUv=vec2(q.x+3000.,3000.-q.y)/mTile;\n#ifdef USE_NORMALMAP\nvNormalMapUv=vMapUv;\n#endif\n}'); }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (hill ? '#define M_HILL\n' : '') + VARY + 'uniform sampler2D mD;uniform vec3 mC,mCw;uniform vec4 mK;').replace('#include <lights_physical_fragment>', SOILED);
  }; m.customProgramCacheKey = () => key() + (hill ? ' soiled hill' : ' soiled'); return m;
}

// ---------- what there is to drive on ----------
class Layer { // the flat ground, or one set of hills
  constructor(mud, def, mesh, type) {
    this.mud = mud; this.def = def; this.mesh = mesh; this.type = type; this.tiles = new Map(); const d = this.data = new Uint8Array(256 * 256); this.mask = new THREE.DataTexture(d, 256, 256, THREE.RedFormat); this.mask.magFilter = this.mask.minFilter = THREE.NearestFilter; this.mask.needsUpdate = true; this.maskU = { value: this.mask };
    if (def) { this.n = def.res; this.h = mesh.userData.heights || terrainHeights(def); this.nor = mesh.geometry.attributes.normal; this.x0 = def.pos[0] - def.size[0] / 2; this.z0 = def.pos[2] - def.size[2] / 2; this.sx = def.size[0] / (this.n - 1); this.sz = def.size[2] / (this.n - 1); }
    mesh.material = cutOut(mesh.material, this.maskU); if (def) { const k = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); k.customProgramCacheKey = () => 'depth'; mesh.customDepthMaterial = cutOut(k, this.maskU); }
    const i = { auto: 0, hard: -1, soft: 1, deep: 2 }[mud.w.soft] ?? 0; this.give = i < 0 ? 0 : (GIVE[type] || [0, 0, 0])[i]; this.soil = SOIL[type] || SOIL.mud; this.free = i > 0; // free: cars may dig anywhere, not just close by
  }
  mat() { if (this.m) return this.m; const o = this.def; let m; if (o) m = hillMaterial(o); else { const c = groundColor(this.type); m = material({ color: c, texture: this.type, finish: 'matte' }, { macro: this.type === 'snow' ? .1 : .3 }); m.userData.tex = this.type; } const s = this.mesh.material.userData.surf; if (s && m.userData.surf) m.userData.surf.sfW.value.copy(s.sfW.value); this.m = soiled(m, this.soil, this.mud.areaWet, o ? new V(...o.pos) : null); this.mud.news?.(this.m); return this.m; }
  has(x, z) { if (!this.def) return Math.abs(x) < FAR - T && Math.abs(z) < FAR - T; const u = (x - this.x0) / this.sx, v = (z - this.z0) / this.sz; return u >= 0 && v >= 0 && u <= this.n - 1 && v <= this.n - 1; }
  tri(x, z) { // the corner heights around a point and how much each one counts
    const n = this.n, a = clamp((x - this.x0) / this.sx, 0, n - 1.0001), b = clamp((z - this.z0) / this.sz, 0, n - 1.0001), i = a | 0, j = b | 0, f = a - i, g = b - j, K = this.K ||= [0, 0, 0], W = this.W ||= [0, 0, 0]; if (f + g <= 1) { K[0] = j * n + i; K[1] = j * n + i + 1; K[2] = j * n + n + i; W[0] = 1 - f - g; W[1] = f; W[2] = g; } else { K[0] = j * n + n + i + 1; K[1] = j * n + n + i; K[2] = j * n + i + 1; W[0] = f + g - 1; W[1] = 1 - f; W[2] = 1 - g; }
  }
  top(x, z) { if (!this.def) return -.01; this.tri(x, z); return this.def.pos[1] + this.h[this.K[0]] * this.W[0] + this.h[this.K[1]] * this.W[1] + this.h[this.K[2]] * this.W[2]; }
  normal(x, z, out) { if (!this.def) return out.set(0, 1, 0); this.tri(x, z); const a = this.nor.array; out.set(0, 0, 0); for (let k = 0; k < 3; k++) { const i = this.K[k] * 3, w = this.W[k]; out.x += a[i] * w; out.y += a[i + 1] * w; out.z += a[i + 2] * w; } return out.normalize(); }
}

export class Mud {
  // w: the scene's world settings. layers: [{ def, mesh, type }]. still: only for looking at, in the editor
  constructor({ scene, w, layers, objects, quality = 'high', news, still }) {
    this.w = w; this.scene = scene; this.news = news; this.still = still; this.N = quality === 'low' ? 32 : 64; this.c = T / this.N; this.root = new THREE.Group(); scene.add(this.root); this.queue = new Set(); this.count = 0; this.max = quality === 'low' ? 160 : quality === 'ultra' ? 620 : 420; this.rain = 0; this.eye = new V(); this.idx = {}; this.seen = 0; this.at = new V(); this.tmp = new V();
    this.areas = []; let wet = 0, n = 0; for (const o of objects) { if (o.kind === 'mud') { const a = o.rot[1] * Math.PI / 180; this.areas.push({ o, x: o.pos[0], z: o.pos[2], cos: Math.cos(a), sin: Math.sin(a), hx: o.size[0] / 2, hz: o.size[2] / 2, S: o.depth, wet: o.wet }); wet += o.wet; n++; } else if (o.kind === 'road' && o.surface === 'mud') { const S = o.depth ?? .4, W = o.wet ?? .7; this.areas.push({ o, path: roadPath(o, 1).map(f => ({ x: f.p.x + o.pos[0], z: f.p.z + o.pos[2], rx: f.r.x, rz: f.r.z, tx: f.t.x, tz: f.t.z })), hw: o.width / 2, S, wet: W }); wet += W; n++; } }
    this.areaWet = n ? wet / n : .6; this.layers = layers.map(l => new Layer(this, l.def, l.mesh, l.type)); this.deep = Math.max(0, ...this.areas.map(a => a.S), ...this.layers.map(l => l.give * 1.6)); this.on = this.deep > 0; if (this.on) this.lay();
  }
  lay() { // mud that is there from the start
    const want = new Map(); for (const a of this.areas) { const mark = (x, z, r) => { for (let i = Math.floor((x - r) / T); i <= Math.floor((x + r) / T); i++) for (let j = Math.floor((z - r) / T); j <= Math.floor((z + r) / T); j++) want.set(i + ',' + j, [i, j]); }; if (a.path) for (const f of a.path) mark(f.x, f.z, a.hw + .6); else { const r = Math.hypot(a.hx, a.hz); for (let x = -a.hx; x <= a.hx + .1; x += 2) for (let z = -a.hz; z <= a.hz + .1; z += 2) mark(a.x + x * a.cos + z * a.sin, a.z - x * a.sin + z * a.cos, .6); void r; } }
    if (want.size > 260) { this.N = 32; this.c = T / 32; } for (const [i, j] of want.values()) { if (this.count > 1100) break; for (const L of this.layers) { const x = (i + .5) * T, z = (j + .5) * T; if (!L.def && this.layers.some(q => q.def && q.has(x, z) && q.top(x, z) > 0)) continue; this.tile(L, i, j, true); } }
  }
  area(t, L) { // fills in the mud around a new tile
    const N = this.N, c = this.c, ox = t.i * T, oz = t.j * T; let any = false; for (const a of this.areas) { let near = null; if (a.path) { const m = T * .71 + a.hw + 1.5, cx = ox + T / 2, cz = oz + T / 2; near = a.path.filter(f => Math.hypot(f.x - cx, f.z - cz) < m); if (!near.length) continue; } else if (Math.hypot(a.x - ox - T / 2, a.z - oz - T / 2) > Math.hypot(a.hx, a.hz) + T * .8) continue;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = ox + i * c, z = oz + j * c, q = j * N + i; let m, d; const n1 = noise(x * .55, z * .55), n2 = noise(x * 1.9 + 7, z * 1.9), n3 = noise(x * .17 + 3, z * .17);
        if (near) { let b = 1e9, lat = 0, s = 0; for (let k = 0; k < near.length; k++) { const f = near[k], e = (x - f.x) ** 2 + (z - f.z) ** 2; if (e < b) { b = e; lat = (x - f.x) * f.rx + (z - f.z) * f.rz; s = k; } } b = Math.sqrt(b); void s; m = 1 - step(a.hw - 1.1, a.hw + .35, b + (n1 - .5) * 1.1); if (m <= 0) continue; const wob = (n3 - .5) * 1.3, e = Math.abs(lat - wob) - .84, rut = Math.exp(-e * e / .055) * (.45 + .75 * n1), mid = Math.exp(-((lat - wob) ** 2) / .16) * .1; d = a.S * m * (.1 + .38 * rut + .22 * (n2 - .35) * n1 - mid + .24 * step(.5, .85, n3) * n1); }
        else { const px = x - a.x, pz = z - a.z, u = Math.abs(px * a.cos - pz * a.sin) / a.hx, v = Math.abs(px * a.sin + pz * a.cos) / a.hz, r = Math.pow(u ** 2.6 + v ** 2.6, 1 / 2.6); m = 1 - step(.78, 1.02, r + (n1 - .5) * .2); if (m <= 0) continue; d = a.S * m * (.08 + .42 * n1 * n1 + .22 * (n2 - .4) * n1 + .2 * n3); }
        any = true; const S = Math.max(L.give * (1 - m), a.S * step(.05, .6, m)), had = t.M[q]; if (!had || S > t.S[q]) { t.M[q] = Math.max(had, m); t.S[q] = S; t.W[q] = a.wet; t.D[q] = clamp(had ? Math.max(d, t.D[q]) : d, -.12, S); } } } t.area = any; return any;
  }
  tile(L, i, j, mud) {
    const key = (i + 512) * 1024 + j + 512, old = L.tiles.get(key); if (old) return old; const x = (i + .5) * T, z = (j + .5) * T; if (Math.abs(x) > FAR - T || Math.abs(z) > FAR - T) return null; if (L.def && !(L.has(i * T, j * T) && L.has(i * T + T, j * T + T))) return null;
    const n = this.N * this.N, t = { L, i, j, key, D: new Float32Array(n), A: new Float32Array(n), M: new Float32Array(n), S: new Float32Array(n).fill(L.give), W: new Float32Array(n).fill(0), O: new Float32Array(n), B: new Float32Array(n), F: new Float32Array(n), used: this.seen, x, z };
    const is = this.areas.length ? this.area(t, L) : false; if (mud && !is) return null; L.tiles.set(key, t); this.count++; this.dirty(t); for (const [a, b] of [[-1, 0], [0, -1], [-1, -1]]) { const q = L.tiles.get(key + a * 1024 + b); if (q) this.dirty(q); } if (this.count > this.max && !is) this.forget(); return t;
  }
  forget() { // the marks that are furthest away go first
    let best = null, far = 0; for (const L of this.layers) for (const t of L.tiles.values()) { if (t.area || t.used === this.seen) continue; const d = (t.x - this.eye.x) ** 2 + (t.z - this.eye.z) ** 2; if (d > far) { far = d; best = t; } } if (best && far > 900) this.drop(best);
  }
  drop(t) { const L = t.L; L.tiles.delete(t.key); this.queue.delete(t); this.count--; this.cover(t, 0); if (t.mesh) { this.root.remove(t.mesh); t.mesh.geometry.dispose(); } }
  cover(t, v) { const k = (t.j & 255) * 256 + (t.i & 255), d = t.L.data; if (d[k] !== v) { d[k] = v; t.L.mask.needsUpdate = true; } }
  dirty(t) { this.queue.add(t); }
  // ---------- asking and changing single points ----------
  cell(L, gi, gj, make) { const N = this.N, i = Math.floor(gi / N), j = Math.floor(gj / N), key = (i + 512) * 1024 + j + 512; let t = this.last; if (!t || t.key !== key || t.L !== L || t.dead) { t = L.tiles.get(key); if (!t && make) t = this.tile(L, i, j); if (!t) return null; this.last = t; } this.q = (gj - j * N) * N + gi - i * N; return t; }
  depth(L, x, z) { const c = this.c, a = x / c, b = z / c, i = Math.floor(a), j = Math.floor(b), f = a - i, g = b - j; let s = 0; for (let k = 0; k < 4; k++) { const t = this.cell(L, i + (k & 1), j + (k >> 1)); if (t) s += t.D[this.q] * (k & 1 ? f : 1 - f) * (k >> 1 ? g : 1 - g); } return s; }
  soft(L, x, z) { const t = this.cell(L, Math.round(x / this.c), Math.round(z / this.c)); if (!t) { this.mud = 0; return L.give * this.soak(L); } const k = this.q; this.mud = t.M[k]; return t.M[k] > .05 ? t.S[k] : L.give * this.soak(L); }
  soak(L) { return L.type === 'grass' || L.type === 'dirt' ? 1 + (L.free ? .3 : .8) * this.rain : 1; } // rain makes earth softer
  layerAt(x, z) { let b = null, h = -1e9; for (const L of this.layers) if (L.has(x, z)) { const y = L.top(x, z); if (y > h) { h = y; b = L; } } return b; }
  lowAt(x, z, y) { if (!this.on) return 0; const L = this.layerAt(x, z); return L && Math.abs(L.top(x, z) - y) < .5 ? this.depth(L, x, z) : 0; }
  // ---------- wheels ----------
  // where a wheel comes to rest: how far under the old surface, and how much of a wall is in front of it
  under(L, x, z, fx, fz, r, hw) {
    const sx = -fz * hw * .6, sz = fx * hw * .6; let best = 1e9; const G = this.G ||= new Float64Array(OFF.length); for (let i = 0; i < OFF.length; i++) { const a = OFF[i] * r, px = x + fx * a, pz = z + fz * a, d = (this.depth(L, px + sx, pz + sz) + this.depth(L, px - sx, pz - sz)) / 2 + DROP[i] * r; G[i] = d; if (d < best) best = d; }
    let s = 0, l = 0; for (let i = 0; i < OFF.length; i++) { const k = Math.exp((best - G[i]) / .014); s += k; l += k * OFF[i]; } this.lean = l / s; this.ahead = G; return best;
  }
  press(L, w, x, z, fx, fz, N, full, v, slip, side, dt) { // the wheel's weight, its spin and its sliding shape the ground. Answers how hard it is to roll through
    const S = this.soft(L, x, z), mud = this.mud; if (S < .004) { this.S = 0; return 0; } const c = this.c, r = w.r, hw = Math.max(c * .75, w.w * .5), load = N / full, p = clamp(N / (hw * 2 * r * .9) / 5e4, 0, 2), bog = clamp((S - .42) / .38, 0, 1), z0 = S * clamp(.2 + .32 * p + bog * .1, 0, .85), rate = 1 - Math.exp(-dt * (5 + Math.abs(v) * 9)), spin = clamp(Math.abs(slip) - .6, 0, 14), dig = (spin * .014 + clamp(Math.abs(side) - .5, 0, 8) * .008) * load * dt * (S > .15 ? 1 : .4), R = r * .78, B = hw + c * 2.2, E = Math.max(R, B) + r * .8; let got = 0, n = 0;
    const i0 = Math.floor((x - E) / c), i1 = Math.ceil((x + E) / c), j0 = Math.floor((z - E) / c), j1 = Math.ceil((z + E) / c), back = -Math.sign(slip || 1), lump = Math.min(.15, S * .4); this.S = S; this.M0 = mud; w.odo = (w.odo || 0) + v * dt;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = i * c - x, dz = j * c - z, a = dx * fx + dz * fz, b = -dx * fz + dz * fx, q = Math.abs(b); if (q > hw + c * .45 || Math.abs(a) > R) continue; const t = this.cell(L, i, j, true); if (!t) continue; const k = this.q, d = t.D[k], top = t.M[k] > .05 ? t.S[k] : S, lim = r * (1 - Math.sqrt(1 - (a / r) ** 2)), edge = Math.min(1, (hw + c * .55 - q) / (c * .8)), to = Math.max(d, Math.min(z0, top * .85) * edge - lim); let e = d + (to - d) * rate; if (e < top) e = Math.min(top, e + dig * (1 - Math.abs(a) / r)); if (e - d > 1e-5 || t.A[k] < .2 && lim < .03) { got += e - d; t.D[k] = e; t.A[k] = Math.max(t.A[k], Math.min(clamp(.1 + S * S * 34 + spin * (.1 + S) + Math.abs(side) * .04, 0, 1), t.A[k] + rate * clamp(S * 9, .3, 1))); t.used = this.seen; if (lim < .05) { t.O[k] = w.odo; t.B[k] = b / hw; t.F[k] = Math.min(1, t.F[k] * .5 + clamp(1.2 - spin * .25, 0, 1) * .7); } this.dirty(t); } n++; }
    if (got > 1e-4 && S > .03) { const put = got * .42; let m = 0; const list = this.list ||= []; list.length = 0; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = i * c - x, dz = j * c - z, a = dx * fx + dz * fz, b = Math.abs(-dx * fz + dz * fx), s = b > hw + c * .45 && b < B && Math.abs(a) < R, h = spin > 1 && b < hw + c && a * back > r * .8 && a * back < r * 1.5; if (!s && !h) continue; list.push(i, j, h ? 1.6 : 1); m += h ? 1.6 : 1; } for (let q = 0; q < list.length; q += 3) { const t = this.cell(L, list[q], list[q + 1], true); if (!t) continue; const k = this.q; if (t.D[k] > -lump) { t.D[k] = Math.max(-lump, t.D[k] - put / m * list[q + 2] * (.75 + .5 * hash(list[q], list[q + 1]))); t.A[k] = Math.min(1, t.A[k] + .06); t.F[k] *= .97; this.dirty(t); } } }
    const d = Math.sign(v) || 1, front = d > 0 ? (this.ahead[7] - DROP[7] * r) : (this.ahead[1] - DROP[1] * r); return p * 5e4 * hw * 2 * Math.max(0, z0 - front) * (.2 + bog * .3) + N * bog * .1 + N * .04 * clamp(S * 4, 0, 1) + Math.abs(v) * S * (60 + 150 * mud + 420 * bog);
  }
  settle(L, x, z, r) { // steep walls slide down
    const c = this.c, most = c * 1.15, i0 = Math.floor((x - r) / c), j0 = Math.floor((z - r) / c), n = Math.ceil(r * 2 / c); for (let j = j0; j <= j0 + n; j++) for (let i = i0; i <= i0 + n; i++) { const t = this.cell(L, i, j); if (!t) continue; const k = this.q, d = t.D[k]; for (let s = 0; s < 2; s++) { const u = this.cell(L, i + (s ? 0 : 1), j + (s ? 1 : 0)); if (!u) continue; const m = this.q, e = d - u.D[m]; if (Math.abs(e) > most) { const g = (Math.abs(e) - most) * .3 * Math.sign(e); t.D[k] -= g; u.D[m] += g; t.A[k] = Math.max(t.A[k], .4); u.A[m] = Math.max(u.A[m], .4); this.dirty(t); this.dirty(u); } } }
  }
  water(t, k, x, z) { const M = t.M[k], W = M > .3 ? t.W[k] : this.rain * .55; if (W < .05 || t.D[k] < .03) return 0; const S = t.S[k], n = noise(x * .12 + 31, z * .12), lev = S * (1.12 - .85 * W * (.55 + .9 * n)) * (M > .3 ? 1 : 1.1); return Math.max(0, t.D[k] - Math.max(.03, lev)); } // how deep the water stands there
  pool(L, x, z) { const t = this.cell(L, Math.round(x / this.c), Math.round(z / this.c)); return t && this.flat(t) ? this.water(t, this.q, x, z) : 0; }
  flat(t) { if (t.flat === undefined) { const L = t.L; t.flat = !L.def || Math.abs(L.top(t.x - 3, t.z) - L.top(t.x + 3, t.z)) < .9 && Math.abs(L.top(t.x, t.z - 3) - L.top(t.x, t.z + 3)) < .9; } return t.flat; }
  // ---------- drawing ----------
  index(s) { if (this.idx[s]) return this.idx[s]; const N = this.N, R = N + 1, I = []; for (let j = 0; j < N; j += s) for (let i = 0; i < N; i += s) { const a = j * R + i, b = a + s, c = a + s * R, d = c + s; I.push(a, c, b, b, c, d); } const E = R * R; for (let i = 0; i < N; i += s) { const e = (a, b, p, q, f) => f ? I.push(a, b, p, b, q, p) : I.push(a, p, b, b, p, q); e(i, i + s, E + i, E + i + s, 1); e(N * R + i, N * R + i + s, E + R + i, E + R + i + s, 0); e(i * R, i * R + s * R, E + R * 2 + i, E + R * 2 + i + s, 0); e(i * R + N, i * R + s * R + N, E + R * 3 + i, E + R * 3 + i + s, 1); } return this.idx[s] = new THREE.BufferAttribute(new Uint16Array(I), 1); }
  make(t) {
    const N = this.N, R = N + 1, n = R * R + R * 4, L = t.L, g = new THREE.BufferGeometry(), A = (k, s) => { const a = new THREE.BufferAttribute(new Float32Array(n * s), s); g.setAttribute(k, a); return a.array; }, P = A('position', 3); A('normal', 3); A('mA', 4); A('mT', 3); t.base = new Float32Array(R * R); const v = new V(); let lo = 1e9, hi = -1e9; const B = L.def ? A('bn', 3) : null;
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) { const k = j * R + i, x = i * this.c, z = j * this.c, y = t.base[k] = L.top(t.i * T + x, t.j * T + z); lo = Math.min(lo, y); hi = Math.max(hi, y); P[k * 3] = x; P[k * 3 + 2] = z; if (B) L.normal(t.i * T + x, t.j * T + z, v).toArray(B, k * 3); }
    for (let i = 0; i < R; i++) [[i, i, -1], [N * R + i, i, N + 1], [i * R, -1, i], [i * R + N, N + 1, i]].forEach(([from, a, b], s) => { const k = R * R + R * s + i, o = .05; P[k * 3] = P[from * 3] + (s === 2 ? -o : s === 3 ? o : 0); P[k * 3 + 2] = P[from * 3 + 2] + (s === 0 ? -o : s === 1 ? o : 0); if (B) for (let q = 0; q < 3; q++) B[k * 3 + q] = B[from * 3 + q]; void a; void b; });
    g.boundingSphere = new THREE.Sphere(new V(T / 2, (lo + hi) / 2, T / 2), Math.hypot(T, hi - lo + 1.5) * .75); const m = t.mesh = new THREE.Mesh(g, L.mat()); m.position.set(t.i * T, 0, t.j * T); m.receiveShadow = true; m.castShadow = !!L.def; m.userData.mud = true; this.root.add(m); m.updateMatrixWorld(); m.matrixAutoUpdate = false; t.lod = 0;
  }
  build(t) {
    if (!t.mesh) this.make(t); const N = this.N, R = N + 1, c = this.c, L = t.L, a = t.mesh.geometry.attributes, P = a.position.array, Q = a.normal.array, X = a.mA.array, Y = a.mT.array, W = this.H ||= new Float32Array((N + 3) * (N + 3)), K = N + 3, ds = [], wetAt = this.flat(t);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) ds.push(L.tiles.get(t.key + i * 1024 + j)); const get = (i, j) => { const u = i < 0 ? 0 : i >= N ? 2 : 1, v = j < 0 ? 0 : j >= N ? 2 : 1, q = ds[v * 3 + u]; this.k = (v === 0 ? j + N : v === 2 ? j - N : j) * N + (u === 0 ? i + N : u === 2 ? i - N : i); return q; };
    for (let j = -1; j <= N + 1; j++) for (let i = -1; i <= N + 1; i++) { const q = get(i, j), at = (j + 1) * K + i + 1; if (!q) { W[at] = 0; if (i >= 0 && j >= 0 && i <= N && j <= N) { const k = j * R + i; X[k * 4] = X[k * 4 + 1] = X[k * 4 + 2] = X[k * 4 + 3] = 0; Y[k * 3 + 2] = 0; } continue; } const k0 = this.k; let d = q.D[k0]; const wd = wetAt ? this.water(q, k0, t.i * T + i * c, t.j * T + j * c) : 0; d -= wd; W[at] = d; if (i < 0 || j < 0 || i > N || j > N) continue; const k = j * R + i; X[k * 4] = q.A[k0]; X[k * 4 + 1] = q.M[k0]; X[k * 4 + 2] = wd; X[k * 4 + 3] = Math.max(0, d); Y[k * 3] = q.O[k0]; Y[k * 3 + 1] = q.B[k0]; Y[k * 3 + 2] = q.F[k0]; }
    const B = a.bn?.array; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const k = j * R + i, at = (j + 1) * K + i + 1; P[k * 3 + 1] = t.base[k] - W[at]; const gx = ((W[at + 1] - W[at - 1]) * 2 + W[at + 1 + K] - W[at - 1 + K] + W[at + 1 - K] - W[at - 1 - K]) / (8 * c), gz = ((W[at + K] - W[at - K]) * 2 + W[at + K + 1] - W[at - K + 1] + W[at + K - 1] - W[at - K - 1]) / (8 * c); let x = gx, y = 1, z = gz; if (B) { x += B[k * 3] / B[k * 3 + 1]; z += B[k * 3 + 2] / B[k * 3 + 1]; } const l = 1 / Math.sqrt(x * x + y * y + z * z); Q[k * 3] = x * l; Q[k * 3 + 1] = l; Q[k * 3 + 2] = z * l; }
    for (let s = 0; s < 4; s++) for (let i = 0; i < R; i++) { const k = R * R + R * s + i, f = s === 0 ? i : s === 1 ? N * R + i : s === 2 ? i * R : i * R + N; P[k * 3 + 1] = P[f * 3 + 1] - .05; for (let q = 0; q < 3; q++) { Q[k * 3 + q] = Q[f * 3 + q]; Y[k * 3 + q] = Y[f * 3 + q]; } for (let q = 0; q < 4; q++) X[k * 4 + q] = X[f * 4 + q]; }
    for (const k of ['position', 'normal', 'mA', 'mT']) a[k].needsUpdate = true; this.cover(t, 255);
  }
  update(eye, rain = 0, most = 7) { // call once for every picture
    if (!this.on) return; this.seen++; this.eye.copy(eye); this.rain = rain; if (this.queue.size) { const L = [...this.queue]; const d = t => (t.x - eye.x) ** 2 + (t.z - eye.z) ** 2; if (L.length > most) L.sort((a, b) => d(a) - d(b)); for (const t of L.slice(0, most)) { this.queue.delete(t); if (t.L.tiles.get(t.key) === t) { const far = d(t); if (far > 22500 && t.mesh && this.seen % 8) this.queue.add(t); else this.build(t); } } }
    if (this.seen % 6 === 1 || this.still) for (const L of this.layers) for (const t of L.tiles.values()) { if (!t.mesh) continue; const d = Math.hypot(t.x - eye.x, t.z - eye.z), s = Math.min(8, (d < 30 ? 1 : d < 62 ? 2 : d < 130 ? 4 : 8) / (this.N === 32 ? 2 : 1) | 0) || 1; if (t.lod !== s) { t.lod = s; t.mesh.geometry.setIndex(this.index(s)); } }
  }
  all() { while (this.queue.size) this.update(this.eye, this.rain, 1e9); } // everything at once, before the game shows
  remove() { for (const L of this.layers) { for (const t of L.tiles.values()) t.mesh?.geometry.dispose(); L.mask.dispose(); L.m?.dispose(); L.data.fill(0); } this.scene.remove(this.root); this.on = false; }
}

// ---------- mud on cars ----------
// Splashes up from the wheels, and comes off again in rain and water.
export function soilCar(car) {
  if (car.soil) return car.soil; const u = car.soil = { dirtI: { value: new THREE.Matrix4() }, dirtK: { value: new THREE.Vector4(0, 0, car.size[1], 0) } }, seen = new Map();
  car.t.node.traverse(m => { if (!m.isMesh || m.userData.ghost) return; const go = k => { if (!k.isMeshStandardMaterial || k.userData.soiled) return k; let n = seen.get(k); if (n) return n; n = k.clone(); const was = k.onBeforeCompile, key = k.customProgramCacheKey.bind(k); n.userData.soiled = true; n.onBeforeCompile = (s, r) => { was.call(k, s, r); Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 dirtI;varying vec3 dP,dL;').replace('#include <project_vertex>', '#include <project_vertex>\ndP=(dirtI*modelMatrix*vec4(transformed,1.)).xyz;dL=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec4 dirtK;varying vec3 dP,dL;float dH(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}float dN(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(dH(i),dH(i+vec3(1,0,0)),f.x),mix(dH(i+vec3(0,1,0)),dH(i+vec3(1,1,0)),f.x),f.y),mix(mix(dH(i+vec3(0,0,1)),dH(i+vec3(1,0,1)),f.x),mix(dH(i+vec3(0,1,1)),dH(i+vec3(1,1,1)),f.x),f.y),f.z);}`).replace('#include <lights_physical_fragment>', `if(dirtK.x>.003){float a=dN(dP*3.1)*.5+dN(dP*9.)*.3+dN(dP*31.)*.2,sp=dN(dP*vec3(38.,38.,38.)),h=dP.y/dirtK.z,low=1.-h*1.25,d=smoothstep(.5,.66,a*.7+low*.55*sqrt(dirtK.x)+(dirtK.x-.5)*.3-.08);d=max(d,smoothstep(.8-.24*dirtK.x*(1.25-h),.86-.2*dirtK.x*(1.25-h),sp)*min(1.,dirtK.x*2.));d*=min(1.,dirtK.x*4.);vec3 c=mix(vec3(.2,.135,.083),vec3(.085,.053,.03),dirtK.y)*(.65+.7*a);diffuseColor.rgb=mix(diffuseColor.rgb,c,d*.96);roughnessFactor=mix(roughnessFactor,mix(.95,.5,dirtK.y),d);metalnessFactor*=1.-d;${n.transparent ? 'diffuseColor.a=mix(diffuseColor.a,.9,d*.75);' : ''}dirtD=d;}\n#include <lights_physical_fragment>\n`).replace('void main() {', 'float dirtD=0.;\nvoid main() {'); if (k.isMeshPhysicalMaterial) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', '#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=1.-dirtD;\n#endif\n#include <lights_fragment_begin>'); }; n.customProgramCacheKey = () => key() + ' dirty' + (k.transparent ? 't' : ''); seen.set(k, n); return n; }; m.material = Array.isArray(m.material) ? m.material.map(go) : go(m.material); });
  return u;
}
