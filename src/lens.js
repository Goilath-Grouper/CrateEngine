// From the 3D scene to the finished picture: smoothing and upscaling over time, focus, motion blur, glow, looks and HDR.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CornerPass } from './light.js';
import { LOOK, glowOf } from './look.js';
const V = THREE.Vector3, M4 = THREE.Matrix4, V2 = THREE.Vector2, V4 = THREE.Vector4, MOST = 8;
const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const quad = (uniforms, fragmentShader, defines = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending }));
// where a point of the picture was one frame ago. Cars and people carry their own boxes, so they don't smear
const MOVED = `uniform highp sampler2D D;uniform mat4 ivp,pvp,mi[${MOST}],mp[${MOST}];uniform vec3 mc[${MOST}],mh[${MOST}];uniform int nm;
vec2 was(vec2 uv,float d){vec4 q=ivp*vec4(uv*2.-1.,d*2.-1.,1.);vec4 p=vec4(q.xyz/q.w,1.);for(int i=0;i<${MOST};i++){if(i>=nm)break;vec3 l=(mi[i]*p).xyz-mc[i];if(abs(l.x)<mh[i].x&&abs(l.z)<mh[i].z&&l.y<mh[i].y&&l.y>.05-mh[i].y){p=mp[i]*vec4(l+mc[i],1.);break;}}vec4 c=pvp*p;return c.xy/max(c.w,.0001)*.5+.5;}
`;
const LIN = 'uniform vec2 nf;float lin(float d){return nf.x*nf.y/(nf.y-d*(nf.y-nf.x));}\n';
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
export class Lens {
  constructor(gl, scene) {
    this.gl = gl; this.scene = scene; this.T = {}; this.k = {}; this.n = 0; this.past = [{}, {}]; const mats = () => Array.from({ length: MOST }, () => new M4()), vecs = () => Array.from({ length: MOST }, () => new V()); this.old = new WeakMap();
    const S = this.S = { D: { value: null }, ivp: { value: new M4() }, pvp: { value: new M4() }, mi: { value: mats() }, mp: { value: mats() }, mc: { value: vecs() }, mh: { value: vecs() }, nm: { value: 0 }, nf: { value: new V2() } };
    this.taa = { c: { value: null }, h: { value: null }, lo: { value: new V4() }, hi: { value: new V4() }, j: { value: new V2() }, up: { value: 1 }, fresh: { value: 1 }, ...S };
    this.qTaa = quad(this.taa, MOVED + `varying vec2 v;uniform sampler2D c,h;uniform vec4 lo,hi;uniform vec2 j;uniform float up,fresh;
      vec3 en(vec3 x){x=max(x,0.);x/=1.+max(x.r,max(x.g,x.b));return vec3(dot(x,vec3(.25,.5,.25)),dot(x,vec3(.5,0.,-.5)),dot(x,vec3(-.25,.5,-.25)));}vec3 de(vec3 y){float t=y.x-y.z;vec3 x=max(vec3(t+y.y,y.x+y.z,t-y.y),0.);return x/max(1.-max(x.r,max(x.g,x.b)),.002);}
      vec3 past(vec2 u){vec2 p=u*hi.zw,t=floor(p-.5)+.5,f=p-t,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w=w1+w2,a=(t-1.)*hi.xy,b=(t+w2/w)*hi.xy,d=(t+2.)*hi.xy;
        vec4 r=vec4(texture2D(h,vec2(b.x,a.y)).rgb,1.)*(w.x*w0.y)+vec4(texture2D(h,vec2(a.x,b.y)).rgb,1.)*(w0.x*w.y)+vec4(texture2D(h,b).rgb,1.)*(w.x*w.y)+vec4(texture2D(h,vec2(d.x,b.y)).rgb,1.)*(w3.x*w.y)+vec4(texture2D(h,vec2(b.x,d.y)).rgb,1.)*(w.x*w3.y);return max(r.rgb/r.a,0.);}
      void main(){vec2 u=v+j,p=u*lo.zw,o=floor(p)+.5;float best=2.;vec2 bu=u;vec3 sum=vec3(0),m1=vec3(0),m2=vec3(0),mn=vec3(9.),mx=vec3(-9.);float w=0.,top=0.;
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 q=(o+vec2(float(x),float(y)))*lo.xy;float d=texture2D(D,q).x;if(d<best){best=d;bu=q;}vec3 k=en(texture2D(c,q).rgb);vec2 e=(q*lo.zw-p);float g=exp(-dot(e,e)*2.3*up);sum+=k*g;w+=g;top=max(top,g);m1+=k;m2+=k*k;mn=min(mn,k);mx=max(mx,k);}
        vec3 cur=sum/max(w,1e-4);m1/=9.;vec3 sd=sqrt(max(m2/9.-m1*m1,0.));vec2 mv=was(bu,best)-(bu-j),pu=v+mv;
        if(fresh>.5||pu.x<0.||pu.y<0.||pu.x>1.||pu.y>1.){gl_FragColor=vec4(de(cur),1.);return;}
        vec3 old=en(past(pu));float speed=length(mv*hi.zw);vec3 lo3=max(mn,m1-sd*1.3),hi3=min(mx,m1+sd*1.3),mid=(lo3+hi3)*.5,ex=(hi3-lo3)*.5+.0008,off=old-mid,un=abs(off/ex);float far=max(un.x,max(un.y,un.z));if(far>1.)old=mid+off/far;
        float a=mix(.018,.11,top*top);a=mix(a,max(a,.2),clamp(speed*.02,0.,1.));a=max(a,clamp((far-1.)*.06,0.,.18));gl_FragColor=vec4(de(mix(old,cur,a)),1.);}`);
    this.dof = { c: { value: null }, px: { value: new V2() }, f: { value: 10 }, a: { value: 0 }, big: { value: 12 }, keep: { value: .3 }, near: { value: 1 }, ...S };
    const COC = LIN + 'uniform float f,a,big,near,keep;float coc(float z){float e=abs(z-f)-f*.05-keep,s=max(0.,e)/(z+f*1.5)*1.9;if(z<f)s*=near;return min(s,1.)*big;}\n';
    this.qDof = quad(this.dof, COC + `varying vec2 v;uniform sampler2D c;uniform highp sampler2D D;uniform vec2 px;float ig(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){float z=lin(texture2D(D,v).x),s=coc(z);vec3 o=min(texture2D(c,v).rgb,12.);float t=1.,an=ig(gl_FragCoord.xy)*6.2832,r=.6,far=0.;for(int i=0;i<44;i++){if(r>big)break;an+=2.39996;vec2 q=v+vec2(cos(an),sin(an))*px*r;vec3 k=min(texture2D(c,q).rgb,12.);float z2=lin(texture2D(D,q).x),s2=coc(z2);if(z2>z)s2=min(s2,s*2.);float m=smoothstep(r-1.,r+1.,s2);o+=mix(o/t,k,m);far=max(far,m*s2);t+=1.;r+=big*big/88./r+.12;}gl_FragColor=vec4(o/t,max(s,far*.85)/big);}`);
    this.dof2 = { c: { value: null }, b: { value: null }, px: { value: new V2() } };
    this.qDof2 = quad(this.dof2, 'varying vec2 v;uniform sampler2D c,b;uniform vec2 px;void main(){vec4 q=(texture2D(b,v+px*vec2(.5,.5))+texture2D(b,v+px*vec2(-.5,.5))+texture2D(b,v+px*vec2(.5,-.5))+texture2D(b,v-px*.5))*.25;gl_FragColor=vec4(mix(texture2D(c,v).rgb,q.rgb,smoothstep(.02,.22,q.a)),1.);}');
    this.mb = { c: { value: null }, s: { value: 0 }, j: { value: new V2() }, hi: { value: new V4() }, ...S };
    this.qMb = quad(this.mb, MOVED + `varying vec2 v;uniform sampler2D c;uniform float s;uniform vec2 j;uniform vec4 hi;float ig(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec2 u=v+j;float d=texture2D(D,u).x;vec2 m=(v-was(u,d))*s;float l=length(m);if(l>.055)m*=.055/l;vec4 k=texture2D(c,v);if(l*hi.w<1.){gl_FragColor=k;return;}float a=ig(gl_FragCoord.xy)-.5,w=1.;vec3 o=k.rgb;for(int i=0;i<10;i++){vec2 q=v+m*((float(i)+a+.5)/10.-.5);if(abs(q.x-.5)>.5||abs(q.y-.5)>.5)continue;float e=texture2D(D,q+j).x;vec2 n=(q-was(q+j,e))*s;float g=clamp(length(n)/max(l,1e-5)*1.6,.0,1.);if(e>d)g=max(g,.35);o+=texture2D(c,q).rgb*g;w+=g;}gl_FragColor=vec4(o/w,1.);}`);
    this.lum = { c: { value: null } }; this.qLum = quad(this.lum, 'varying vec2 v;uniform sampler2D c;void main(){float s=0.;for(int y=0;y<4;y++)for(int x=0;x<4;x++){vec3 k=texture2D(c,v+(vec2(float(x),float(y))-1.5)/64.).rgb;s+=log(max(dot(k,vec3(.25,.65,.1)),.0005));}gl_FragColor=vec4(s/16.,0.,0.,1.);}');
    this.ada = { c: { value: null }, o: { value: null }, t: { value: 1 } }; this.qAda = quad(this.ada, 'uniform sampler2D c,o;uniform float t;void main(){float s=0.,w=0.;for(int y=0;y<16;y++)for(int x=0;x<16;x++){vec2 p=(vec2(float(x),float(y))-7.5)/8.;float g=1.3-dot(p,p)*.5;s+=texelFetch(c,ivec2(x,y),0).r*g;w+=g;}s/=w;float q=texelFetch(o,ivec2(0),0).r;gl_FragColor=vec4(mix(q,s,t),0.,0.,1.);}');
    this.cp = { c: { value: null } }; this.qCopy = quad(this.cp, 'varying vec2 v;uniform sampler2D c;void main(){gl_FragColor=texture2D(c,v);}');
    const F = this.F = { c: { value: null }, L: { value: null }, toneMappingExposure: { value: 1 }, px: { value: new V2() }, a: { value: [1, 1, 1, 0, 0, 0, 0] }, warm: { value: new V(1, 1, 1) }, lo: { value: new V(1, 1, 1) }, hi: { value: new V(1, 1, 1) }, on: { value: 0 }, t: { value: 0 }, fx: { value: new V4() }, my: { value: new V4(1, 1, 1, 1) }, adapt: { value: 0 }, blind: { value: 0 }, hdr: { value: new V(0, 0, 0) }, asp: { value: 1.7 } };
    this.qF = quad(F, `#include <tonemapping_pars_fragment>
      varying vec2 v;uniform sampler2D c,L;uniform vec2 px;uniform float a[7];uniform vec3 warm,lo,hi,hdr;uniform vec4 fx,my;uniform float on,t,adapt,asp;uniform int blind;float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}float ex=1.;
      vec3 T(vec2 u){return sRGBTransferOETF(vec4(ACESFilmicToneMapping(max(texture2D(c,u).rgb,0.)*ex),1.)).rgb;}
      void main(){if(adapt>0.)ex=mix(1.,clamp(pow(.2/max(exp(texelFetch(L,ivec2(0),0).r)*toneMappingExposure,.004),.62),.45,2.6),adapt);
        vec2 k=v-.5;float r=dot(k,k);vec3 raw=max(texture2D(c,v).rgb,0.)*ex*toneMappingExposure,q=T(v);float fr=a[4]+fx.w,sh=a[6]+fx.z;
        if(fr>0.){vec2 o=k*r*fr*.03;q.r=T(v-o).r;q.b=T(v+o).b;}
        if(sh>0.){vec3 N=T(v+vec2(0.,px.y)),S=T(v-vec2(0.,px.y)),E=T(v+vec2(px.x,0.)),O=T(v-vec2(px.x,0.)),n=(N+S+E+O)*.25,mn=min(min(N,S),min(E,O)),mx=max(max(N,S),max(E,O));q=clamp(q+clamp(q-n,-.12,.12)*sh,min(mn,q)-.02-.1*a[6],max(mx,q)+.02+.1*a[6]);}
        if(on>.5){q*=warm;float y=dot(q,vec3(.299,.587,.114));q=mix(vec3(y),q,a[0]);q=(q-.5)*a[1]+.5;float s=smoothstep(.1,.75,y);q*=mix(lo,hi,s);q=max(q,0.);q=pow(q,vec3(1./a[2]))+(a[2]-1.)*.25*(1.-s);}
        q=(q-.5)*my.y+.5;q=max(mix(vec3(dot(q,vec3(.299,.587,.114))),q,my.z),0.)*my.x;q=pow(q,vec3(1./my.w));
        q*=1.-a[5]*smoothstep(.12,.55,r)*1.5;if(fx.x>0.){vec2 e=k*vec2(mix(1.,asp/1.5,.35),1.);float f=smoothstep(.16,.78,length(e)*1.1);q*=mix(vec3(1.),vec3(.1,.09,.12),f*f*fx.x*.85);}
        float y2=dot(q,vec3(.3,.6,.1)),gr=a[3]*.16+fx.y*.085;if(gr>0.)q+=(h(floor(v/px)*px*vec2(913.,707.)+fract(t)*97.)-.5)*gr*(1.1-y2);
        if(blind>0){vec3 l=pow(max(q,0.),vec3(2.2)),e;if(blind==1)e=vec3(dot(l,vec3(.152,1.053,-.205)),dot(l,vec3(.115,.786,.099)),dot(l,vec3(-.004,-.048,1.052)));else if(blind==2)e=vec3(dot(l,vec3(.367,.861,-.228)),dot(l,vec3(.28,.673,.047)),dot(l,vec3(-.012,.043,.969)));else e=vec3(dot(l,vec3(1.256,-.077,-.179)),dot(l,vec3(-.078,.931,.148)),dot(l,vec3(.005,.691,.304)));e=l-max(e,0.);l+=(blind==3?vec3(.7*e.b,.7*e.b,0.):vec3(0.,.7*e.r,.7*e.r))*.75;q=pow(clamp(l,0.,1.),vec3(1./2.2));}
        q+=(h(gl_FragCoord.xy+fract(t))-.5)/255.;q=clamp(q,0.,1.);
        if(hdr.x>0.){vec3 l=pow((q+.055)/1.055,vec3(2.4));float top=max(raw.r,max(raw.g,raw.b)),m=max(q.r,max(q.g,q.b)),b=1.+(hdr.x-1.)*(1.-exp(-max(0.,top-1.1)*.28))*smoothstep(.7,.98,m);l=min(l*b,hdr.x);vec3 e=floor(pow(l/16.,vec3(1./2.4))*65535.+.5);gl_FragColor=vec4(hdr.y>.5?mod(e,256.)/255.:floor(e/256.)/255.,1.);return;}
        gl_FragColor=vec4(q,1.);}`);
    this.fa = { c: { value: null }, px: { value: new V2() } }; this.qFx = quad(this.fa, `varying vec2 v;uniform sampler2D c;uniform vec2 px;float l(vec2 o){return dot(texture2D(c,v+o*px).rgb,vec3(.3,.59,.11));}
      void main(){float nw=l(vec2(-1.)),ne=l(vec2(1.,-1.)),sw=l(vec2(-1.,1.)),se=l(vec2(1.)),m=l(vec2(0.)),lo=min(m,min(min(nw,ne),min(sw,se))),hi=max(m,max(max(nw,ne),max(sw,se)));if(hi-lo<max(.03,hi*.1)){gl_FragColor=texture2D(c,v);return;}vec2 d=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));float r=max((nw+ne+sw+se)*.03125,.0078);d=clamp(d/(min(abs(d.x),abs(d.y))+r),-8.,8.)*px;vec3 a=.5*(texture2D(c,v+d*(1./3.-.5)).rgb+texture2D(c,v+d*(2./3.-.5)).rgb),b=a*.5+.25*(texture2D(c,v-d*.5).rgb+texture2D(c,v+d*.5).rgb);float y=dot(b,vec3(.3,.59,.11));gl_FragColor=vec4(y<lo||y>hi?a:b,1.);}`);
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
  }
  // k: scale, msaa, taa, fxaa, ao, bloom, look, sharpen, hdr, my: [bright, contrast, color, gamma], vignette, dof, blur, grain, fringe, adapt, blind
  set(k) { const o = this.k; this.k = k; if (o.scale !== k.scale || o.msaa !== k.msaa || o.ao !== k.ao || o.taa !== k.taa) this.drop(); this.fresh(); const L = LOOK[k.look] || LOOK.none, F = this.F, w = (L[2] - 6500) / 4400; F.on.value = k.look && k.look !== 'none' ? 1 : 0; F.a.value = F.on.value ? [L[0], L[1], L[6], L[8], L[9], L[10], L[11]] : [1, 1, 1, 0, 0, 0, 0]; F.warm.value.set(1 + w * .16, 1 - L[3] * .35, 1 - w * .2); F.lo.value.set(...L[4]); F.hi.value.set(...L[5]); F.my.value.set(...k.my); F.blind.value = k.blind || 0; }
  fresh() { for (const p of this.past) p.ok = false; this.old = new WeakMap(); }
  size(w, h) { w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.drop(); }
  drop() { for (const n in this.T) { this.T[n].depthTexture?.dispose(); this.T[n].dispose(); } this.T = {}; this.corners?.dispose(); this.corners = null; this.glow?.dispose(); this.glow = null; this.fresh(); }
  rt(n, w, h, o = {}) { let t = this.T[n]; if (!t) { const { depth, ...q } = o; t = this.T[n] = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: !!depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...q }); if (depth) t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); } return t; }
  pass(q, to) { this.gl.setRenderTarget(to); q.render(this.gl); return to; }
  // movers: [{ node, c: middle, h: half size }] in their own space. focus: metres to what's sharp. out: where on the screen
  render(cam, { slot = 0, movers = [], focus = 12, keep = .3, dt = 1 / 60, time = 0, view }) {
    const gl = this.gl, k = this.k, S = this.S, P = this.past[slot], w = this.w, h = this.h, rw = Math.max(2, Math.round(w * k.scale)), rh = Math.max(2, Math.round(h * k.scale)), auto = gl.autoClear, moving = k.taa || k.blur > 0; cam.updateMatrixWorld(); const pm = cam.projectionMatrix, e8 = pm.elements[8], e9 = pm.elements[9], VP = new M4().multiplyMatrices(pm, cam.matrixWorldInverse);
    let jx = 0, jy = 0; if (k.taa) { const n = Math.max(8, Math.ceil(8 / k.scale / k.scale)), i = 1 + this.n++ % n; jx = (halton(i, 2) - .5) * 2 / rw; jy = (halton(i, 3) - .5) * 2 / rh; pm.elements[8] = e8 + jx; pm.elements[9] = e9 + jy; cam.projectionMatrixInverse.copy(pm).invert(); }
    const rt = this.rt('scene', rw, rh, { depth: true, samples: k.taa ? 0 : k.msaa || 0 }); gl.setRenderTarget(rt); gl.render(this.scene, cam); gl.autoClear = false; let src = rt; S.D.value = rt.depthTexture; S.nf.value.set(cam.near, cam.far);
    if (k.ao) { if (!this.corners) this.corners = new CornerPass(this.scene, rw, rh, k.ao); const C = this.corners; C.camera = cam; const o = this.rt('ao', rw, rh); C.render(gl, o, rt); src = o; gl.autoClear = false; }
    if (moving) {
      S.ivp.value.multiplyMatrices(pm, cam.matrixWorldInverse).invert(); S.pvp.value.copy(P.vp || VP); let n = 0; for (const m of movers) { if (n >= MOST) break; const now = m.node.matrixWorld, was = this.old.get(m.node)?.[slot]; if (!was) continue; S.mi.value[n].copy(now).invert(); S.mp.value[n].copy(was); S.mc.value[n].copy(m.c); S.mh.value[n].copy(m.h); n++; } S.nm.value = n;
    } const ju = -jx / 2, jv = -jy / 2; // the drawn picture is shifted by this much
    if (k.taa) { const A = this.rt(`h${slot}a`, w, h), B = this.rt(`h${slot}b`, w, h), [to, from] = P.flip ? [A, B] : [B, A]; P.flip = !P.flip; const U = this.taa; U.c.value = src.texture; U.h.value = from.texture; U.lo.value.set(1 / rw, 1 / rh, rw, rh); U.hi.value.set(1 / w, 1 / h, w, h); U.j.value.set(ju, jv); U.up.value = Math.max(1, .55 / k.scale / k.scale); U.fresh.value = P.ok ? 0 : 1; src = this.pass(this.qTaa, to); }
    if (k.dof > 0) { const U = this.dof, hw = w >> 1, hh = h >> 1, o = this.rt('dof', hw, hh), q = this.rt('full1', w, h); U.c.value = src.texture; U.px.value.set(1 / hw, 1 / hh); U.f.value = focus; U.a.value = k.dof; U.big.value = Math.max(1.5, h / 2 * .024 * k.dof * Math.min(1.5, .55 + 5 / focus)); U.near.value = k.near ?? .8; U.keep.value = keep; this.pass(this.qDof, o); this.dof2.c.value = src.texture; this.dof2.b.value = o.texture; this.dof2.px.value.set(1 / hw, 1 / hh); src = this.pass(this.qDof2, q); }
    if (k.blur > 0 && P.ok) { const U = this.mb, q = this.rt('full2', w, h); U.c.value = src.texture; U.s.value = k.blur * .55 * Math.min(2.2, (1 / 60) / Math.max(.002, dt)); U.j.value.set(ju, jv); U.hi.value.set(1 / w, 1 / h, w, h); src = this.pass(this.qMb, q); }
    if (k.adapt > 0) { this.lum.c.value = src.texture; this.pass(this.qLum, this.rt('lum', 16, 16)); const A = this.rt(`e${slot}a`, 1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), B = this.rt(`e${slot}b`, 1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), [to, from] = P.eye ? [A, B] : [B, A]; P.eye = !P.eye; this.ada.c.value = this.T.lum.texture; this.ada.o.value = from.texture; this.ada.t.value = P.ok ? 1 - Math.exp(-dt * 1.6) : 1; this.pass(this.qAda, to); this.F.L.value = to.texture; }
    if (k.bloom > 0) { if (src === this.T[`h${slot}a`] || src === this.T[`h${slot}b`]) { this.cp.c.value = src.texture; src = this.pass(this.qCopy, this.rt('full3', w, h)); } const bw = src === rt || src === this.T.ao ? rw : w, bh = src === rt || src === this.T.ao ? rh : h; this.glow ||= new UnrealBloomPass(new V2(bw, bh), 1, .55, 1.15); this.glow.strength = .24 * k.bloom * glowOf(k.look); this.glow.render(gl, null, src, dt, false); gl.autoClear = false; }
    const F = this.F; F.c.value = src.texture; F.L.value ||= this.black; F.toneMappingExposure.value = gl.toneMappingExposure; F.px.value.set(1 / w, 1 / h); F.t.value = time * 7 % 1; F.fx.value.set(k.vignette, k.grain, (k.sharpen || 0) * 1.3 + (k.scale < 1 ? .45 : k.taa ? .22 : 0), k.fringe); F.adapt.value = k.adapt; F.asp.value = w / h; F.hdr.value.set(k.hdr || 0, 0, 0);
    const [x, y, W, H] = view; if (k.hdr) { for (const s of [0, 1]) { F.hdr.value.y = s; gl.setRenderTarget(null); gl.setViewport(x + s * W, y, W, H); gl.setScissor(x + s * W, y, W, H); this.qF.render(gl); } } else if (k.fxaa) { const o = this.rt('ldr', w, h, { type: THREE.UnsignedByteType }); this.pass(this.qF, o); this.fa.c.value = o.texture; this.fa.px.value.set(1 / w, 1 / h); gl.setViewport(x, y, W, H); gl.setScissor(x, y, W, H); this.pass(this.qFx, null); } else { gl.setRenderTarget(null); gl.setViewport(x, y, W, H); gl.setScissor(x, y, W, H); this.qF.render(gl); }
    if (k.taa) { pm.elements[8] = e8; pm.elements[9] = e9; cam.projectionMatrixInverse.copy(pm).invert(); } (P.vp ||= new M4()).copy(VP); P.ok = true; if (moving) for (const m of movers) { let o = this.old.get(m.node); if (!o) this.old.set(m.node, o = []); (o[slot] ||= new M4()).copy(m.node.matrixWorld); } gl.autoClear = auto;
  }
  dispose() { this.drop(); for (const q of [this.qTaa, this.qDof, this.qDof2, this.qMb, this.qLum, this.qAda, this.qCopy, this.qF, this.qFx]) { q.material.dispose(); q.dispose(); } }
}
// ---------- HDR screens ----------
// The picture comes over in two halves, the coarse and the fine part of each color, and is put back together brighter than white.
export const hdrScreen = () => { try { return !!navigator.gpu && matchMedia('(dynamic-range: high)').matches; } catch { return false; } };
export class Hdr {
  async start(from) {
    const a = await navigator.gpu?.requestAdapter(); if (!a) throw Error('This computer can\'t show HDR here'); const d = this.d = await a.requestDevice(); this.from = from; const c = this.canvas = document.createElement('canvas'); c.className = 'hdr'; const x = this.x = c.getContext('webgpu'), format = 'rgba16float'; x.configure({ device: d, format, colorSpace: 'srgb', alphaMode: 'opaque', toneMapping: { mode: 'extended' } });
    const code = `@group(0) @binding(0) var t:texture_2d<f32>;@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);}
      @fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{let s=vec2i(textureDimensions(t));let q=vec2i(p.xy);let a=textureLoad(t,q,0).rgb;let b=textureLoad(t,q+vec2i(s.x/2,0),0).rgb;let l=pow((a*255*256+b*255)/65535,vec3f(2.4))*16;return vec4f(select(1.055*pow(l,vec3f(1/2.4))-0.055,l*12.92,l<vec3f(0.0031308)),1);}`, m = d.createShaderModule({ code }); this.p = d.createRenderPipeline({ layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format }] }, primitive: { topology: 'triangle-list' } }); d.lost.then(() => { this.dead = true; }); return this;
  }
  show() {
    const f = this.from, w = f.width, h = f.height, d = this.d; if (this.dead || w < 2) return; if (this.t?.width !== w || this.t?.height !== h) { this.t?.destroy(); this.t = d.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 4 | 2 | 16 }); this.g = d.createBindGroup({ layout: this.p.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.t.createView() }] }); this.canvas.width = w >> 1; this.canvas.height = h; }
    d.queue.copyExternalImageToTexture({ source: f }, { texture: this.t, premultipliedAlpha: true }, [w, h]); const e = d.createCommandEncoder(), r = e.beginRenderPass({ colorAttachments: [{ view: this.x.getCurrentTexture().createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store' }] }); r.setPipeline(this.p); r.setBindGroup(0, this.g); r.draw(3); r.end(); d.queue.submit([e.finish()]);
  }
  seen() { // whether anything really arrived on the canvas. Some computers take the picture and show nothing
    const k = document.createElement('canvas'); k.width = k.height = 4; const q = k.getContext('2d', { willReadFrequently: true }); q.drawImage(this.canvas, 0, 0, 4, 4); return q.getImageData(0, 0, 4, 4).data.some((x, i) => i % 4 === 3 && x > 0);
  }
  stop() { this.canvas?.remove(); this.t?.destroy(); this.d?.destroy(); }
}
