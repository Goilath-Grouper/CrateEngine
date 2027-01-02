// AMD FidelityFX Super Resolution 1.0, for WebGL. It draws the small picture big again along its edges, then sharpens it.
// Ported from ffx_fsr1.h, Copyright (c) 2021 Advanced Micro Devices, Inc., used under the MIT license (see licenses.txt).
export const EASU = `varying vec2 v;uniform sampler2D c;uniform vec4 sz; // sz: size of the small picture, size of the big one
void tap(inout vec3 aC,inout float aW,vec2 off,vec2 dir,vec2 len,float lob,float clp,vec3 k){vec2 q=vec2(dot(off,dir),dot(off,vec2(-dir.y,dir.x)))*len;float d2=min(dot(q,q),clp),wB=.4*d2-1.,wA=lob*d2-1.;wB*=wB;wA*=wA;wB=1.5625*wB-.5625;float w=wB*wA;aC+=k*w;aW+=w;}
void edge(inout vec2 dir,inout float len,float w,float a,float b,float m,float d,float e){float x=d-b,l=clamp(abs(x)/max(max(abs(d-m),abs(m-b)),1e-5),0.,1.);dir.x+=x*w;len+=l*l*w;float y=e-a;l=clamp(abs(y)/max(max(abs(e-m),abs(m-a)),1e-5),0.,1.);dir.y+=y*w;len+=l*l*w;}
vec3 T(ivec2 p){return texelFetch(c,clamp(p,ivec2(0),ivec2(sz.xy)-1),0).rgb;}float L(vec3 k){return k.b*.5+k.r*.5+k.g;}
void main(){vec2 pp=floor(v*sz.zw)*(sz.xy/sz.zw)+.5*sz.xy/sz.zw-.5,fp=floor(pp);pp-=fp;ivec2 o=ivec2(fp);
  vec3 b=T(o+ivec2(0,-1)),cc=T(o+ivec2(1,-1)),e=T(o+ivec2(-1,0)),f=T(o),g=T(o+ivec2(1,0)),h=T(o+ivec2(2,0)),i=T(o+ivec2(-1,1)),j=T(o+ivec2(0,1)),k=T(o+ivec2(1,1)),l=T(o+ivec2(2,1)),n=T(o+ivec2(0,2)),q=T(o+ivec2(1,2));
  float bL=L(b),cL=L(cc),eL=L(e),fL=L(f),gL=L(g),hL=L(h),iL=L(i),jL=L(j),kL=L(k),lL=L(l),nL=L(n),oL=L(q),len=0.;vec2 dir=vec2(0);
  edge(dir,len,(1.-pp.x)*(1.-pp.y),bL,eL,fL,gL,jL);edge(dir,len,pp.x*(1.-pp.y),cL,fL,gL,hL,kL);edge(dir,len,(1.-pp.x)*pp.y,fL,iL,jL,kL,nL);edge(dir,len,pp.x*pp.y,gL,jL,kL,lL,oL);
  float r=dot(dir,dir);if(r<1./32768.)dir=vec2(1.,0.);else dir*=inversesqrt(r);len=len*.5;len*=len;float st=dot(dir,dir)/max(abs(dir.x),abs(dir.y));vec2 l2=vec2(1.+(st-1.)*len,1.-.5*len);float lob=.5+(.25-.04-.5)*len,clp=1./lob;
  vec3 mn=min(min(f,g),min(j,k)),mx=max(max(f,g),max(j,k)),aC=vec3(0);float aW=0.;
  tap(aC,aW,vec2(0.,-1.)-pp,dir,l2,lob,clp,b);tap(aC,aW,vec2(1.,-1.)-pp,dir,l2,lob,clp,cc);tap(aC,aW,vec2(-1.,1.)-pp,dir,l2,lob,clp,i);tap(aC,aW,vec2(0.,1.)-pp,dir,l2,lob,clp,j);tap(aC,aW,-pp,dir,l2,lob,clp,f);tap(aC,aW,vec2(-1.,0.)-pp,dir,l2,lob,clp,e);
  tap(aC,aW,vec2(1.,1.)-pp,dir,l2,lob,clp,k);tap(aC,aW,vec2(2.,1.)-pp,dir,l2,lob,clp,l);tap(aC,aW,vec2(2.,0.)-pp,dir,l2,lob,clp,h);tap(aC,aW,vec2(1.,0.)-pp,dir,l2,lob,clp,g);tap(aC,aW,vec2(1.,2.)-pp,dir,l2,lob,clp,q);tap(aC,aW,vec2(0.,2.)-pp,dir,l2,lob,clp,n);
  gl_FragColor=vec4(min(mx,max(mn,aC/aW)),1.);}`;
export const RCAS = `varying vec2 v;uniform sampler2D c;uniform vec2 sz;uniform float s; // s: 1 is sharpest
vec3 T(ivec2 p){return texelFetch(c,clamp(p,ivec2(0),ivec2(sz)-1),0).rgb;}float L(vec3 k){return k.b*.5+k.r*.5+k.g;}
void main(){ivec2 p=ivec2(v*sz);vec3 b=T(p+ivec2(0,-1)),d=T(p+ivec2(-1,0)),e=T(p),f=T(p+ivec2(1,0)),h=T(p+ivec2(0,1));float bL=L(b),dL=L(d),eL=L(e),fL=L(f),hL=L(h),hi=max(max(max(bL,dL),max(eL,fL)),hL),lo=min(min(min(bL,dL),min(eL,fL)),hL),nz=1.-.5*clamp(abs(.25*(bL+dL+fL+hL)-eL)/max(hi-lo,1e-4),0.,1.);
  vec3 mn=min(min(b,d),min(f,h)),mx=max(max(b,d),max(f,h)),a=min(mn,e)/max(4.*mx,1e-4),z=(1.-max(mx,e))/min(4.*mn-4.,-1e-4),q=max(-a,z);float lobe=max(-.1875,min(max(q.r,max(q.g,q.b)),0.))*s*nz;gl_FragColor=vec4((lobe*(b+d+h+f)+e)/(4.*lobe+1.),1.);}`;
