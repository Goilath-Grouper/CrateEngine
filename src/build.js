// Turns the objects of a game into things you can see. Used by both the editor and the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { body, style } from './people.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { unpackHeights, packHeights } from './data.js';
import { SunShadow } from './light.js';
import { Climate, KINDS } from './climate.js';
import { textures, drawOn, dress, hillMaterial, isSurface, TILE, AIR, LEAF, season } from './surface.js';

const V = THREE.Vector3;
export const rad = Math.PI / 180;

// ---------- noise ----------
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y, s = 1, wrap = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), f = x - xi, g = y - yi, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const w = i => wrap ? ((i % wrap) + wrap) % wrap : i;
  const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s), c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x, y, s, oct = 4, wrap = 0) => { let t = 0, a = .5, n = 0; for (let i = 0; i < oct; i++) { t += a * noise(x, y, s + i, wrap); n += a; a *= .5; x *= 2; y *= 2; wrap *= 2; } return t / n; };

// ---------- materials ----------
const FIN = { matte: [.92, 0], satin: [.45, 0], gloss: [.25, 0], metal: [.38, .9], chrome: [.05, 1], glass: [.03, 0], glow: [.5, 0] };
const TINT = 1.28, pics = new Map(); // the drawn textures are a bit dark, so the color comes out as picked
function picture(path) { // a picture of your own on a surface
  if (!pics.has(path)) { const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; pics.set(path, t); getFile(path).then(b => createImageBitmap(new Blob([b]), { imageOrientation: 'flipY' })).then(b => { t.image = b; t.flipY = false; t.needsUpdate = true; }).catch(e => { console.warn(e); pics.delete(path); }); } return pics.get(path);
}
export const isPicture = t => /^assets\//.test(t || '');
export function material(o, how) {
  const [rough, metal] = FIN[o.finish] || FIN.matte, own = isPicture(o.texture), t = own ? { map: picture(o.texture) } : textures(o.texture);
  const p = { color: new THREE.Color(o.color || '#cccccc'), roughness: rough, metalness: metal, map: t.map || null, normalMap: t.normalMap || null, normalScale: new THREE.Vector2(1, 1) };
  if (t.map && !own) { p.color.multiplyScalar(TINT); if (o.finish === 'metal') p.roughness = .5; }
  let m;
  if (o.finish === 'gloss') m = new THREE.MeshPhysicalMaterial({ ...p, clearcoat: 1, clearcoatRoughness: .05 });
  else if (o.finish === 'glass') m = new THREE.MeshPhysicalMaterial({ ...p, transparent: true, opacity: .32, side: THREE.DoubleSide });
  else m = new THREE.MeshStandardMaterial(p);
  if (o.finish === 'glow') { m.emissive = new THREE.Color(o.color); m.emissiveIntensity = 2.2; if (t.map) m.emissiveMap = t.map; }
  return isSurface(o.texture) ? dress(m, o.texture, how) : m;
}

// ---------- shapes, sized in metres so textures keep their scale ----------
function boxUV(g, tile, fit = null, right = !!fit) { // lays the texture on flat, whichever way a face points. fit stretches it over each side instead, right keeps pictures from being mirrored
  g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), x = Math.abs(nx), y = Math.abs(ny), z = Math.abs(nz); let u, v, a, b;
    if (y >= x && y >= z) { u = p.getX(i); v = -p.getZ(i) * Math.sign(ny); a = 0; b = 2; } else if (x >= z) { u = -p.getZ(i) * Math.sign(nx); v = p.getY(i); a = 2; b = 1; } else { u = p.getX(i) * Math.sign(nz); v = p.getY(i); a = 0; b = 1; }
    if (!right) { u = Math.abs(u) * Math.sign(b === 1 && a === 2 ? p.getZ(i) : p.getX(i)); if (b === 2) v = p.getZ(i); } uv[i * 2] = fit ? u / fit[a] + .5 : u / tile; uv[i * 2 + 1] = fit ? v / fit[b] + .5 : v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
export function rampPoints([l, h, w]) { const x = l / 2, y = h / 2, z = w / 2; return [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z]]; }
function rampGeo(size) {
  const p = rampPoints(size), f = [[0, 2, 1], [3, 4, 5], [0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4], [0, 3, 5], [0, 5, 2]], a = [];
  for (const t of f) for (const i of t) a.push(...p[i]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g;
}
function loopGeo([l, h, w]) { // a full circle that leads in on one side and out on the other
  const R = h / 2, n = 72, th = .25, pos = [], idx = [], lane = w / 2;
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2, x = Math.sin(a) * R * (l / h), y = -Math.cos(a) * R, z0 = (i / n - .5) * lane;
    const nx = -Math.sin(a), ny = Math.cos(a);
    for (const [s, k] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) pos.push(x - nx * th * k, y - ny * th * k, z0 + s * lane / 2);
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, a + 4, b, b, a + 4, b + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
export function shapeGeo(o) {
  const [w, h, d] = o.size, tile = o.tile > 0 ? o.tile : TILE[o.texture] || 2, fit = isPicture(o.texture) && !(o.tile > 0) ? o.size : null; let g;
  switch (o.kind) {
    case 'ball': g = new THREE.SphereGeometry(w / 2, 40, 24); { const a = fit ? 1 : Math.max(2, Math.round(Math.PI * w / tile)), b = fit ? 1 : Math.max(1, Math.round(Math.PI * w / 2 / tile)); g.attributes.uv.array.forEach((x, i, q) => { q[i] = x * (i % 2 ? b : a); }); } return g;
    case 'cylinder': g = new THREE.CylinderGeometry(w / 2, w / 2, h, 40); return fit ? g : curveUV(g, w, h, tile);
    case 'cone': g = new THREE.ConeGeometry(w / 2, h, 40); return fit ? g : curveUV(g, w, h, tile);
    case 'ramp': return boxUV(rampGeo(o.size), tile, fit, isPicture(o.texture));
    case 'loop': return boxUV(loopGeo(o.size), tile);
    default: return boxUV(new THREE.BoxGeometry(w, h, d), tile, fit, isPicture(o.texture));
  }
}
function curveUV(g, w, h, tile) { const n = g.attributes.normal, p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) if (Math.abs(n.getY(i)) > .99) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile); else uv.setXY(i, Math.max(1, Math.round(uv.getX(i) * 0 + Math.PI * w / tile)) * uv.getX(i), uv.getY(i) * h / tile); return g; }

