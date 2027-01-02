// Sunlight that stays sharp up close and still reaches far away, and the soft shading where things touch.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
const V = THREE.Vector3, { ShaderChunk: C, ShaderLib: L } = THREE;

// ---------- the sun's shadow: up to four maps in one picture, each covering a bigger area than the last ----------
// Every material reads the same two lists, so they're filled in right before the shadow is drawn.
export const CLOUD = new Float32Array(4); // the shadows of clouds: where they've drifted to, how dark, how big
const CAS = new Float32Array(16), INFO = new Float32Array(4), DEEP = 1200;
for (const n in L) if (L[n].uniforms?.directionalShadowMatrix) { L[n].uniforms.sunCas = { value: CAS }; L[n].uniforms.sunInfo = { value: INFO }; L[n].uniforms.sunCloud = { value: CLOUD }; }
C.shadowmap_pars_vertex = C.shadowmap_pars_vertex.replace('varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];\nvarying vec3 vSunN;');
C.shadowmap_vertex = C.shadowmap_vertex.replace('#if NUM_DIR_LIGHT_SHADOWS > 0', '#if NUM_DIR_LIGHT_SHADOWS > 0\nvSunN=(directionalShadowMatrix[0]*vec4(shadowWorldNormal,0.)).xyz;');
C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];\nvarying vec3 vSunN;\nuniform vec4 sunCas[4];\nuniform vec4 sunInfo;\nuniform vec4 sunCloud;').replace(/#endif\s*$/, `
#if NUM_DIR_LIGHT_SHADOWS > 0 && defined( SHADOWMAP_TYPE_PCF )
float sunAt(sampler2DShadow m,vec2 q,float z,int i){vec2 e=vec2(2.,sunInfo.x>2.5?2.:1.);return texture(m,vec3((clamp(q,.002,.998)+vec2(float(i%2),float(i/2)))/e,z));}
float sunIn(sampler2DShadow m,vec3 c,int i,float phi){
  vec4 k=sunCas[i];float t=k.w;vec3 p=c+vSunN*t*1.7;vec2 q=p.xy*k.x+k.yz;float z=p.z-(t*.6+.006)/${DEEP.toFixed(1)},M=k.x*sunInfo.w;
  float pen=t*1.5;int n=int(sunInfo.z);
  if(n>6){float far=0.,d=.3;for(int j=0;j<5;j++){vec2 o=vogelDiskSample(j,5,phi)*(d*sunInfo.y*1.6+t)*M;float a=1.-sunAt(m,q+o,z-d/${DEEP.toFixed(1)},i);far=max(far,a*d*1.7);d*=3.2;}pen=clamp(far*sunInfo.y,t*1.1,min(t*26.,.7));}
  float s=0.;for(int j=0;j<n;j++)s+=sunAt(m,q+vogelDiskSample(j,n,phi)*pen*M,z,i);return s/float(n);}
float sunH(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float sunV(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sunH(i),sunH(i+vec2(1,0)),f.x),mix(sunH(i+vec2(0,1)),sunH(i+vec2(1,1)),f.x),f.y);}
float sunShade(sampler2DShadow m,vec4 c4,DirectionalLightShadow d){
  if(sunInfo.x<.5)return getShadow(m,d.shadowMapSize,d.shadowIntensity,d.shadowBias,d.shadowRadius,c4);
  vec3 c=c4.xyz;int n=int(sunInfo.x);if(c.z>=1.||c.z<=0.)return 1.;float phi=interleavedGradientNoise(gl_FragCoord.xy)*PI2;
  for(int i=0;i<n;i++){vec2 q=abs(c.xy*sunCas[i].x+sunCas[i].yz-.5);float e=max(q.x,q.y);if(e<.49){float w=smoothstep(.42,.488,e),s=sunIn(m,c,i,phi);if(w>0.)s=mix(s,i+1<n?sunIn(m,c,i+1,phi):1.,w);return s;}}
  return 1.;}
