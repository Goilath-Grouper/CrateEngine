// Skin, eyes, hair and clothes: how people look up close, and what can be changed about them.
import * as THREE from 'three';
export const SKINS = { porcelain: '#f2d2c0', fair: '#ebbfa2', light: '#dfa985', beige: '#d0966e', olive: '#bd885c', tan: '#b0764e', bronze: '#9c6844', brown: '#865639', deep: '#70492f', ebony: '#58392a' };
export const HAIRS = { black: '#15110f', brown: '#3a2417', chestnut: '#5f3520', auburn: '#7a2f18', ginger: '#b4561f', blond: '#d8ac72', platinum: '#ead9bd', grey: '#8f8d8a', white: '#e6e4e0' };
export const EYES = { brown: '#4f2e17', hazel: '#7a5a28', amber: '#9a6420', green: '#4f7a4a', blue: '#4a80ad', grey: '#7f8d95' };
export const PARTS = { hair: 'Hair', lips: 'Lips', eyes: 'Eyes', top: 'Top', pants: 'Pants', shoes: 'Shoes', hat: 'Hat' }; // what has a color of its own
export const TOUCHES = { warmth: ['Undertone', -1, 1, 0], blush: ['Rosy cheeks and nose', 0, 1, .35], freckles: ['Freckles', 0, 1, 0], stubble: ['Stubble', 0, 1, 0], sweat: ['Sweat', 0, 1, 0], pores: ['Skin texture', 0, 1, .5] };
const named = (v, L) => typeof v === 'string' ? L?.[v.toLowerCase()] || (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '') : '';
export function tidyStyle(s) { const o = {}; if (!s || typeof s !== 'object') return o; const k = named(s.skin, SKINS); if (k) o.skin = k; for (const p in PARTS) { const c = named(s[p], { hair: HAIRS, eyes: EYES }[p]); if (c) o[p] = c; } for (const t in TOUCHES) { const [, a, b, d] = TOUCHES[t], v = +s[t]; if (s[t] !== undefined && s[t] !== '' && Number.isFinite(v) && v !== d) o[t] = Math.min(b, Math.max(a, v)); } return o; }
const NOISE = `float kh(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float kn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
// light goes a little way into skin and comes out redder, so the edge of a shadow is soft and warm
const SKIN = { pars: NOISE + `varying vec3 kP;uniform vec4 kA,kB;vec3 kNo;float kRed,kOil,kFine;
float kz(vec3 c,float r){vec3 d=vec3(kP.x,kP.y,abs(kP.z))-c;return exp(-dot(d,d)/(r*r));}`,
  map: `#include <map_fragment>
  { kFine=1.-smoothstep(.05,.22,fwidth(kP.y)*6.);float face=smoothstep(-2.1,-1.6,kP.y)*smoothstep(-1.6,-.6,kP.x);
    float cheek=kz(vec3(-.25,-.62,.74),.42)*face,nose=(kz(vec3(.62,-.5,0.),.26)+kz(vec3(.35,-.55,.16),.17))*face,lid=(kz(vec3(-.02,.04,.42),.27))*face,bag=kz(vec3(-.02,-.3,.42),.2)*face,ear=smoothstep(.98,1.12,abs(kP.z))*face*smoothstep(-1.,-.7,kP.y)*(1.-smoothstep(.1,.35,kP.y));
    float n1=kn(kP*2.3+7.),n2=kn(kP*9.)*.6+kn(kP*23.)*.4;kRed=clamp((cheek*.8+nose*.8+ear*.9)*kA.x*1.55+.1*kA.x+(n1-.5)*.24,0.,1.4);
    vec3 c=diffuseColor.rgb;float L=dot(c,vec3(.3,.6,.1));c*=mix(vec3(1.),vec3(1.12,.74,.68),kRed*mix(.4,.8,smoothstep(.02,.3,L)));c*=1.+(n2-.5)*vec3(.1,.17,.18)*mix(.5,1.,kFine);
    c*=mix(vec3(1.),vec3(.8,.68,.68),clamp(lid*.7+bag*.55,0.,1.)*.7);c*=mix(vec3(1.),vec3(1.03,1.,.93),smoothstep(.3,1.1,kP.y)*face);
    if(kA.y>0.){float w=exp(-pow((kP.y+.42)/.55,2.))*smoothstep(1.35,.7,abs(kP.z))*smoothstep(-1.3,-.2,kP.x)*face+.12*face,f=0.;for(int i=0;i<2;i++){float s=i==0?15.:26.;vec3 q=kP*s+float(i)*9.,id=floor(q);float r=kh(id);vec3 o=vec3(kh(id+3.1),kh(id+5.7),kh(id+8.3))*.5+.25;float d=length((fract(q)-o)*vec3(.7,1.,1.));f=max(f,step(1.-kA.y*.5*w,r)*(1.-smoothstep(.1,.34,d))*(.25+.6*kh(id+1.7)));}c*=mix(vec3(1.),vec3(.7,.5,.4),f*mix(.4,1.,kFine));}
    if(kA.z>0.){float jaw=smoothstep(-.58,-.86,kP.y+.25*smoothstep(.5,1.,abs(kP.z)))*smoothstep(-2.15,-1.75,kP.y)*smoothstep(-1.25,-.7,kP.x)*(1.-smoothstep(.95,1.12,abs(kP.z))*smoothstep(-.5,-.2,kP.y)),lp=1.-smoothstep(.75,1.,length(vec2((kP.y+1.)/.24,kP.z/.44)));float g=kh(floor(kP*vec3(70.,70.,70.)));c=mix(c,c*vec3(.42,.43,.47),clamp(jaw*(1.-lp)*kA.z*mix(.62,.35+.75*step(.45,g),kFine),0.,1.));}
    kOil=clamp(nose*.7+kz(vec3(-.1,.75,0.),.6)*face*.6+cheek*.25,0.,1.);diffuseColor.rgb=c; }`,
  rough: `#include <roughnessmap_fragment>
  roughnessFactor=mix(.56,.4,kOil)+(kn(kP*31.)-.5)*.14*kFine;if(kA.w>0.){float b=smoothstep(.35,.7,kn(kP*6.)*.6+kn(kP*17.)*.4);roughnessFactor=mix(roughnessFactor,mix(.34,.2,b),kA.w*(.4+.6*max(kOil,step(-2.,kP.y)*.5)));}`,
  norm: `kNo=normal;
  { vec3 a=texture2D(normalMap,vNormalMapUv*4.3).xyz*2.-1.,b=texture2D(normalMap,vNormalMapUv*1.7+.3).xyz*2.-1.;vec2 e=(a.xy*.3+b.xy*.16)*kB.x*mix(1.,.55,kOil);normal=normalize(tbn*vec3(e,1.)); }`,
  light: `#include <lights_physical_pars_fragment>
  void kDirect(const in IncidentLight l,const in vec3 gp,const in vec3 gn,const in vec3 gv,const in vec3 gc,const in PhysicalMaterial m,inout ReflectedLight r){vec3 was=r.directDiffuse;RE_Direct_Physical(l,gp,gn,gv,gc,m,r);float d=dot(mix(kNo,gn,.35),l.direction);vec3 w=vec3(.34,.13,.07),s=saturate((d+w)/(1.+w));s=s*mix(s,vec3(1.),.35)/(1.+w*.4);float e=1.-saturate(dot(gn,gv));r.directDiffuse=was+l.color*s*BRDF_Lambert(m.diffuseContribution)*(1.+e*e*e*.35);}
  #undef RE_Direct
  #define RE_Direct kDirect`,
  end: `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(1.07,.975,.92),.8);` };