// ---------- roads ----------
export function roadPath(o, step = 1.5) { // evenly spaced frames along the road: place, direction, right, up
  const pts = o.points.map(p => new V(...p)); if (pts.length < 2) return [];
  const c = new THREE.CatmullRomCurve3(pts, !!o.loop && pts.length > 2, 'centripetal'); c.arcLengthDivisions = Math.max(200, pts.length * 40);
  const len = c.getLength(), n = Math.max(2, Math.round(len / step)), out = [], loop = c.closed;
  for (let i = 0; i <= n; i++) { const p = c.getPointAt(i / n), t = c.getTangentAt(i / n); out.push({ p, t, s: len * i / n }); }
  for (let i = 0; i <= n; i++) {
    const a = out[loop ? (i - 3 + n) % n : Math.max(0, i - 3)].t, b = out[loop ? (i + 3) % n : Math.min(n, i + 3)].t, f = out[i];
    f.k = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z) / (6 * len / n); // how sharp the turn is; + is to the right
  }
  for (let i = 0; i <= n; i++) {
    const f = out[i]; let k = 0, m = 0; for (let j = -6; j <= 6; j++) { const q = loop ? out[(i + j + n) % n] : out[Math.min(n, Math.max(0, i + j))]; k += q.k; m++; }
    const lean = Math.max(-1, Math.min(1, k / m * 45)) * (o.bank || 0) * rad;
    const r = new V(-f.t.z, 0, f.t.x).normalize(); f.r = r.clone().multiplyScalar(Math.cos(lean)).add(new V(0, -Math.sin(lean), 0)); f.u = new V().crossVectors(f.r, f.t).normalize(); f.lift = Math.abs(Math.sin(lean)) * o.width / 2;
  }
  out.length_ = len; out.loop = loop; return out;
}
const ROADCOL = { asphalt: '#4a4d50', concrete: '#a6a49c', dirt: '#7d6146', ice: '#cfe6ee', wood: '#9a6d42', gravel: '#8f8a80', cobble: '#85827c' };
export const UNSEEN = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
export function buildRoad(o) {
  const g = new THREE.Group(), fr = roadPath(o); g.userData.path = fr; if (fr.length < 2) return g; const mud = o.surface === 'mud'; // the ground itself is the road there
  const up = .06, W = o.width / 2, n = fr.length, strip = (prof, mat, { every = 0, shadow = false, solid = false, tile = 4 } = {}) => { // prof: [side offset, height] points across the road
    const pos = [], uv = [], idx = [], m = prof.length;
    for (const f of fr) { let w = 0; prof.forEach(([x, y], i) => { if (i) w += Math.hypot(x - prof[i - 1][0], y - prof[i - 1][1]); pos.push(f.p.x + f.r.x * x + f.u.x * y, f.p.y + up + f.lift + f.r.y * x + f.u.y * y, f.p.z + f.r.z * x + f.u.z * y); uv.push(w / tile, f.s / tile); }); }
    for (let i = 0; i < n - 1; i++) { if (every && Math.floor(fr[i].s / every) % 2) continue; for (let k = 0; k < m - 1; k++) { const a = i * m + k, b = a + 1, c = a + m, d = c + 1; idx.push(a, b, c, b, d, c); } }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(idx); q.computeVertexNormals();
    const s = new THREE.Mesh(q, mat); s.receiveShadow = true; s.castShadow = shadow; s.userData.solid = solid; g.add(s); return s;
  };
  const tex = { asphalt: 'asphalt', concrete: 'concrete', dirt: 'dirt', ice: 'ice', wood: 'wood', gravel: 'gravel', cobble: 'cobble' }[o.surface] || 'asphalt';
  const top = mud ? UNSEEN : material({ color: ROADCOL[o.surface] || ROADCOL.asphalt, texture: tex, finish: o.surface === 'ice' ? 'satin' : 'matte' }, { road: [W, o.surface === 'asphalt' ? 1 : o.surface === 'dirt' || o.surface === 'gravel' ? 2 : 3, o.worn ?? 1] });
  if (o.surface === 'asphalt') top.roughness = .82;
  strip([[-W - .6, -.7], [-W, 0], [-W / 2, 0], [0, 0], [W / 2, 0], [W, 0], [W + .6, -.7]], top, { solid: !mud }); if (mud) return g;
  const flat = (c, r = .7) => { const m = material({ color: c, texture: 'paint', finish: 'matte' }, { road: [0, 9, 0] }); m.roughness = r; m.color.multiplyScalar(.95); m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; return m; };
  if (o.lines) { const w = flat('#e4e1d5'); strip([[-W + .55, .012], [-W + .7, .012]], w); strip([[W - .7, .012], [W - .55, .012]], w); strip([[-.08, .012], [.08, .012]], flat('#e4b63a'), { every: 3 }); }
  if (o.curbs) for (const s of [-1, 1]) { const a = s * (W - .5), b = s * W, p = [[Math.min(a, b), .015], [Math.max(a, b), .015]]; strip(p, flat('#e9e7df'), {}); strip(p.map(([x, y]) => [x, y + .004]), flat('#b5322a'), { every: 1.5 }); }
  if (o.walls !== 'none') for (const s of [-1, 1]) {
    const x = s * (W + .15), c = o.walls === 'rail';
    const p = c ? [[x, .35], [x + s * .08, .5], [x, .62], [x + s * .08, .75], [x, .9], [x + s * .16, .9], [x + s * .16, .35]] : [[x - s * .22, 0], [x - s * .05, .3], [x, .95], [x + s * .2, .95], [x + s * .25, .3], [x + s * .42, -.4]];
    const m = material(c ? { color: '#b9bfbd', finish: 'metal', texture: 'plain' } : { color: '#c4c1b6', texture: 'concrete', finish: 'matte' }); m.side = THREE.DoubleSide;
    strip(p, m, { solid: true, shadow: true, tile: 3 });
  }
  if (o.loop && o.lines) { // the start line
    const f = fr[0], q = new THREE.Mesh(boxUV(new THREE.BoxGeometry(1.6, .01, o.width - 1.4), 4 / 1.6), material({ color: '#e9e7df', texture: 'checker', finish: 'matte' })); q.material.polygonOffset = true; q.material.polygonOffsetFactor = -3; q.material.polygonOffsetUnits = -3;
    q.position.copy(f.p).addScaledVector(f.u, up + f.lift + .02); q.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.t, f.u, f.r)); q.receiveShadow = true; g.add(q);
  }
  return g;
}