float sunShadow(sampler2DShadow m,vec4 c4,DirectionalLightShadow d){float s=sunShade(m,c4,d);if(sunCloud.z>.01&&sunInfo.x>.5){vec2 p=((c4.xy-.5)/sunInfo.w+sunCloud.xy)*sunCloud.w;s*=1.-sunCloud.z*smoothstep(.42,.66,sunV(p)*.64+sunV(p*2.3+7.)*.36);}return s;}
#endif
#endif
`);
C.lights_fragment_begin = C.lights_fragment_begin.replace('getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )', 'sunShadow( directionalShadowMap[ i ], vDirectionalShadowCoord[ i ], directionalLightShadow )');

class Sift extends THREE.Frustum { intersectsSphere(s) { return s.radius >= this.least && super.intersectsSphere(s); } } // leaves out things too small to matter that far away
const Y = new V(0, 1, 0), O = new V();
export class SunShadow extends THREE.DirectionalLight {
  constructor() {
    super('#fff', 3); this.castShadow = true; const s = this.shadow, me = this; this.spans = [10, 34, 110, 320]; this.at = [0, 1, 2, 3].map(() => new V()); this.soft = .022; this.taps = 14; this.tile = 1024;
    s.bias = s.normalBias = 0; this.cams = [0, 1, 2, 3].map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 0, DEEP)); this.fr = this.cams.map(() => new Sift());
    s._viewports = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => new THREE.Vector4(x, y, 1, 1)); this.now = [0, 1, 2, 3]; this.old = [0, 1, 2, 3].map(() => ({ p: new V(1e9), S: 1, z: 0 })); this.tick = 0;
    // the far maps change little from one frame to the next, so they take turns. Each one wipes its own corner of the picture
    const spot = new THREE.Vector4(), vp = s._viewports, at = f => { const v = vp[this.now[f]], t = this.tile; return spot.set(v.x * t, v.y * t, t, t); };
    s.getViewport = f => vp[this.now[f]]; s.getCamera = f => this.cams[this.now[f]]; s.getViewportCount = () => { this.lay(); return this.now.length; }; s.updateMatrices = () => { if (s.map) { s.map.scissorTest = true; s.map.scissor.copy(at(0)); } };
    s.getFrustum = (f = 0) => { if (f && this.gl) { const st = this.gl.state; st.setScissorTest(true); st.scissor(at(f)); this.gl.clear(false, true, false); } return this.fr[this.now[f]]; };
  }
  setup(tile, n, taps) { this.tile = tile; this.n = n; this.taps = taps; const s = this.shadow; this.castShadow = tile > 0; if (!tile) return; this.fresh = true; const far = this.reach || 1; this.spans = (n > 2 ? [10, 34, 110, 320] : [12, 45]).map((x, i) => i ? x * far : x); s._frameExtents.set(2, n > 2 ? 2 : 1); s.mapSize.set(tile, tile); s.map?.dispose(); s.map?.depthTexture?.dispose(); s.map = null; }
  // p is what the game is about, cam is who looks at it
  aim(dir, p, cam, zoom = 1) {
    const q = this.turn ||= new THREE.Quaternion(); q.setFromRotationMatrix(M1.lookAt(dir, O, Math.abs(dir.y) > .999 ? new V(1, 0, 0) : Y)); const inv = Q1.copy(q).invert(); this.dir = dir; const f = cam ? F.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(Q2)) : null, c = cam ? C0.setFromMatrixPosition(cam.matrixWorld) : p, near = c.distanceTo(p) < 60; let z = 0;
    for (let i = 0; i < this.n; i++) {
      const S = this.spans[i] * zoom, t = S * 2 / this.tile, a = this.at[i].copy(p); if (f) { if (i === 1) a.addScaledVector(f, S * .45); if (i > 1) { if (near) a.copy(c); a.addScaledVector(f, S * .6); } }
      a.applyQuaternion(inv); a.x = Math.round(a.x / t) * t; a.y = Math.round(a.y / t) * t; if (!i) z = Math.round(a.z / 8) * 8; a.z = z; this.S ||= []; this.S[i] = S;
    }
    this.target.position.copy(p); this.position.copy(p).addScaledVector(dir, 50);
  }
  lay() { // called by the renderer just before the shadow is drawn
    if (!this.turn) return; const s = this.shadow, all = this.fresh || this.every || !this.lit?.equals(this.turn) || this.old[0].z !== this.at[0].z, k = this.tick++; this.fresh = false; (this.lit ||= new THREE.Quaternion()).copy(this.turn); this.now.length = 0;
    for (let i = 0; i < this.n; i++) { const o = this.old[i], a = this.at[i], S = this.S[i]; if (all || i < (this.n > 2 ? 2 : 1) || k % (i === 2 ? 2 : 4) === (i === 3 ? 1 : 0) || o.S !== S || Math.hypot(o.p.x - a.x, o.p.y - a.y) > S * .12) { this.now.push(i); o.p.copy(a); o.S = S; o.z = a.z; } }
    const S0 = this.S[0], a0 = this.at[0];
    for (let i = 0; i < this.n; i++) {
      const c = this.cams[i], { S, p: a } = this.old[i]; if (this.now.includes(i)) { c.left = c.bottom = -S; c.right = c.top = S; c.near = 0; c.far = DEEP; c._reversedDepth = s.camera._reversedDepth; c.updateProjectionMatrix(); c.quaternion.copy(this.turn); c.position.set(a.x, a.y, a.z + DEEP / 2).applyQuaternion(this.turn); c.updateMatrixWorld(true);
        if (i) s._updateMatrix(c, M1, this.fr[i]); else s._updateMatrix(c, s.matrix, this.fr[0]); this.fr[i].least = i ? S * .0034 : 0; }
      CAS[i * 4] = S0 / S; CAS[i * 4 + 1] = .5 - .5 * S0 / S + (a0.x - a.x) / (2 * S); CAS[i * 4 + 2] = .5 - .5 * S0 / S + (a0.y - a.y) / (2 * S); CAS[i * 4 + 3] = S * 2 / this.tile;
    }
    const w = this.drift; if (w) { C1.copy(w).applyQuaternion(Q1.copy(this.turn).invert()); CLOUD[0] = a0.x + C1.x; CLOUD[1] = a0.y + C1.y; CLOUD[2] = this.shade || 0; CLOUD[3] = 1 / 150; } else CLOUD[2] = 0;
    INFO[0] = this.n; INFO[1] = this.soft; INFO[2] = this.taps; INFO[3] = 1 / (2 * S0);
  }
}
const M1 = new THREE.Matrix4(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), F = new V(), C0 = new V(), C1 = new V();

// ---------- corners and contact: darkens the places light has trouble reaching ----------
const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
export class CornerPass extends Pass {
  constructor(scene, w, h, taps = 12) {
    super(); this.scene = scene; this.camera = null; const R = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.a = R(); this.b = R(); this.a.texture.generateMipmaps = this.b.texture.generateMipmaps = false;
    const U = this.U = { D: { value: null }, pi: { value: new THREE.Matrix4() }, k: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2() } }, mk = (u, f) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: f, depthTest: false, depthWrite: false, toneMapped: false }));
    this.q1 = mk(U, `varying vec2 v;uniform highp sampler2D D;uniform mat4 pi;uniform vec4 k;uniform vec2 px;
      vec3 P(vec2 u){vec4 q=pi*vec4(u*2.-1.,texture2D(D,u).x*2.-1.,1.);return q.xyz/q.w;}
      float ig(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec3 p=P(v);float z=-p.z;if(z>220.){gl_FragColor=vec4(1.,z,0.,1.);return;}
        vec3 r=P(v+vec2(px.x,0.))-p,l=p-P(v-vec2(px.x,0.)),t=P(v+vec2(0.,px.y))-p,b=p-P(v-vec2(0.,px.y));vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b));
        float ph=ig(gl_FragCoord.xy)*6.2832,s0=0.,s1=0.,grow=1.+z*.02;const float N=${taps}.;
        for(float i=0.;i<N;i++){bool big=mod(i,2.)>.5;float R=(big?2.2:.55)*grow,a=(i+.5)/N;vec2 o=vec2(cos(ph+i*2.39996),sin(ph+i*2.39996))*sqrt(a)*R/z*k.xy;float m=length(o/vec2(.16*k.x/k.y,.16));if(m>1.)o/=m;
          vec3 d=P(v+o)-p;float q=dot(d,d),f=max(1.-q/(R*R),0.),c=max(dot(d,n)-.0016*z-.008,0.)/sqrt(q+.0004)*f;if(big)s1+=c;else s0+=c;}
        float o=1.-clamp((s0*1.25+s1*1.15)/(N*.5)*1.25,0.,.92);gl_FragColor=vec4(mix(o,1.,smoothstep(120.,220.,z)),z,0.,1.);}`);
    const B = this.B = { T: { value: null }, d: { value: new THREE.Vector2() } };
    this.q2 = mk(B, 'varying vec2 v;uniform sampler2D T;uniform vec2 d;void main(){vec2 c=texture2D(T,v).xy;float s=c.x,w=1.;for(float i=-3.;i<=3.;i++){if(i==0.)continue;vec2 q=texture2D(T,v+d*i).xy;float k=exp(-i*i*.13)*max(0.,1.-abs(q.y-c.y)/(.06+c.y*.03));s+=q.x*k;w+=k;}gl_FragColor=vec4(s/w,c.y,0.,1.);}');
    const E = this.E = { tDiffuse: { value: null }, T: { value: null }, D: U.D, pi: U.pi, px: U.px, g: { value: new THREE.Vector3() } };
    this.q3 = mk(E, `varying vec2 v;uniform sampler2D tDiffuse,T;uniform highp sampler2D D;uniform mat4 pi;uniform vec2 px;uniform vec3 g;
      void main(){vec4 c=texture2D(tDiffuse,v);float d=texture2D(D,v).x;if(d>=1.){gl_FragColor=c;return;}vec4 q=pi*vec4(0.,0.,d*2.-1.,1.);float z=-q.z/q.w,s=0.,w=1e-4;
        for(int i=0;i<4;i++){vec2 o=(vec2(float(i%2),float(i/2))-.5)*px;vec2 t=texture2D(T,v+o).xy;float k=max(.001,1.-abs(t.y-z)/(.05+z*.03));s+=t.x*k;w+=k;}
        float a=s/w,y=dot(c.rgb,vec3(.3,.59,.11))*g.y;a=mix(a,1.,.55*smoothstep(.25,1.6,y));a=mix(1.,a,g.x*exp(-g.z*g.z*z*z));gl_FragColor=vec4(c.rgb*(a+(1.-a)*c.rgb/(c.rgb+.6)*.35),c.a);}`);
    this.setSize(w, h);
  }
  setSize(w, h) { const x = Math.max(1, Math.ceil(w / 2)), y = Math.max(1, Math.ceil(h / 2)); this.a.setSize(x, y); this.b.setSize(x, y); this.U.px.value.set(1 / x, 1 / y); }
  render(r, out, inp) {
    const c = this.camera, U = this.U, B = this.B, E = this.E, P = c.projectionMatrix.elements, auto = r.autoClear; U.D.value = inp.depthTexture; U.pi.value.copy(c.projectionMatrixInverse); U.k.value.set(P[0] * .5, P[5] * .5, 0, 0); r.autoClear = false;
    r.setRenderTarget(this.a); this.q1.render(r); B.T.value = this.a.texture; B.d.value.set(U.px.value.x, 0); r.setRenderTarget(this.b); this.q2.render(r); B.T.value = this.b.texture; B.d.value.set(0, U.px.value.y); r.setRenderTarget(this.a); this.q2.render(r);
    E.tDiffuse.value = inp.texture; E.T.value = this.a.texture; E.g.value.set(.95, r.toneMappingExposure, this.scene.fog?.density || 0); r.setRenderTarget(this.renderToScreen ? null : out); this.q3.render(r); r.autoClear = auto;
  }
  dispose() { this.a.dispose(); this.b.dispose(); for (const q of [this.q1, this.q2, this.q3]) { q.material.dispose(); q.dispose(); } }
}