const EYE = { pars: NOISE + 'varying vec3 kP;uniform vec4 kA;', white: `#include <map_fragment>
  { float u=kP.y,s=abs(abs(kP.z)-kA.x);diffuseColor.rgb=mix(vec3(.74,.68,.64),vec3(.66,.46,.42),smoothstep(.06,.22,s)*.7);diffuseColor.rgb*=1.-.62*smoothstep(.0,.13,u);diffuseColor.rgb*=1.-.25*smoothstep(-.06,-.16,u); }`,
  iris: `#include <map_fragment>
  { vec2 q=vec2(abs(kP.z)-kA.x,kP.y-kA.y);float r=length(q)/kA.z,a=atan(q.y,q.x);float k=kn(vec3(cos(a)*7.,sin(a)*7.,r*1.5))*.65+kn(vec3(cos(a)*17.,sin(a)*17.,r*2.))*.35;diffuseColor.rgb*=(.55+k*1.1)*mix(1.25,.8,smoothstep(.45,.9,r));diffuseColor.rgb*=1.-.8*smoothstep(.78,1.,r);diffuseColor.rgb*=1.-.45*smoothstep(.0,.12,kP.y); }`,
  lips: `#include <map_fragment>
  { float n=kn(vec3(kP.x*6.,kP.y*9.,kP.z*48.)),e=abs(kP.y+1.);diffuseColor.rgb*=vec3(1.,.9,.9)*(.9+n*.3);diffuseColor.rgb*=mix(.55,1.,smoothstep(.0,.035,e)); }` };