// ---------- hills ----------
export function terrainHeights(o) {
  const n = o.res, saved = o.heights && unpackHeights(o.heights, n * n); if (saved) return saved;
  const h = new Float32Array(n * n), sc = o.size[0] / 60;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / (n - 1), v = j / (n - 1), edge = Math.min(u, 1 - u, v, 1 - v) * 8, mid = Math.hypot(u - .5, v - .5) * 5;
    h[j * n + i] = Math.pow(fbm(u * sc, v * sc, o.seed * 7, 5), 1.7) * o.hills * 2.2 * Math.min(1, edge) * Math.min(1, Math.max(0, mid - .3));
  }
  return h;
}
export function buildTerrain(o) {
  const n = o.res, h = terrainHeights(o), g = new THREE.PlaneGeometry(o.size[0], o.size[2], n - 1, n - 1); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, h[i]);
  g.computeVertexNormals();
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 5, p.getZ(i) / 5);
  const m = new THREE.Mesh(g, hillMaterial(o));
  m.receiveShadow = true; m.castShadow = true; m.userData.heights = h; return m;
}

// ---------- models ----------
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), models = new Map();
export let getFile = async path => { const r = await fetch(path.startsWith('lib/') ? '/' + path : path); if (!r.ok) throw Error(`Couldn't find ${path}`); return r.arrayBuffer(); };
export const setFiles = f => { getFile = f; };
export const forget = path => models.delete(path);
export const SWAY = { value: new THREE.Vector4(0, 0, 0, 0) }; // wind across, time, wind along, strength
function bend(m, s) { // how far each point of a tree may move: nothing at the foot, most at the top
  s.updateMatrixWorld(true); const b = s.userData.tall ||= new THREE.Box3().setFromObject(s), p = m.geometry.attributes.position, a = new Float32Array(p.count), v = new V(), H = b.max.y - b.min.y; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); const y = (v.y - b.min.y) / H; a[i] = Math.pow(Math.max(0, y), 1.7) * Math.min(1.4, H * .2) + Math.hypot(v.x, v.z) * .03 * y; } m.geometry.setAttribute('sway', new THREE.BufferAttribute(a, 1));
}
export const COAT = { value: 0 }; // how much snow lies on the trees
function swaying(k, turns) { if (k.userData.sways) return; k.userData.sways = true; k.onBeforeCompile = s => { s.uniforms.swayW = SWAY; s.uniforms.leafC = LEAF; s.uniforms.coat = COAT; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 leafC;uniform float coat;').replace('#include <map_fragment>', `#include <map_fragment>
{ float g=smoothstep(.0,.05,diffuseColor.g-max(diffuseColor.r,diffuseColor.b)*1.02);${turns ? 'diffuseColor.rgb=mix(diffuseColor.rgb,dot(diffuseColor.rgb,vec3(.3,.6,.1))*leafC.rgb*vec3(4.6,3.5,2.2),g*leafC.w*.9);' : ''}if(coat>0.){float u=normalize(transformNormalByInverseViewMatrix(normalize(vNormal),viewMatrix)).y*(gl_FrontFacing?1.:-1.);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.89,.93),coat*smoothstep(.15,.7,u)*.9);} }`); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sway;uniform vec4 swayW;').replace('#include <begin_vertex>', `#include <begin_vertex>
{ mat4 M=modelMatrix;
#ifdef USE_INSTANCING
M=M*instanceMatrix;
#endif
if(abs(determinant(mat3(M)))>1e-9){float h=M[3].x*.13+M[3].z*.17,t=swayW.y,e=swayW.w;vec3 d=vec3(swayW.x,0.,swayW.z);d/=max(length(d),.01);vec3 w=M[3].xyz+position;float a=(e*.55+e*.5*sin(t*(1.1+e*1.3)+h)+e*.22*sin(t*2.9+h*2.3))*sway;float f=sin(t*(3.+5.*e)+dot(position,vec3(5.1,3.7,4.3))+h*7.)*.05*(.25+e)*sway;transformed+=inverse(mat3(M))*(d*a+vec3(f,f*.5,-f)); } }`); }; k.customProgramCacheKey = () => turns ? 'sway leaf' : 'sway'; }
export function loadModel(path) {
  if (!models.has(path)) models.set(path, getFile(path).then(b => loader.parseAsync(b.slice(0), '')).then(q => {
    const s = q.scene, own = q.parser.json.asset?.generator || ''; s.userData.clips = q.animations || [];
    s.traverse(m => {
      if (!m.isMesh) return; m.castShadow = m.receiveShadow = true; if (m.isSkinnedMesh) m.frustumCulled = false;
      const leafy = /(^|\/)(tree|pine|palm|bush)\.glb$/.test(path); if (leafy) bend(m, s); for (const k of [].concat(m.material)) { if (leafy) swaying(k, /(tree|bush)\.glb$/.test(path)); if (k.transparent) { m.castShadow = false; k.depthWrite = false; } else k.shadowSide = THREE.DoubleSide; if (k.map) k.map.anisotropy = 8; if (k.alphaTest > 0) k.side = THREE.DoubleSide; }
    });
    body(s); s.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(s); s.userData.box = b; s.userData.own = own; return s;
  }).catch(e => { models.delete(path); throw e; }));
  return models.get(path);
}
const isWheel = n => /wheel|tire|tyre/i.test(n.name) && !/steer|arch|well/i.test(n.name);
export async function carModel(o) { // body and wheels as separate pieces, both facing +x with the ground at 0
  const src = await loadModel(o.model), g = src.clone(true), body = new THREE.Group(), wheels = [];
  g.rotation.y = (o.turn || 0) * rad; if (o.scale && o.scale !== 1) g.scale.setScalar(o.scale); g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g); g.position.y -= b.min.y; g.position.x -= (b.min.x + b.max.x) / 2; g.position.z -= (b.min.z + b.max.z) / 2; g.updateMatrixWorld(true);
  let found = []; g.traverse(n => { if (n !== g && isWheel(n) && !found.some(f => { let p = n.parent; while (p) { if (p === f) return true; p = p.parent; } return false; })) found.push(n); });
  if (found.length === 1 && found[0].children.length >= 4) found = [...found[0].children];
  const at = found.map(n => { const q = new THREE.Box3().setFromObject(n); return { n, c: q.getCenter(new V()), r: q.getSize(new V()).y / 2, w: q.getSize(new V()).z }; }).filter(q => q.r > .1);
  const pickd = []; for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const k = at.filter(q => Math.sign(q.c.x) === sx && Math.sign(q.c.z) === sz); if (k.length) pickd.push(k.sort((a, b) => b.r - a.r)[0]); }
  if (pickd.length === 4) for (const q of pickd) { const h = new THREE.Group(); h.position.copy(q.c); h.updateMatrixWorld(true); h.attach(q.n); q.n.position.y += 0; h.userData = { r: q.r, w: q.w }; wheels.push(h); }
  else { // no wheels of its own, so give it some
    const s = b.getSize(new V()), r = Math.min(.36, s.y * .27), geo = new THREE.CylinderGeometry(r, r, .24, 28).rotateX(Math.PI / 2), rim = new THREE.CylinderGeometry(r * .62, r * .62, .25, 10).rotateX(Math.PI / 2), m = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: .9 }), rm = new THREE.MeshStandardMaterial({ color: '#aab0b2', metalness: .9, roughness: .3 });
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const h = new THREE.Group(), t = new THREE.Mesh(geo, m), u = new THREE.Mesh(rim, rm); t.castShadow = true; h.add(t, u); h.position.set(x * s.x * .31, r, z * (s.z / 2 - .12)); h.userData = { r, w: .24 }; wheels.push(h); }
  }
  body.add(g);
  if (o.paint) { const seen = new Map(); g.traverse(m => { if (m.isMesh && /^(paint|body|carpaint|car_paint)/i.test(m.material.name)) { let k = seen.get(m.material); if (!k) { k = m.material.clone(); k.color.set(o.paint); seen.set(m.material, k); } m.material = k; } }); }
  const box = new THREE.Box3().setFromObject(body);
  return { body, wheels, box };
}
export function signTexture(o) {
  const [w, h] = o.size, H = 256, W = Math.max(64, Math.min(2048, Math.round(H * w / h))), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = o.back || '#1f3d36'; x.fillRect(0, 0, W, H); x.strokeStyle = o.color; x.lineWidth = 7; x.strokeRect(13, 13, W - 26, H - 26); x.fillStyle = o.color; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lines = String(o.text || '').split('\n').slice(0, 4); let s = Math.min(150, 200 / lines.length); do { x.font = `600 ${s}px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`; s -= 4; } while (s > 12 && Math.max(...lines.map(l => x.measureText(l).width)) > W - 60);
  lines.forEach((l, i) => x.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * (s + 4) * 1.05));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// build makes the visible part of one object. Anything slow (a model) fills in when it's loaded: await node.userData.ready
// ---------- lights that change: the starting tree and traffic lights ----------
const BULB = { white: '#fff2d0', amber: '#ffab1a', green: '#2dff6a', red: '#ff2a1a' };
function bulb(g, c, r, x, y, z) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshStandardMaterial({ color: new THREE.Color(BULB[c]).multiplyScalar(.16), emissive: BULB[c], emissiveIntensity: 0, roughness: .25 })); m.position.set(x, y, z); m.scale.x = .6; m.userData.on = false; g.add(m); return m; }
export function lightUp(m, on, k = 5) { if (m.userData.on === on) return; m.userData.on = on; m.material.emissiveIntensity = on ? k : 0; }
const steel = (c, r = .55) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: .5 });
function startTree(g) { // drivers come from -x and look towards +x
  const B = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; g.add(q); return q; }, black = steel('#16191a'), yellow = steel('#d9a413'), L = g.userData.bulbs = { l: {}, r: {} }; B(.7, .16, 1.1, 0, .08, 0, yellow); B(.14, 2.9, .2, .04, 1.5, 0, black); B(.1, .2, .9, .0, 2.9, 0, yellow);
  for (const [k, s] of [['l', -1], ['r', 1]]) { const z = s * .27; B(.16, 2.3, .4, -.02, 1.72, z, black); const q = L[k]; q.pre = [-.07, .07].map(d => bulb(g, 'white', .045, -.12, 2.72, z + d)); q.stage = [-.07, .07].map(d => bulb(g, 'white', .045, -.12, 2.56, z + d)); q.amber = [2.3, 2.02, 1.74].map(y => bulb(g, 'amber', .11, -.12, y, z)); q.green = bulb(g, 'green', .11, -.12, 1.44, z); q.red = bulb(g, 'red', .11, -.12, 1.14, z); } }
function trafficLight(g) { // seen by traffic heading +x; the arm reaches to the left, over the road
  const m = steel('#3c4240'), d = steel('#171a19'), yel = steel('#c79a1b'); const pole = new THREE.Mesh(new THREE.CylinderGeometry(.09, .13, 5.6, 14), m); pole.position.y = 2.8; const arm = new THREE.Mesh(new THREE.CylinderGeometry(.06, .08, 4.4, 10).rotateX(Math.PI / 2), m); arm.position.set(0, 5.45, -2.2); g.add(pole, arm); g.userData.bulbs = { red: [], amber: [], green: [] };
  for (const [y, z] of [[4.95, -3.9], [3.4, 0]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(.24, 1.05, .36), z ? yel : d); b.position.set(-.12, y, z); g.add(b); g.userData.bulbs.red.push(bulb(g, 'red', .12, -.25, y + .33, z)); g.userData.bulbs.amber.push(bulb(g, 'amber', .12, -.25, y, z)); g.userData.bulbs.green.push(bulb(g, 'green', .12, -.25, y - .33, z)); } g.traverse(q => { if (q.isMesh) q.castShadow = true; }); lightUp(g.userData.bulbs.red[0], true); lightUp(g.userData.bulbs.red[1], true); }

export function build(o, { editor = false } = {}) {
  const g = new THREE.Group(); g.userData.id = o.id; g.userData.ready = Promise.resolve();
  const fail = e => { console.warn(e); const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#d6336c', wireframe: true })); m.position.y = .5; g.add(m); g.userData.missing = true; };
  const ghost = (geo, color, op = .22) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })); m.userData.ghost = true; const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color })); e.userData.ghost = true; m.add(e); return m; };
  switch (o.kind) {
    case 'model': g.userData.ready = loadModel(o.model).then(s => { let rig = false; s.traverse(m => rig ||= m.isSkinnedMesh); const m = rig ? cloneRig(s) : s.clone(true), b = s.userData.box, k = new THREE.Group(); m.position.y = -b.min.y; k.add(m); k.scale.setScalar(o.scale || 1); k.rotation.y = (o.turn || 0) * rad; if (o.tint) m.traverse(q => { if (q.isMesh) { q.material = q.material.clone(); q.material.color.multiply(new THREE.Color(o.tint)); } }); g.add(k); g.userData.clips = s.userData.clips; g.userData.rig = m; }).catch(fail); break;
    case 'car': g.userData.ready = carModel(o).then(c => { g.add(c.body, ...c.wheels); g.userData.car = c; }).catch(fail); break;
    case 'player': case 'person': g.userData.ready = loadModel(o.model).then(s => { const m = cloneRig(s); m.position.y = -s.userData.box.min.y; const k = new THREE.Group(); k.rotation.y = (o.turn || 0) * rad; k.add(m); g.add(k); style(m, o.style); g.userData.rig = m; g.userData.clips = s.userData.clips; if (editor) relax(m); }).catch(fail); if (editor && o.kind === 'player') { const r = new THREE.Mesh(new THREE.RingGeometry(.45, .55, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#19c2b0' })); r.position.y = .03; r.userData.ghost = true; g.add(r); } break;
    case 'startree': startTree(g); break; case 'trafficlight': trafficLight(g); break;
    case 'road': { const m = buildRoad(o); g.add(m); g.userData.path = m.userData.path; break; }
    case 'terrain': g.add(buildTerrain(o)); break;
    case 'mud': { const m = new THREE.Mesh(new THREE.BoxGeometry(o.size[0], .3, o.size[2]), UNSEEN); g.add(m); break; } // src/mud.js draws it
    case 'water': { const m = new THREE.Mesh(new THREE.PlaneGeometry(o.size[0], o.size[2]).rotateX(-Math.PI / 2), waterMat(o)); m.receiveShadow = true; g.add(m); break; }
    case 'sign': { const m = new THREE.Mesh(new THREE.BoxGeometry(...o.size), [0, 1, 2, 3].map(() => material({ color: o.back, finish: 'satin' })).concat([0, 1].map(() => new THREE.MeshStandardMaterial({ map: signTexture(o), roughness: .5 })))); m.castShadow = true; g.add(m); break; }
    case 'light': { const l = o.spot ? new THREE.SpotLight(o.color, o.power * 2.6, o.reach, .6, .5, 1.6) : new THREE.PointLight(o.color, o.power * 3, o.reach, 1.7); if (o.spot) { l.target.position.set(0, -1, 0); g.add(l.target); } if (o.shadows) { l.castShadow = true; l.shadow.mapSize.setScalar(o.spot ? 1024 : 512); l.shadow.bias = o.spot ? -.0006 : -.002; l.shadow.normalBias = .04; l.shadow.camera.near = .15; l.shadow.radius = 2; } g.add(l); const b = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(o.color).multiplyScalar(3) })); if (editor) { const h = ghost(new THREE.OctahedronGeometry(.4), '#f1c04a', .1); g.add(h); g.add(b); } break; }
    case 'zone': if (editor) g.add(ghost(new THREE.BoxGeometry(...o.size), '#19c2b0', .13)); break;
    case 'effect': if (editor) g.add(ghost(new THREE.ConeGeometry(.4, 1, 12), { fire: '#ff7a1f', smoke: '#a7aaa8', sparks: '#ffd34d', confetti: '#e2387a' }[o.effect] || '#ffffff', .3)); break;
    default: { const m = new THREE.Mesh(shapeGeo(o), material(o)); m.castShadow = o.finish !== 'glass'; m.receiveShadow = true; g.add(m); }
  }
  g.position.set(...o.pos); g.rotation.set(o.rot[0] * rad, o.rot[1] * rad, o.rot[2] * rad, 'YXZ');
  return g;
}
function waterMat(o) { // two sets of waves drifting across each other, darker when you look straight down
  const t = textures('ripple'), m = new THREE.MeshPhysicalMaterial({ color: o.color, roughness: .06, metalness: .0, normalMap: t.normalMap, transparent: true, opacity: .8 }), u = { wS: { value: new THREE.Vector2(o.size[0], o.size[2]) }, sfAir: AIR };
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 wS;uniform vec4 sfAir;').replace('#include <normal_fragment_maps>', `{vec2 w=vNormalMapUv*wS;float t=sfAir.x;vec3 a=(texture2D(normalMap,w/19.+vec2(.011,.017)*t).xyz-.5)*1.7+(texture2D(normalMap,w.yx/11.3+vec2(-.019,.008)*t).xyz-.5)*1.3+(texture2D(normalMap,w/4.1+vec2(.05,-.031)*t).xyz-.5)*.45;a.z=1.35;normal=normalize(tbn*normalize(a));}`).replace('#include <opaque_fragment>', `{float f=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);diffuseColor.a=mix(diffuseColor.a,1.,f*.8);}\n#include <opaque_fragment>`); }; m.customProgramCacheKey = () => 'water'; return m;
}
export const moveWater = dt => { AIR.value.x = (AIR.value.x + dt) % 3600; };
export function relax(rig) { const b = n => rig.getObjectByName(n); for (const [s, k] of [['l', -1], ['r', 1]]) { const u = b('upperarm_' + s), l = b('lowerarm_' + s); if (u) u.rotation.set(k * .55, 0, 0); if (l) l.rotation.set(0, 0, .1); } }
export function dispose(g) { // lets go of everything that only this object used
  const shared = !!(g.userData.rig || g.userData.car);
  g.traverse(m => { if (m.isSkinnedMesh) m.skeleton.dispose(); if ((m.isMesh || m.isLineSegments) && !shared) { m.geometry.dispose(); for (const k of [].concat(m.material)) { if (k.map?.isCanvasTexture) k.map.dispose(); k.dispose(); } } if (m.isLight) m.dispose?.(); });
}