function wear(m, kind, u) { // puts the right shader on, and keeps it when the material is copied
  m.userData.body = { kind, u }; const skin = kind === 'skin'; m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 kP;uniform vec4 kO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nkP=(position-kO.xyz)/kO.w;');
    let f = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (skin ? SKIN.pars : EYE.pars)).replace('#include <map_fragment>', skin ? SKIN.map : EYE[kind]); if (skin) f = f.replace('#include <roughnessmap_fragment>', SKIN.rough).replace('#include <normal_fragment_maps>', SKIN.norm).replace('#include <lights_physical_pars_fragment>', SKIN.light).replace('#include <lights_fragment_end>', SKIN.end); s.fragmentShader = f;
  }; m.customProgramCacheKey = () => 'body ' + kind; m.clone = function () { const k = new this.constructor().copy(this), c = { ...u }; if (u.kA) c.kA = { value: u.kA.value.clone() }; if (u.kB) c.kB = { value: u.kB.value.clone() }; return wear(k, kind, c); }; return m;
}
const KIND = { Skin: 'skin', EyeWhite: 'white', Iris: 'iris', Lips: 'lips' };
export function body(s) { // measures the face of a freshly loaded person, then gives skin and eyes their shaders
  const M = {}; s.traverse(m => { if (m.isSkinnedMesh && m.material.name) M[m.material.name] = m; }); if (!M.Skin || !M.Lips || !M.Iris || !M.Skin.material.normalMap) return false; const box = n => { const g = M[n].geometry; g.computeBoundingBox(); return g.boundingBox; }, I = box('Iris'), L = box('Lips'), ey = (I.min.y + I.max.y) / 2, ly = (L.min.y + L.max.y) / 2, D = ey - ly; if (!(D > 0)) return false;
  const r = (I.max.y - I.min.y) / 2, kO = { value: new THREE.Vector4(I.max.x, ey, 0, D) }; for (const n in KIND) if (M[n] && !M[n].material.userData.body) wear(M[n].material, KIND[n], n === 'Skin' ? { kO, kA: { value: new THREE.Vector4(.35, 0, 0, 0) }, kB: { value: new THREE.Vector4(.5, 0, 0, 0) } } : { kO, kA: { value: new THREE.Vector4((I.max.z - r) / D, 0, r / D, 0) } }); M.Iris.material.roughness = .05; M.EyeWhite.material.roughness = .12; M.Lips.material.roughness = .52; if (M.Brows) M.Brows.material.roughness = 1; if (M.Hair_HairCap) { M.Hair_HairCap.material.roughness = 1; M.Hair_HairCap.material.color.multiplyScalar(.85); } s.userData.body = true; return true;
}
const C = c => new THREE.Color(c), LIN = (c, k) => C(c).multiplyScalar(k), SHADES = { Hair_Hair: 1, Hair_HairCap: .55, Hair_HairDark: .7, Hair_HairLight: 1.7, Beard_Beard: .9, Brows: .62, Cloth: 1, ClothDark: .55, Upper: 1, UpperDark: .5 };
export function style(rig, o) { // colors and touches for one person
  const k = tidyStyle(o); if (!Object.keys(k).length) return; const done = new Map(), skin = k.skin && C(k.skin);
  rig.traverse(m => {
    if (!m.isMesh || !m.material.name) return; const n = m.material.name, [part, sub] = n.split('_'); let c = null; if (n === 'Skin') c = skin; else if (n === 'Lips') c = k.lips ? C(k.lips) : skin && skin.clone().multiply(new THREE.Color(.82, .46, .46)).lerp(new THREE.Color(.36, .09, .07), .22); else if (n === 'Iris') c = k.eyes && C(k.eyes); else if (k.hair && (part === 'Hair' || part === 'Beard' || n === 'Brows')) c = LIN(k.hair, SHADES[n] ?? 1); else if (/^(Top|Outfit)$/.test(part) && SHADES[sub] && k.top) c = LIN(k.top, SHADES[sub]); else if (part === 'Pants' && SHADES[sub] && k.pants) c = LIN(k.pants, SHADES[sub]); else if (part === 'Shoes' && SHADES[sub] && k.shoes) c = LIN(k.shoes, SHADES[sub]); else if (part === 'Hat' && SHADES[sub] && k.hat) c = LIN(k.hat, SHADES[sub]);
    const touch = n === 'Skin' && Object.keys(TOUCHES).some(t => k[t] !== undefined); if (!c && !touch) return; let q = done.get(m.material); if (!q) { q = m.material.clone(); if (c) q.color.copy(c); if (n === 'Skin') { const w = k.warmth || 0, u = q.userData.body?.u; q.color.multiply(new THREE.Color(1 + w * .06, 1 - Math.abs(w) * .02, 1 - w * .2)); if (u) { const g = t => k[t] ?? TOUCHES[t][3]; u.kA.value.set(g('blush'), g('freckles'), g('stubble'), g('sweat')); u.kB.value.x = g('pores'); } } done.set(m.material, q); } m.material = q; m.userData.own = true;
  });
}
export const partsOf = s => { const P = new Map(); s.traverse(m => { const k = m.material, n = k?.name || '', add = (t, w) => { if (!P.has(t) || w) P.set(t, '#' + k.color.getHexString()); }; if (n === 'Skin') add('skin'); if (/^(Hair|Beard)_/.test(n)) add('hair', n === 'Hair_Hair'); if (n === 'Lips') add('lips'); if (n === 'Iris') add('eyes'); if (/^(Top|Outfit)_Cloth$/.test(n)) add('top'); if (/^Pants_Cloth$/.test(n)) add('pants'); if (/^Shoes_Upper$/.test(n)) add('shoes'); if (/^Hat_Cloth$/.test(n)) add('hat'); }); return P; }; // which parts a model has, and their own colors
const any = a => a[Math.random() * a.length | 0];
export const stranger = () => tidyStyle({ skin: any(Object.values(SKINS)), hair: any(['black', 'black', 'brown', 'brown', 'chestnut', 'auburn', 'blond', 'grey']), eyes: any(['brown', 'brown', 'brown', 'hazel', 'green', 'blue', 'grey']), blush: .2 + Math.random() * .4, freckles: Math.random() < .2 ? .5 : 0, stubble: 0, top: any(['#8c2f25', '#2f4f6b', '#3f5b3a', '#c9c2b2', '#2a2c30', '#b98a35', '#5b3a5e', '#7b8a92']), pants: any(['#232a38', '#3b3a36', '#57504a', '#1d1e20', '#6b6252']) });