// ---------- sky, sun and ground ----------
const SKY = {
  morning: { top: '#5f93c9', mid: '#f0cfa8', low: '#7d7466', sun: '#ffd3a1', el: 16, az: 60, power: 3, amb: .8, cloud: .45, exp: 1 },
  day: { top: '#3676bd', mid: '#b9d5e6', low: '#6e7468', sun: '#fff3dc', el: 52, az: 35, power: 3.6, amb: .85, cloud: .5, exp: 1 },
  sunset: { top: '#5a76b3', mid: '#f0ab7c', low: '#6d625e', sun: '#ffb277', el: 13, az: -65, power: 4.2, amb: 1.25, cloud: .5, exp: 1.12 },
  night: { top: '#050a1a', mid: '#16243d', low: '#0a0d14', sun: '#9db7e8', el: 48, az: -40, power: 1.1, amb: 1.5, cloud: .25, exp: 1.15, stars: 1 },
  overcast: { top: '#8d9aa3', mid: '#c4cbcd', low: '#6b6e69', sun: '#e9edf0', el: 60, az: 20, power: 1.4, amb: 1.15, cloud: .95, exp: 1 },
};
const DUSK = { top: '#2b3a69', mid: '#c0705a', low: '#37323a', sun: '#ff8f62', power: 0, amb: 1.25, cloud: .45, exp: 1.14, stars: .12 }, GLOOM = { top: '#17244d', mid: '#5a5070', low: '#1d1e29', sun: '#7f6f93', power: 0, amb: 2.1, cloud: .35, exp: 1.15, stars: .7 };
// how the sky looks for how high the sun stands, in degrees
const LADDER = [[-14, () => SKY.night], [-8, () => GLOOM], [-1.5, () => DUSK], [8, am => am ? SKY.morning : SKY.sunset], [17, am => am ? SKY.morning : SKY.sunset], [34, () => SKY.day], [91, () => SKY.day]];
export const HOUR_OF = { morning: 7, day: 12, sunset: 18.8, night: 22, overcast: 12 };
function skyAt(time, grey, clim, t0 = 0) { // mixes two times of day, then the clouds on top. clim knows where the sun is
  let a, b, t = 0, sun = null, h = 0; if (typeof time === 'number') { h = ((time % 24) + 24) % 24; sun = clim.sun(t0, h); const am = h < 12; let i = 0; while (i < LADDER.length - 2 && LADDER[i + 1][0] <= sun.el) i++; a = LADDER[i][1](am); b = LADDER[i + 1][1](am); t = Math.min(1, Math.max(0, (sun.el - LADDER[i][0]) / (LADDER[i + 1][0] - LADDER[i][0]))); } else a = b = SKY[time] || SKY.day;
  const k = {}, C = (p, q, x) => new THREE.Color(p).lerp(new THREE.Color(q), x); for (const q of ['top', 'mid', 'low', 'sun']) k[q] = C(a[q], b[q], t); for (const q of ['power', 'amb', 'cloud', 'exp']) k[q] = a[q] + (b[q] - a[q]) * t; k.el = a.el; k.az = a.az; k.phase = .5; k.stars = (a.stars || 0) + ((b.stars || 0) - (a.stars || 0)) * t; k.dark = k.stars;
  if (sun) { // the sun goes down, and the moon takes over once it's really dark
    const E = sun.el, S = (p, q, x) => { const u = Math.min(1, Math.max(0, (x - p) / (q - p))); return u * u * (3 - 2 * u); }; k.disc = sun;
    if (E > -8) { k.el = Math.max(4, E); k.az = sun.az; k.power = (b.power || a.power) * S(-1.5, 5, E); k.sun.multiplyScalar(S(-8.5, -2, E)); k.glow = true; }
    else { const r = clim.rise(t0), night = 2 * r, p = ((h - clim.set(t0) + 24) % 24) / night, ph = clim.moon(t0), lit = .5 - .5 * Math.cos(ph * 2 * Math.PI); k.el = 16 + 38 * Math.sin(Math.PI * Math.min(1, Math.max(0, p))); k.az = 75 - 150 * p; k.disc = { el: k.el, az: k.az }; k.phase = ph; const up = S(-8, -13, E); k.power = 1.1 * up * (.4 + .6 * lit); k.amb *= .82 + .18 * lit; k.sun.copy(new THREE.Color(SKY.night.sun)).multiplyScalar(up); }
  } else k.disc = { el: k.el, az: k.az };
  if (grey > 0) { const o = SKY.overcast, d = 1 - k.stars * .88; for (const q of ['top', 'mid', 'low']) k[q].lerp(new THREE.Color(o[q]).multiplyScalar(d * (q === 'top' ? .8 : .92)), grey * .92); k.sun.lerp(new THREE.Color(o.sun), grey * .7); k.power *= 1 - grey * .68; k.cloud = k.cloud + (1.05 - k.cloud) * grey; k.stars *= 1 - grey; } return k;
}
export const groundColor = g => ({ grass: '#5f7f3d', asphalt: '#53565a', concrete: '#a5a39a', dirt: '#86684a', sand: '#d3ba86', snow: '#eef3f7', gravel: '#8f8a80', cobble: '#8d8a84', tiles: '#a9a69d', ice: '#cfe6ee', grid: '#77857f' }[g] || '#77857f');
export class World3D {
  constructor(renderer, scene) {
    drawOn(renderer); this.r = renderer; this.scene = scene; this.pm = new THREE.PMREMGenerator(renderer);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: { off: { value: new THREE.Vector2() }, bolt: { value: new THREE.Vector3() }, phase: { value: .5 }, bow: { value: 0 }, sand: { value: 0 }, top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sun: { value: new THREE.Color() }, dir: { value: new V() }, cloud: { value: 0 }, stars: { value: 0 }, t: { value: 0 }, sunOn: { value: 1 } },
      vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position*100.,1.);gl_Position=p.xyww;}',
      fragmentShader: `varying vec3 d;uniform vec3 top,mid,low,sun,dir;uniform float cloud,stars,t,sunOn,phase,bow,sand;uniform vec2 off;uniform vec3 bolt;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.;a*=.5;}return s;}
        void main(){vec3 v=normalize(d);float y=v.y;vec3 c=y>0.?mix(mid,top,pow(clamp(y*1.25,0.,1.),.55)):mix(mid,low,clamp(-y*9.,0.,1.));
        float s=max(dot(v,dir),0.);c+=sun*(pow(s,8.)*.16+pow(s,80.)*.25);
        if(y>.01){vec2 q=v.xz/(y+.13)*1.1+off;float k=fb(q),m=smoothstep(1.02-cloud*.75,1.34-cloud*.6,k+.28);float e=fb(q+dir.xz*.18);vec3 w=mix(mix(top,mid,.65)*.72,mix(mid,sun,.45)*1.12+pow(s,6.)*.3*sun,clamp(.55+(k-e)*2.4,0.,1.));w+=bolt.z*vec3(.75,.8,1.)*(.25+1.6*exp(-dot(v.xz/(y+.35)-bolt.xy,v.xz/(y+.35)-bolt.xy)*1.6));c=mix(c,w,m*smoothstep(.01,.16,y)*.9);
          if(stars>0.){vec2 g=floor(v.xz/(y+.35)*150.);float r=h(g);c+=stars*(1.-m)*step(.9965,r)*(.4+.6*h(g+3.))*smoothstep(.05,.3,y);}}
        if(bow>0.){float b=degrees(acos(clamp(-dot(v,dir),-1.,1.)));vec3 r=vec3(smoothstep(1.2,0.,abs(b-42.4)),smoothstep(1.1,0.,abs(b-41.4)),smoothstep(1.1,0.,abs(b-40.4)));vec3 r2=vec3(smoothstep(1.6,0.,abs(b-50.4)),smoothstep(1.5,0.,abs(b-51.8)),smoothstep(1.5,0.,abs(b-53.)))*.35;c+=(r+r2)*bow*.3*smoothstep(-.02,.05,y)*(1.-smoothstep(.45,.8,y));}
        {vec3 tx=normalize(vec3(-dir.z,0.,dir.x)+1e-5),ty=cross(dir,tx);vec2 m=vec2(dot(v,tx),dot(v,ty))/.0285;float r=dot(m,m),on=smoothstep(.99945,.99975,s);if(stars>.5){float x=sqrt(max(0.,1.-m.y*m.y)),e=cos(phase*6.28318)*x,lit=phase<.5?smoothstep(e-.12,e+.12,m.x):smoothstep(-e+.12,-e-.12,m.x);on=smoothstep(1.02,.9,r)*(.04+.96*lit)*(.8+.3*n(m*3.1+5.)-.25*n(m*1.6+2.))*step(0.,dot(v,dir));}c+=sun*on*mix(9.,2.5,stars)*sunOn;}
        c=mix(c,vec3(.62,.42,.22)*(.35+.9*dot(top,vec3(.33))+.35*dot(mid,vec3(.33))),sand*(1.-.45*clamp(y*1.6,0.,1.)));gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }));
    this.clim = new Climate(); this.now = 0; this.dome.frustumCulled = false; this.dome.renderOrder = -1000; scene.add(this.dome);
    this.sun = new SunShadow(); this.sun.gl = renderer; scene.add(this.sun, this.sun.target);
    this.dir = new V(0, 1, 0); this.shadow(1024, 4, 8);
  }
  shadow(px, n = 4, taps = 14) { this.px = px; this.sun.setup(px, n, taps); } // size of each map, how many, and how smooth the edges are
  // light sets the sky from a time of day (a name, or an hour) and how grey the weather is, 0 to 1
  light(time, haze = .25, grey = 0, quick = false, air = null) {
    season(this.clim, this.now);
    const k = this.k = skyAt(time, grey, this.clim, this.now), u = this.dome.material.uniforms; for (const q of ['top', 'mid', 'low', 'sun']) u[q].value.copy(k[q]); if (air?.cloud !== undefined) k.cloud = .12 + air.cloud * .9 + grey * .1; u.cloud.value = k.cloud; u.phase.value = k.phase; u.sand.value = air?.sand || 0; u.stars.value = k.stars; this.dir.setFromSphericalCoords(1, (90 - k.el) * rad, k.az * rad); u.dir.value.setFromSphericalCoords(1, (90 - k.disc.el) * rad, k.disc.az * rad); this.sun.color.copy(k.sun); this.sun.intensity = k.power; this.sunK = k.power; this.dark = k.dark; this.sun.soft = .02 + grey * .1;
    if (!quick || !this.env) { const s = new THREE.Scene(), d = this.dome, on = u.sunOn.value; u.sunOn.value = 0; s.add(d); const rt = this.pm.fromScene(s, 0, .1, 200), old = this.env; this.env = rt; u.sunOn.value = on; this.scene.add(d); this.scene.environment = rt.texture; old?.dispose(); } u.sunOn.value = (1 - grey) * Math.max(0, 1 - Math.max(0, haze - .3) * 1.7);
    this.scene.environmentIntensity = k.amb; this.r.toneMappingExposure = k.exp; const f = haze, c = k.mid.clone().lerp(k.top, .22).lerp(new THREE.Color('#a87a48').multiplyScalar(.25 + .75 * (1 - k.dark)), (air?.sand || 0) * .85), D = .00045 + f * f * .02; if (f <= 0) this.scene.fog = null; else if (this.scene.fog) { this.scene.fog.color.copy(c); this.scene.fog.density = D; } else this.scene.fog = new THREE.FogExp2(c, D); this.haze = haze;
  }
  // a scene's own climate, and what the air is like at its starting time
  start(w) { const real = w.time === 'real', d = new Date(); this.clim = new Climate({ climate: w.climate, season: w.season, seasonDays: w.seasonDays, seed: w.pattern || this.seed || 1, doy: real ? Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5) : undefined }); return real ? d.getHours() + d.getMinutes() / 60 : w.time === 'clock' ? +w.hour || 0 : HOUR_OF[w.time] ?? 12; }
  set(w) {
    const h = this.start(w), live = w.weather === 'live' ? this.clim.at(h, h) : null, K = live || (w.weather === 'changes' ? { grey: .2 } : KINDS[w.weather] || KINDS.clear), g = K.grey || 0, f = Math.min(1, (w.haze ?? .25) + (K.haze || 0)); this.now = h; this.air = { h, ...K }; this.light(HOUR_OF[w.time] !== undefined && !w.cycle ? w.time : h, f, g, false, live || (K.sand ? { sand: K.sand } : null));
    if (this.ground) { this.scene.remove(this.ground); this.ground.geometry.dispose(); this.ground = null; }
    if (w.ground !== 'none') {
      const c = groundColor(w.ground), g = new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), T = TILE[w.ground] || 4; g.attributes.uv.array.forEach((x, i, a) => { a[i] = x * 6000 / T; });
      const m = material({ color: c, texture: w.ground, finish: 'matte' }, w.ground === 'grid' ? {} : { macro: w.ground === 'snow' ? .1 : .3 });
      this.ground = new THREE.Mesh(g, m); this.ground.receiveShadow = true; this.ground.position.y = -.01; this.ground.userData.ground = true; this.scene.add(this.ground);
    }
  }
  follow(p, t, cam, zoom) { // the sharpest shadows go around the subject, the rest ahead of whoever is looking
    const D = this.dome.material.uniforms; D.t.value = t; if (!this.drift) D.off.value.set(t * .004, t * .002); if (this.px) this.sun.aim(this.dir, p, cam, zoom);
  }
}
export function layRoads(o, scene) { // presses every road into the hills under it
  const h = terrainHeights(o), N = o.res, S = o.size[0] / (N - 1), T = o.size[2] / (N - 1), best = new Float32Array(N * N).fill(1e9), to = new Float32Array(N * N); let any = false;
  for (const r of scene.objects) if (r.kind === 'road') { const W = r.width / 2 + 2, soft = 9; for (const f of roadPath(r, 1.5)) { const x = f.p.x + r.pos[0] - o.pos[0], z = f.p.z + r.pos[2] - o.pos[2], y = f.p.y + r.pos[1] - o.pos[1] - .25, R = W + soft, ci = x / S + (N - 1) / 2, cj = z / T + (N - 1) / 2; for (let j = Math.max(0, Math.floor(cj - R / T)); j <= Math.min(N - 1, cj + R / T); j++) for (let i = Math.max(0, Math.floor(ci - R / S)); i <= Math.min(N - 1, ci + R / S); i++) { const d = Math.hypot((i - ci) * S, (j - cj) * T), k = j * N + i; if (d < best[k] && d < R) { best[k] = d; to[k] = y; any = true; } } } for (let k = 0; k < N * N; k++) if (best[k] < 1e9) { const w = best[k] < W ? 1 : 1 - (best[k] - W) / soft; h[k] += (to[k] - h[k]) * w * w * (3 - 2 * w); best[k] = 1e9; } }
  if (any) o.heights = packHeights(h); return any;
}
