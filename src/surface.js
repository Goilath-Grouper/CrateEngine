// Surfaces: every texture is worked out on the graphics card when it's first needed, so nothing has to be downloaded.
import './mip.js';
import * as THREE from 'three';
export const SIZE = 1024;
const COMMON = `precision highp float;precision highp int;varying vec2 v;uniform float part;
float H(vec2 i,float w,float s){i=mod(i,w);uvec3 q=uvec3(uint(i.x),uint(i.y),uint(s))*uvec3(1597334673u,3812015801u,2798796415u);uint n=(q.x^q.y^q.z)*1597334673u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n)*(1./4294967295.);}
float N(vec2 p,float w,float s){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(H(i,w,s),H(i+vec2(1,0),w,s),f.x),mix(H(i+vec2(0,1),w,s),H(i+vec2(1,1),w,s),f.x),f.y);}
float fb(vec2 u,float f,float s,int o){float t=0.,a=.5,n=0.;for(int i=0;i<o;i++){t+=a*N(u*f+float(i)*.37,f,s+float(i));n+=a;a*=.55;f*=2.;}return t/n;}
float nx(vec2 u,vec2 f,float s){vec2 p=u*f,i=floor(p),q=p-i;q=q*q*(3.-2.*q);vec2 a=mod(i,f),b=mod(i+1.,f);return mix(mix(H(a,4096.,s),H(vec2(b.x,a.y),4096.,s),q.x),mix(H(vec2(a.x,b.y),4096.,s),H(b,4096.,s),q.x),q.y);}
vec4 W(vec2 u,float f,float s,float jit){vec2 p=u*f,i=floor(p),q=p-i,g=vec2(0),r=vec2(0);float m=9.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 b=vec2(float(x),float(y)),d=b+.5+(vec2(H(i+b,f,s),H(i+b,f,s+1.))-.5)*jit-q;float k=dot(d,d);if(k<m){m=k;g=b;r=d;}}
  float e=9.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 b=g+vec2(float(x),float(y)),d=b+.5+(vec2(H(i+b,f,s),H(i+b,f,s+1.))-.5)*jit-q,k=d-r;if(dot(k,k)>.0001)e=min(e,dot(.5*(r+d),normalize(k)));}return vec4(sqrt(m),e,H(i+g,f,s+2.),H(i+g,f,s+3.));}
float S(float a,float b,float x){return smoothstep(a,b,x);}
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;float h=clamp(dot(p-a,d)/dot(d,d),0.,1.);return length(p-a-d*h);}
float box(vec2 q,vec2 h,float r){vec2 d=abs(q)-h+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
vec3 C=vec3(.8);float A=1.,Z=.5,R=.5; // colour, how much the object's own colour tints it, height, roughness (.5 leaves it as it was)
`;
// size of one repeat in metres, depth of the relief, how the repeat is hidden (0 no, 1 blended, 2 shuffled cells), cells per repeat, how strong the big slow stains are, brightness
const T = {
  grid: [4, .25, 0, 1, .05, 0.82, 'vec2 a=abs(fract(u*4.)-.5),b=abs(u-.5);float m=max(a.x,a.y),g=max(b.x,b.y),l=S(.4905,.494,m),k=S(.4955,.497,g);C=vec3(.97+.05*fb(u,8.,1.,3))*(1.-.2*l)*(1.-.35*k);Z=.5-.2*k-.1*l;'],
  asphalt: [4, .65, 1, 1, .24, 1.22, 'vec4 a=W(u,150.,3.,.95),b=W(u,64.,9.,.9);float n=fb(u,6.,20.,5),e=S(.02,.2,a.y),k=e*S(.25,.75,a.z+n*.3),big=S(.52,.2,b.x)*step(.62,b.z);C=vec3(.5+.16*n)+vec3(.24,.235,.22)*k*a.w+big*vec3(.2,.19,.17)*b.w;C*=.9+.2*fb(u,300.,31.,2);C+=step(.985,a.w)*.14*e;Z=.3+e*.25*(.5+.5*a.z)+big*.32+n*.3;R=.56-.1*k*a.w-.05*big;'],
  concrete: [4, .5, 2, 1, .2, 0.88, 'float n=fb(u,5.,9.,6),m=fb(u+vec2(.3),14.,40.,4),g=fb(u,220.,15.,2);vec4 p=W(u,54.,6.,1.);float pit=S(.05+.16*p.w*p.w,.02,p.x)*step(.9,p.z)*S(.4,.6,fb(u,6.,66.,3)),e=.5-max(abs(u.x-.5),abs(u.y-.5)),wb=(N(u*60.,60.,71.)-.5)*.0016,j=S(.0055,.0035,e+wb),lip=S(.014,.005,e+wb);float st=nx(u,vec2(14.,180.),5.);C=vec3(.8+.17*n)*(.95+.1*g)*(.97+.05*st);C*=mix(vec3(1.),vec3(1.02,1.,.95),m);C*=1.-.15*S(.4,.9,m)*S(.35,.65,n)-.34*pit;C*=1.-.13*S(.09,0.,e)*(.4+n);C=mix(C,vec3(.3,.29,.27),j*.9);Z=.55+n*.16+g*.05-pit*.35+st*.03-lip*.18-j*.4;R=.5-.07*S(.5,.8,m)+.05*pit;'],
  brick: [2, 1.5, 0, 1, .26, 1.03, 'float r=floor(u.y*24.),o=mod(r,2.)*.5,x=u.x*8.+o,id=floor(x);vec2 q=vec2((fract(x)-.5)*.25,(fract(u.y*24.)-.5)*.08333);vec2 I=vec2(mod(id,8.),r);float k=H(I,4096.,4.),k2=H(I,4096.,5.),n=fb(u,40.,8.,4),g=fb(u,180.,18.,2);float d=box(q+(vec2(N(u*90.,90.,2.),N(u*90.,90.,3.))-.5)*.006,vec2(.1185,.0355),.005),f=S(.0015,-.0025,d),edge=S(-.009,0.,d);vec3 c=mix(vec3(.84,.76,.72),vec3(1.06,.98,.94),k);c=mix(c,vec3(.56,.5,.5),S(.72,1.,k2)*.75);c=mix(c,vec3(1.12,1.04,.9),S(.16,0.,k2)*.6);c*=.86+.26*H(I,4096.,6.);c*=.82+.36*n;c*=.93+.14*g;c*=1.-.14*edge*f;vec4 p=W(u,80.,7.,.9);float pit=S(.24,.1,p.x)*step(.86,p.z);c*=1.-.3*pit;vec3 m=vec3(.6,.575,.53)*(.84+.32*g)*(.9+.2*n);C=mix(m,c,f);A=f;C*=1.-.28*S(.002,.007,d)*0.-.22*S(.004,-.001,abs(d));Z=mix(.22+g*.12,.72+n*.16+(k-.5)*.1-pit*.25-edge*.1,f);R=mix(.54,.48-.06*k2,f);'],
  wood: [2, .8, 0, 1, .14, 0.9, 'float r=floor(u.y*12.),y=fract(u.y*12.),k=H(vec2(r,1.),4096.,3.),sh=k,x=fract(u.x+sh),jn=abs(x-.5);float id=r*2.+step(.5,x),k2=H(vec2(id,2.),4096.,6.),k3=H(vec2(id,3.),4096.,7.);vec2 w=vec2(u.x,u.y);float wb=nx(w+vec2(0.,k2),vec2(5.,36.),11.),gy=y+(wb-.5)*.55;float ring=fb(vec2(u.x,0.)+vec2(k2,0.),3.,12.,2);float a=sin((gy*7.+ring*3.+k3*6.)*3.1416*1.6)*.5+.5;float fine=nx(w,vec2(14.,620.),13.),fib=nx(w,vec2(40.,900.),14.),n=fb(u,8.,15.,3);vec2 kp=vec2((fract(x*2.)-.25-.5*k2)*.5*2.,(y-.35-.3*k3)*.166);float kn=step(.72,k3)*S(.05,.012,length(kp*vec2(.8,1.)));a=mix(a,sin(length(kp*vec2(.8,1.))*420.)*.5+.5,step(.72,k3)*S(.11,.04,length(kp)));C=mix(vec3(1.02,.97,.9),vec3(.7,.6,.5),a*.55+fine*.28);C*=.82+.34*k2;C*=.92+.16*fib;C*=.9+.2*n;C=mix(C,vec3(.34,.24,.18),kn*.8);float e=min(min(y,1.-y)*.1667,min(jn,abs(jn-.5))*2.);float g=S(.0045,.0015,e);C*=1.-.72*g;C*=1.-.12*S(.02,.004,e);vec2 nl=vec2(min(jn,.5-jn)*2.-.028,(abs(y-.5)-.27)*.1667);float nail=S(.0052,.0034,length(nl));C=mix(C,vec3(.3),nail*.8);Z=.72+fine*.12+fib*.08-a*.1+k2*.06-g*.6-nail*.12-S(.012,.002,e)*.12;R=.5-.05*a+.03*fine;'],
  metal: [2, 1.3, 0, 1, .1, 0.84, 'vec2 g=u*20.,i=floor(g),q=fract(g)-.5;float o=mod(i.x+i.y,2.);q=mat2(.7071,-.7071,.7071,.7071)*q;if(o>.5)q=vec2(-q.y,q.x);float d=length(vec2(q.x,q.y*3.6))-.33,f=S(.05,-.07,d);float n=fb(u,6.,2.,5),s=S(.62,.9,nx(u,vec2(30.,500.),3.)*.6+nx(u,vec2(400.,24.),4.)*.5);C=vec3(.86+.14*n)*(1.-.16*S(.14,.0,abs(d)))*(1.+.12*f);C=mix(C,C*vec3(.9,.87,.83),S(.5,.9,fb(u,9.,31.,4))*(1.-f)*.7);C+=s*.06;Z=.3+.5*f+n*.03;R=.5+.14*(n-.5)-.13*f-.06*s+.08*S(.5,.9,fb(u,9.,31.,4))*(1.-f);'],
  grass: [5, 1.1, 1, 1, .5, 1.34, 'float n=fb(u,7.,21.,4),b=0.,top=0.;vec3 c=vec3(.44,.42,.27)*(.75+.5*fb(u,60.,23.,3));for(int l=0;l<5;l++){float F=44.+float(l)*9.;vec2 p=u*F,i=floor(p);float s=100.+float(l)*10.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 j=i+vec2(float(x),float(y));float h1=H(j,F,s),h2=H(j,F,s+1.),h3=H(j,F,s+2.),h4=H(j,F,s+3.),a=h3*6.2832;vec2 o=j+vec2(h1,h2),dr=vec2(cos(a),sin(a))*(.55+.5*h4),e=p-o;float t=clamp(dot(e,dr)/dot(dr,dr),0.,1.);vec2 cv=dr*t+vec2(-dr.y,dr.x)*(h4-.5)*.7*t*t;float d=length(e-cv),w=.15*(1.-t*.82),ht=(float(l)+t*1.6+h1)/7.;if(d<w&&ht>top){top=ht;float sd=dot(e-cv,vec2(-dr.y,dr.x))/w;vec3 g=mix(vec3(.7,.71,.58),vec3(1.06,1.03,.9),h2);g=mix(g,vec3(1.2,1.06,.66),step(.9,h1)*.75);c=g*(.58+.48*ht)*(.84+.26*t)*(1.-.16*sd);}}}C=c*(.84+.34*n);Z=top;R=.5;'],
  dirt: [5, 1.1, 1, 1, .24, 0.95, 'float n=fb(u,5.,31.,6),m=fb(u,18.,41.,4),g=fb(u,240.,7.,2);vec4 p=W(u,34.,8.,.95),q=W(u,90.,12.,.95),c=W(u+(vec2(fb(u,12.,50.,3),fb(u,12.,55.,3))-.5)*.05,11.,18.,1.);float st=S(.36,.24,p.x)*step(.8,p.z),s2=S(.4,.25,q.x)*step(.7,q.z),cr=S(.035,.008,c.y)*S(.56,.68,fb(u,4.,71.,3));C=vec3(.64+.32*n)*(.84+.3*m)*(.9+.2*g);C=mix(C,C*vec3(.9,.84,.78),S(.5,.7,m));C=mix(C,vec3(.78,.74,.68)*(.75+.5*p.w),st*.75);C=mix(C,vec3(.85,.8,.74)*(.6+.6*q.w),s2*.55);C*=1.-.5*cr;Z=.3+n*.35+m*.16+g*.06+st*.25*(1.-p.x)+s2*.1-cr*.2;R=.5-.05*st;'],
  sand: [5, 1.7, 1, 1, .12, 0.86, 'float n=fb(u,4.,41.,4),m=fb(u,9.,47.,3),g=fb(u,300.,42.,2);float w=u.y*16.+(n-.5)*3.2+(m-.5)*1.1,s=fract(w),r=S(0.,.68,s)*S(1.,.7,s),am=S(.25,.6,fb(u,5.,81.,3));C=vec3(.9+.12*n)*(.9+.2*g)*(1.-.16*(1.-r)*am);C*=mix(vec3(1.),vec3(1.02,.99,.94),m);C*=1.-.3*step(.93,H(floor(u*512.),512.,9.));Z=.3+r*.42*am+n*.2+g*.06;R=.5;'],
  rock: [5, 1.9, 1, 1, .24, 0.97, 'vec2 w=u+(vec2(fb(u,5.,51.,5),fb(u,5.,57.,5))-.5)*.22;vec4 a=W(w,4.,52.,.88),b=W(w+.17,11.,58.,.88);float n=fb(u,6.,61.,6),f=fb(u,40.,67.,4),st=fb(vec2(w.y,w.x*.0),12.,69.,3);float tk=.008+.035*fb(u,8.,83.,3),c1=S(tk,tk*.25,a.y),c2=S(tk*1.2,tk*.3,b.y)*.6,rg=1.-abs(fb(w,9.,87.,5)-.5)*2.;C=vec3(.52+.42*n)*(.78+.4*f);C*=.88+.24*a.z;C*=.94+.14*b.z;C=mix(C,C*vec3(1.1,1.,.86),S(.45,.75,st));C*=1.-.55*c1;C*=1.-.35*c2;float li=S(.66,.78,fb(u,15.,77.,4));C=mix(C,vec3(.78,.8,.66),li*.35);C*=.8+.26*rg;Z=.14+.24*a.z+.14*b.z+n*.25+f*.14+rg*.22-c1*.25-c2*.13;R=.5-.03*f;'],
  snow: [5, 2.4, 1, 1, .06, 0.88, 'float n=fb(u,5.,61.,5),m=fb(u,26.,66.,4),g=fb(u,300.,69.,2);C=vec3(.96,.975,1.)*(.93+.07*n)*(.97+.05*g);Z=n*.62+m*.3+g*.05;R=.47-.25*step(.992,H(floor(u*600.),600.,3.));'],
  tiles: [2, .55, 2, 4, .1, 0.86, 'vec2 g=u*4.,i=floor(g),q=fract(g)-.5;float k=H(i,4.,8.),k2=H(i,4.,9.),n=fb(u,8.,12.,5),s=fb(u,120.,14.,3);float d=box(q+(vec2(N(u*50.,50.,2.),N(u*50.,50.,3.))-.5)*.006,vec2(.486),.02),f=S(.004,-.004,d);C=vec3(.87+.13*k)*(.93+.14*n)*(.95+.1*s);C*=mix(vec3(1.),vec3(1.02,1.,.96),k2);C*=1.-.1*S(-.06,0.,d);vec4 p=W(u,64.,6.,.9);C*=1.-.25*S(.22,.08,p.x)*step(.8,p.z);C=mix(vec3(.46,.45,.43)*(.8+.4*s),C,f);Z=mix(.15+s*.1,.8+n*.06+s*.04-S(-.03,0.,d)*.2+(k-.5)*.05,f);R=mix(.55,.45+.06*n,f);'],
  stripes: [4, .25, 0, 1, .12, 0.92, 'float e=abs(fract((u.x+u.y)*4.)-.5),f=S(.2485,.2515,e),n=fb(u,7.,3.,5),w=S(.68,.78,fb(u,38.,5.,4)*.7+n*.35);f=1.-f;C=mix(vec3(.17),vec3(1.06),f);C*=.9+.14*n;C=mix(C,vec3(.52,.5,.47)*(.8+.4*n),w*.85);A=1.-w*.85;Z=.6-w*.3+n*.05;R=.42+.14*w;'],
  checker: [4, .2, 0, 1, .07, 0.92, 'vec2 g=u*4.,q=fract(g),i=floor(g);float n=fb(u,7.,3.,5),e=.5-max(abs(q.x-.5),abs(q.y-.5)),f=mod(i.x+i.y,2.),w=S(.66,.8,fb(u,44.,5.,4)*.7+n*.35);C=mix(vec3(.1),vec3(1.05),f);C*=.94+.1*n;C=mix(C,C*.8+.07,w*.8);C*=1.-.18*S(.006,.002,e);Z=.6-S(.006,.002,e)*.25-w*.1;R=.44+.1*w;'],
  gravel: [3, 2, 1, 1, .2, 1.05, 'vec2 w=u+(vec2(N(u*50.,50.,2.),N(u*50.,50.,3.))-.5)*.01;vec4 a=W(w,40.,90.,.95),b=W(w+.31,78.,95.,.95);float n=fb(u,90.,97.,4),f=S(.0,.3,a.y),g=S(0.,.26,b.y);bool t=a.z>.32&&a.y>.03;vec4 k=t?a:b;float d=t?f:g*.72;vec3 c=mix(vec3(.62,.6,.58),vec3(1.05,1.03,.98),k.w);c=mix(c,vec3(.95,.8,.66),step(.82,k.z)*.7);c=mix(c,vec3(.5,.53,.57),step(.9,k.w)*.8);C=c*(.34+.66*S(0.,.5,d))*(.82+.36*n);Z=t?.45+.5*sqrt(f)*(.7+.3*a.z):.1+.36*sqrt(g);R=.5-.05*k.z;'],
  cobble: [3, 2.2, 0, 1, .2, 1.14, 'float r=floor(u.y*16.),o=H(vec2(r,0.),4096.,2.);float x=u.x*14.+o;vec2 I=vec2(mod(floor(x),14.),r);float k=H(I,4096.,4.),k2=H(I,4096.,5.),n=fb(u,30.,8.,5),g=fb(u,160.,18.,2);vec2 q=vec2((fract(x)-.5)*.2143,(fract(u.y*16.)-.5)*.1875)+(vec2(k,k2)-.5)*.012;float d=box(q+(vec2(N(u*40.,40.,2.),N(u*40.,40.,3.))-.5)*.016,vec2(.0935,.08),.034),f=S(.003,-.005,d),dm=S(.0,-.07,d);vec3 c=mix(vec3(.66,.67,.7),vec3(1.04,1.,.95),k);c*=.78+.4*n;c*=.92+.16*g;c*=.74+.3*dm;C=mix(vec3(.4,.37,.31)*(.7+.6*g),c,f);A=mix(.25,1.,f);Z=mix(.08+g*.1,.34+.5*pow(dm,.55)+n*.1+(k2-.5)*.1,f);R=mix(.53,.43-.05*dm,f);'],
  plaster: [3, .6, 1, 1, .14, 0.83, 'float n=fb(u+vec2(fb(u,5.,2.,3)*.1,0.),9.,31.,6),m=fb(u,40.,37.,4),g=fb(u,200.,39.,2),r=abs(fb(u,12.,43.,4)-.5)*2.;C=vec3(.93+.07*n)*(.97+.05*g);C*=1.-.05*S(.2,0.,r);Z=.4+n*.35+m*.24+g*.05+S(.14,0.,r)*.14;R=.5;'],
  marble: [3, .05, 0, 1, .03, 0.86, 'vec2 w=u+(vec2(fb(u,3.,11.,6),fb(u,3.,17.,6))-.5)*.5;float a=abs(fb(w,4.,21.,5)-.5)*2.,b=abs(fb(w+.3,9.,27.,5)-.5)*2.,n=fb(w,5.,33.,5);C=vec3(.95+.09*n);C=mix(C,vec3(.46,.47,.5),pow(S(.14,0.,a),2.)*.75);C=mix(C,vec3(.6,.58,.56),S(.07,0.,b)*.35);C*=mix(vec3(1.),vec3(.9,.91,.93),S(.35,.7,n));Z=.5;R=.11+.05*n;'],
  rust: [3, .8, 0, 1, .2, 1, 'float n=fb(u,5.,71.,6),m=fb(u,16.,77.,5),g=fb(u,140.,79.,3),w=n*.62+m*.38,f=S(.47,.505,w),e=S(.06,0.,abs(w-.487));vec3 r=mix(vec3(.3,.17,.11),vec3(.62,.34,.18),S(.3,.75,m*.6+g*.4));r=mix(r,vec3(.22,.14,.11),S(.6,.8,g)*.6);r*=.8+.4*g;vec3 c=vec3(.92+.1*g)*(1.-.18*S(.3,.47,w));c=mix(c,c*vec3(.88,.72,.58),S(.36,.48,w)*.6);C=mix(c,r,f);A=1.-f;C*=1.-.2*e*f;Z=mix(.66,.38+g*.24+m*.12,f)+e*.08*(1.-f);R=mix(.46,.66,f);'],
  corrugated: [2, 2.1, 0, 1, .2, 0.9, 'float s=sin(u.x*6.28318*16.),n=fb(u,6.,3.,5),st=nx(u,vec2(64.,3.),7.)*.6+nx(u,vec2(180.,5.),8.)*.4,g=fb(u,160.,9.,2);C=vec3(.9+.12*n)*(.84+.16*(s*.5+.5))*(.93+.1*st);float ru=S(.66,.84,st*.55+n*.5);C=mix(C,vec3(.5,.27,.14)*(.7+.6*g),ru*.7);A=1.-ru*.7;vec2 q=vec2(fract(u.x*4.)-.5,fract(u.y*2.)-.04);float sc=length(q*vec2(.5,1.));C*=1.-.4*S(.02,.014,abs(sc-.016));Z=.5+.34*s+S(.02,.01,sc)*.16;R=.46+.18*ru+.05*n;'],
  roof: [2, 2, 0, 1, .2, 1, 'float r=floor(u.y*12.),y=fract(u.y*12.),x=u.x*8.+mod(r,2.)*.5+(H(vec2(r,0.),4096.,3.)-.5)*.16;vec2 I=vec2(mod(floor(x),8.),r);float fx=fract(x)-.5,k=H(I,4096.,4.),k2=H(I,4096.,6.),n=fb(u,60.,8.,4),g=fb(u,260.,18.,2);float low=.02+k2*.07+.02*(N(u*60.,60.,5.)-.5),gp=S(.49,.475,abs(fx)+(N(u*80.,80.,7.)-.5)*.01),ed=S(low,low+.05,y);C=mix(vec3(.74,.73,.74),vec3(1.06,1.03,1.),k)*(.78+.4*g)*(.88+.24*n);C*=.66+.34*S(1.02,.72,y);C*=mix(.4,1.,min(gp,ed));C*=1.-.12*S(.3,.0,y-low);Z=.15+(1.-y)*.55*min(gp,ed)+k*.07+g*.1;R=.52;'],
  brushed: [2, .12, 1, 1, .06, 0.83, 'float a=nx(u,vec2(6.,900.),3.),b=nx(u,vec2(24.,500.),4.),c=nx(u,vec2(3.,200.),5.),n=fb(u,5.,6.,4);float l=a*.45+b*.35+c*.2;C=vec3(.8+.24*l)*(.95+.1*n);Z=l;R=.42+.16*l+.06*n;'],
  carbon: [.3, .22, 0, 1, 0, 1, 'vec2 g=u*12.,i=floor(g),q=fract(g);float o=mod(i.x+i.y,4.);bool w=o<2.;float t=w?q.y:q.x,l=w?q.x:q.y,fi=w?nx(u,vec2(12.,300.),2.):nx(u,vec2(300.,12.),3.),d=sin(t*3.1416);C=vec3(w?.66:.36)*(.72+.4*fi)*(.55+.45*d);Z=.3+.6*d+.05*fi;R=w?.34:.42;'],
  leather: [1, .5, 1, 1, .1, 1, 'vec2 w=u+(vec2(fb(u,20.,2.,3),fb(u,20.,5.,3))-.5)*.03;vec4 a=W(w,64.,12.,.95);float n=fb(u,6.,21.,5),f=S(0.,.22,a.y),cr=S(.05,.0,abs(fb(w,7.,31.,4)-.5));C=vec3(.86+.14*n)*(.62+.38*f)*(.92+.14*a.z);C*=1.-.18*cr;Z=.3+.45*sqrt(f)+.08*a.z-.16*cr;R=.36+.12*(1.-f)+.06*n;'],
  fabric: [.6, .9, 0, 1, .05, 1, 'vec2 g=u*48.,i=floor(g),q=fract(g);float o=mod(i.x+i.y,2.);float t=o<.5?q.y:q.x,l=o<.5?q.x:q.y,k=H(vec2(o<.5?i.y:i.x,o),4096.,4.),d=sin(t*3.1416)*(.6+.4*sin(l*3.1416)),n=fb(u,90.,6.,3);C=vec3(.9+.14*k)*(.5+.5*d)*(.85+.3*n);Z=.2+.6*d+.15*n;R=.52;'],
  ice: [5, .35, 1, 1, .1, 0.85, 'vec2 w=u+(vec2(fb(u,6.,51.,4),fb(u,6.,57.,4))-.5)*.12;vec4 a=W(w,5.,52.,1.),b=W(w+.2,13.,58.,1.);float n=fb(u,5.,61.,5),c1=S(.03,.0,a.y),c2=S(.03,0.,b.y)*step(.45,a.w),h=S(.14,0.,a.y)*.35;C=mix(vec3(.66,.82,.94),vec3(.97,1.,1.02),n);C+=c1*.3+c2*.16+h*.2;vec4 p=W(u,60.,62.,.9);C+=S(.16,.06,p.x)*step(.85,p.z)*.14;Z=.5+n*.16-c1*.3-c2*.12;R=.13+.22*c1+.1*c2+.16*S(.5,.8,fb(u,9.,80.,4));'],
  paint: [4, .9, 1, 1, .1, 1, 'vec4 a=W(u,150.,3.,.95);float n=fb(u,6.,20.,5),e=S(.02,.2,a.y),c=S(.56,.7,fb(u,26.,5.,4)*.6+n*.3+(1.-e)*.07*a.z+a.z*.06);C=vec3(.98-.1*n);C=mix(C,vec3(.27,.275,.28)*(.8+.5*a.w*e),c*.9);A=1.-c*.9;Z=.3+e*.25*(.5+.5*a.z)+.16*(1.-c)+n*.1;R=.47+.06*c;'],
  ripple: [14, 9, 0, 1, 0, 1, 'vec2 w=u+(vec2(fb(u,4.,2.,3),fb(u,4.,7.,3))-.5)*.12;C=vec3(1);Z=fb(w,6.,71.,3)*.62+fb(w+.3,17.,75.,3)*.3+fb(u,44.,78.,2)*.08;'],
};
export const TILE = Object.fromEntries(Object.entries(T).map(([k, t]) => [k, t[0]]));
export const isSurface = n => !!T[n];

let gl = null; const made = {}, quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), eye = new THREE.Camera(), VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const target = (srgb, mip = true) => { const r = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter, magFilter: mip ? THREE.LinearFilter : THREE.NearestFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: mip ? 8 : 1, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace }); return r; };
let raw = null; const bump = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: VS, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, fragmentShader: `varying vec2 v;uniform sampler2D t;uniform float k;float h(ivec2 p){p=(p+${SIZE})%${SIZE};vec4 c=texelFetch(t,p,0);return (floor(c.r*255.+.5)*256.+floor(c.g*255.+.5))/65535.;}
  void main(){ivec2 p=ivec2(gl_FragCoord.xy);float a=h(p+ivec2(-1,0))-h(p+ivec2(1,0)),b=h(p+ivec2(0,-1))-h(p+ivec2(0,1)),c=h(p+ivec2(-1,-1))-h(p+ivec2(1,1)),d=h(p+ivec2(1,-1))-h(p+ivec2(-1,1));vec3 n=normalize(vec3((a*2.+(c-d))*.25*k,(b*2.+(c+d))*.25*k,1.));gl_FragColor=vec4(n*.5+.5,texelFetch(t,p,0).b);}` });
function bake(name) {
  const t = T[name], m = made[name], r = gl, old = r.getRenderTarget(), ac = r.autoClear, sh = r.shadowMap.autoUpdate, xr = r.xr.enabled; raw ||= target(false, false);
  const q = new THREE.ShaderMaterial({ uniforms: { part: { value: 0 } }, vertexShader: VS, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, fragmentShader: COMMON + `void main(){vec2 u=v;${t[6]}C=pow(max(C*${t[5].toFixed(4)},0.),vec3(2.2));float z9=clamp(Z,0.,1.)*65535.;gl_FragColor=part<.5?vec4(min(C,1.),A):vec4(floor(z9/256.)/255.,mod(floor(z9),256.)/255.,clamp(R,0.,1.),1.);}` });
  quad.frustumCulled = false; r.autoClear = false; r.shadowMap.autoUpdate = false; r.xr.enabled = false;
  quad.material = q; r.setRenderTarget(m.a); r.render(quad, eye); q.uniforms.part.value = 1; r.setRenderTarget(raw); r.render(quad, eye); quad.material = bump; bump.uniforms.t.value = raw.texture; bump.uniforms.k.value = t[1] * .02 * SIZE / t[0]; r.setRenderTarget(m.b); r.render(quad, eye);
  r.setRenderTarget(old); r.autoClear = ac; r.shadowMap.autoUpdate = sh; r.xr.enabled = xr; q.dispose(); m.done = true;
}
export function drawOn(renderer) { if (gl === renderer) return; gl = renderer; for (const n in made) bake(n); gl.domElement.addEventListener('webglcontextrestored', () => { if (gl === renderer) setTimeout(() => { for (const n in made) bake(n); }, 0); }); }
export function textures(name) {
  if (!T[name]) return {}; if (!made[name]) { made[name] = { a: target(true), b: target(false) }; if (gl) bake(name); } const m = made[name]; return { map: m.a.texture, normalMap: m.b.texture };
}

// ---------- what every surface does on top of its texture ----------
// Hides the repeat, adds big slow stains, and gets wet, puddled or snowed on.
let low = false; // Low graphics leaves out the parts that take the most work
export const plainly = (v, scene) => { if (low === v) return; low = v; scene?.traverse(m => { for (const k of [].concat(m.material || [])) if (k.userData?.surf) k.needsUpdate = true; }); };
export const AIR = { value: new THREE.Vector4(0, 0, 0, 0) }; // time, how hard it rains, how frozen the puddles are, how hard it blows
export const LEAF = { value: new THREE.Vector4(1, 1, 1, 0) }; // what the season does to leaves and grass: a colour and how much of it
export function season(clim, t) { // leaves turn in the fall, grass goes dull in winter
  const d = clim.yearDay(t), S = (a, b) => { const x = Math.min(1, Math.max(0, (d - a) / (b - a))); return x * x * (3 - 2 * x); }; if (clim.still) { LEAF.value.w = 0; return; } const fall = S(255, 290), bare = S(315, 345), back = d < 200 ? 1 - S(48, 74) : 0, w = Math.max(bare, back); LEAF.value.set(.95 - .35 * w, .5 - .04 * w, .16 + .16 * w, Math.max(fall, w));
}
const PARS = `uniform vec4 sfA;uniform vec4 sfW;uniform vec4 sfR;uniform vec4 sfAir;uniform float sfG;uniform vec4 sfLeaf;
float sfH(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float sfV(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sfH(i),sfH(i+vec2(1,0)),f.x),mix(sfH(i+vec2(0,1)),sfH(i+vec2(1,1)),f.x),f.y);}
float sfTrk=0.;vec2 sfO,sfP,sfX,sfY,sfF=vec2(1);float sfM=0.;vec4 sfN;float sfPud=0.,sfSnow=0.,sfWet=0.,sfDry=0.;
vec4 sfT(sampler2D t,vec2 u){
#ifdef SF_LOW
return texture2D(t,u,MIPB);
#endif
if(sfA.x<.5)return texture2D(t,u,MIPB);vec4 a=textureGrad(t,u*sfF+sfO,sfX,sfY);return sfM>0.001?mix(a,textureGrad(t,u+sfP,sfX,sfY),sfM):a;}
void sfSet(vec2 u){
#ifdef SF_LOW
return;
#endif
sfX=dFdx(u);sfY=dFdy(u);sfO=sfP=vec2(0);
  if(sfA.x>1.5){vec2 c=floor(u*sfA.y);if(sfA.y<1.5){sfF=vec2(sfH(c+3.)>.5?1.:-1.,sfH(c+7.)>.5?1.:-1.);sfX*=sfF;sfY*=sfF;}else sfO=floor(vec2(sfH(c),sfH(c+19.))*sfA.y)/sfA.y;}
  else if(sfA.x>.5){float k=sfV(u*.9+sfV(u*3.1)*.35)*7.,f=fract(k),i=floor(k);sfO=sin(vec2(3.,7.)*i)*.5;sfP=sin(vec2(3.,7.)*(i+1.))*.5;sfM=max(f,.0011);}}
vec3 sfRing(vec2 p,float t){vec3 o=vec3(0);for(int k=0;k<2;k++){vec2 q=p*(k==0?2.1:3.3)+float(k)*7.3,i=floor(q);float h=sfH(i),a=fract(t*(.9+.5*h)+h*9.);vec2 d=fract(q)-.5-(vec2(sfH(i+5.),sfH(i+9.))-.5)*.4;float l=length(d),w=sin((l-a*.42)*60.)*smoothstep(.05,0.,abs(l-a*.42))*(1.-a);o.xy+=d/max(l,.01)*w;}return o;}
`;
const MAP = `
#ifdef USE_MAP
{ vec2 u=vMapUv,w=u*sfA.w;sfSet(u);vec4 s;if(sfM>0.){vec4 a=textureGrad(map,u+sfO,sfX,sfY),b=textureGrad(map,u+sfP,sfX,sfY);sfM=smoothstep(.3,.7,sfM-.35*dot(a.rgb-b.rgb,vec3(1.)));s=mix(a,b,sfM);}else s=sfT(map,u);sfN=sfT(normalMap,u);
  
#ifdef SF_LOW
float b1=sfV(w*.06+3.),b2=b1,g=b1;
#else
float b1=sfV(w*.045+3.),b2=sfV(w*.17+9.),b3=sfV(w*.7+5.),g=b1*.5+b2*.32+b3*.18;
#endif

  vec3 tint=diffuseColor.rgb;if(sfG>0.)tint*=mix(vec3(1.02,1.,1.),vec3(1.4,1.1,.8),smoothstep(.35,.75,b1*.55+b2*.45)*sfG);
  if(sfG>0.)tint=mix(tint,dot(tint,vec3(.3,.6,.1))*vec3(1.5,1.05,.5),sfLeaf.w*.62*sfG);diffuseColor.rgb=s.rgb*mix(vec3(1.),tint,s.a)*(1.+(g-.5)*2.*sfA.z);sfDry=1.-s.a;
  float up=clamp(normalize(transformNormalByInverseViewMatrix(normalize(vNormal),viewMatrix)).y,0.,1.);if(!gl_FrontFacing)up=0.;
  if(sfR.x>0.){ float W=sfR.x,x=w.x-.922-W,y=w.y,e=W-abs(x),n=sfV(vec2(x*1.3,y*.4)),f=
#ifdef SF_LOW
n;
#else
sfV(vec2(x*7.,y*3.));
#endif

    if(sfR.y<1.5){ float L=2.*W/max(1.,floor(2.*W/3.5+.5)),l=(fract((x+W)/L)-.5)*L,c=abs(l)-.82,k=exp(-c*c/.12)*(.55+.6*n);sfTrk=.3+.62*exp(-c*c/.14)*(.7+.5*n);
      diffuseColor.rgb*=1.-.17*k;sfN.a-=.07*k;
#ifndef SF_LOW
diffuseColor.rgb*=1.-.13*exp(-l*l/.1)*sfV(vec2(3.,y*.08))*(.5+f*.7);
#endif

      float d=smoothstep(.95,.05,e+(n-.5)*.7)*(.35+.65*f);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.17,.125)*(.7+.6*f),d*.5);

#ifndef SF_LOW
      vec2 q=vec2(x,y)*.34;q+=(vec2(sfV(q*2.1),sfV(q*2.1+9.))-.5)*.34+(vec2(sfV(w*3.1),sfV(w*3.1+9.))-.5)*.05;vec2 i=floor(q),fr=fract(q),mg=vec2(0),mr=vec2(0);float m=9.,cr=9.;
      for(int a=-1;a<=1;a++)for(int o=-1;o<=1;o++){vec2 z=vec2(float(o),float(a)),r=z+vec2(sfH(i+z),sfH(i+z+31.))-fr;float t=dot(r,r);if(t<m){m=t;mr=r;mg=z;}}
      for(int a=-1;a<=1;a++)for(int o=-1;o<=1;o++){vec2 z=mg+vec2(float(o),float(a)),r=z+vec2(sfH(i+z),sfH(i+z+31.))-fr,t=r-mr;if(dot(t,t)>.0001)cr=min(cr,dot(.5*(mr+r),normalize(t)));}
      float px=fwidth(w.x)+fwidth(w.y),on=smoothstep(.56,.68,sfV(vec2(x*.12+5.,y*.045)))*sfR.z,tr=(1.-smoothstep(.0015+.003*f,.005+.005*f+px*.3,cr))*on/(1.+px*9.);diffuseColor.rgb*=1.-.62*tr;sfN.a-=.08*tr;
      vec2 pc=vec2(floor((x+W)/L),floor(y/9.)),pq=vec2(fract((x+W)/L),fract(y/9.));if(sfH(pc+2.)>.9){float z=1.5+2.5*sfH(pc+4.);vec2 a=abs(pq-vec2(.5,.5))*vec2(L,9.)-vec2(L*.36,z);float t=max(a.x,a.y)+(f-.5)*.04;diffuseColor.rgb*=1.-(.2*smoothstep(.02,-.02,t)+.3*smoothstep(.045,0.,abs(t)))*sfR.z;}
#endif
    } else if(sfR.y<2.5){ float c=abs(abs(x)-.85),k=smoothstep(.55,.1,c+(n-.5)*.35);diffuseColor.rgb*=1.-.2*k;sfN.a-=.03*k;float d=smoothstep(1.1,.1,e+(f-.5)*.8);diffuseColor.rgb*=1.+.16*d+.1*smoothstep(.5,.1,abs(x)+(n-.5)*.4); } }
  if(sfR.y>8.)sfTrk=.93;sfWet=sfW.x*mix(.5,1.,up);if(sfW.x>0.||sfW.w>0.){ float lum=dot(s.rgb,vec3(.33)),z=sfV(w*.21+17.)*.62+sfV(w*.83+2.)*.38;sfPud=smoothstep(.0,.07,z-(1.02-sfW.w*.5)-(1.-sfW.z)*.34-lum*.05)*smoothstep(.93,.985,up);diffuseColor.rgb*=1.-.45*sfWet*(1.-.25*sfPud);diffuseColor.rgb*=1.-.3*sfPud;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5,.58,.64)*(.8+.4*z),sfPud*sfAir.z*.55); }
  if(sfG>0.&&sfAir.w>0.){vec2 q=w*.06-vec2(.9,.55)*sfAir.x*(.25+sfAir.w*.9);diffuseColor.rgb*=1.+(sfV(q)*.65+sfV(q*2.7)*.35-.5)*sfAir.w*.42;}
  if(sfW.y>0.){ float z=sfV(w*.5)*.45+sfV(w*2.3+4.)*.35+sfV(w*9.)*.2;sfSnow=smoothstep(0.,.16,sfW.y*(1.35-sfTrk)*smoothstep(.45,.85,up)-z*.95);if(sfTrk>0.)sfSnow*=.86;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.89,.93)*(.93+.1*z),sfSnow); }
}
#endif
`, ROUGH = `
float roughnessFactor=roughness;
#ifdef USE_MAP
roughnessFactor=clamp(roughness*sfN.a*2.,.035,1.);{float l=min(length(sfN.xyz*2.-1.),1.);roughnessFactor=min(1.,sqrt(roughnessFactor*roughnessFactor+max(0.,.992-l)*1.1));}roughnessFactor=mix(roughnessFactor,min(roughnessFactor,.34),sfWet*.85);roughnessFactor=mix(roughnessFactor,mix(.045,.14,sfAir.z),sfPud);roughnessFactor=mix(roughnessFactor,.82,sfSnow);
#endif
`, NORM = `
#ifdef USE_NORMALMAP_TANGENTSPACE
{ vec3 mapN=sfN.xyz*2.-1.;mapN.xy*=sfF*normalScale*(1.-.35*sfWet)*(1.-.98*sfPud)*(1.-.6*sfSnow);if(sfPud>.01&&sfAir.y*(1.-sfAir.z)>0.)mapN.xy+=sfRing(vMapUv*sfA.w,sfAir.x).xy*.28*sfPud*sfAir.y;normal=normalize(tbn*mapN); }
#endif
`;
export function soakAll(root, wet, white, pool) { root?.traverse(m => { for (const k of [].concat(m.material || [])) { const w = k.userData?.surf?.sfW.value; if (w) { w.x = wet; w.y = white; w.w = pool; } } }); }
export function dress(m, name, { road = null, macro = null, grassy = name === 'grass' ? 1 : 0, puddles = grassy || name === 'sand' || name === 'gravel' ? .35 : name === 'dirt' ? .75 : 1 } = {}) {
  const t = T[name]; if (!t) return m; const u = m.userData.surf = { sfA: { value: new THREE.Vector4(t[2], t[3], macro ?? t[4], t[0]) }, sfW: { value: new THREE.Vector4(0, 0, puddles, 0) }, sfR: { value: new THREE.Vector4(...(road || [0, 0, 0]), 0) }, sfG: { value: grassy }, sfAir: AIR, sfLeaf: LEAF };
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (low ? '#define SF_LOW\n' : '') + PARS).replace('#include <map_fragment>', MAP).replace('#include <roughnessmap_fragment>', ROUGH).replace('#include <normal_fragment_maps>', NORM).replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*(1.-.9*sfDry)*(1.-sfSnow);'); };
  m.customProgramCacheKey = () => low ? 'surface low' : 'surface'; const how = { road, macro, grassy, puddles }; m.clone = function () { const k = new this.constructor().copy(this); dress(k, name, how); k.userData.surf.sfW.value.copy(u.sfW.value); return k; }; return m;
}

// ---------- hills: grass on the flat, rock on the steep parts, and something else up high ----------
export function hillMaterial(o) {
  const hsl = new THREE.Color(o.color).getHSL({}), base = hsl.s < .14 || hsl.l > .82 ? hsl.l > .6 ? 'snow' : 'gravel' : hsl.h > .17 && hsl.h < .5 ? 'grass' : hsl.l > .55 ? 'sand' : 'dirt', green = base === 'grass' ? 1 : 0, g = textures(base), r = textures('rock'), c = k => new THREE.Color(k), u = { hG: { value: c(o.color).multiplyScalar(1.28) }, hR: { value: c(o.rock).multiplyScalar(1.28) }, hT: { value: c(o.top).multiplyScalar(1.15) }, hHi: { value: Math.max(12, o.hills * 1.3) }, rM: { value: r.map }, rN: { value: r.normalMap }, sfA: { value: new THREE.Vector4(1, 1, .3, 5) }, sfW: { value: new THREE.Vector4(0, 0, .6, 0) }, sfR: { value: new THREE.Vector4() }, sfG: { value: green }, sfAir: AIR, sfLeaf: LEAF };
  const m = new THREE.MeshStandardMaterial({ map: g.map, normalMap: g.normalMap, roughness: .96, side: THREE.DoubleSide }); m.userData.surf = u; m.userData.base = base;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 hP,hN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nhP=position;hN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (low ? '#define SF_LOW\n' : '') + PARS + 'varying vec3 hP,hN;uniform vec3 hG,hR,hT;uniform float hHi;uniform sampler2D rM,rN;uniform mat3 normalMatrix;vec3 hB;').replace('#include <map_fragment>', `
{ vec3 N=normalize(hN),p=hP;vec2 w=p.xz;sfSet(w*.2);sfM=smoothstep(.3,.7,sfM);vec4 a=sfT(map,w*.2),an=sfT(normalMap,w*.2);float slope=1.-N.y,b1=sfV(w*.03),b2=sfV(w*.13+7.),b3=sfV(w*.6+3.),n=b2*.5+b3*.5,g=b1*.5+b2*.32+b3*.18;
  float hi=smoothstep(hHi,hHi+5.,p.y+(b2-.5)*7.+b3*2.5)*(slope<.35?1.:.3),lum=dot(a.rgb,vec3(.33));
  float k=smoothstep(-.06,.06,slope-(.13+(n-.5)*.16)-.05+(.35-lum)*.08);vec3 gc=a.rgb*hG*mix(vec3(1.),mix(vec3(1.,1.,.96),vec3(1.38,1.1,.78),smoothstep(.35,.75,b1*.55+b2*.45)),sfG);
  gc=mix(gc,dot(gc,vec3(.3,.6,.1))*vec3(1.5,1.05,.5),sfLeaf.w*.62*sfG);float bare=smoothstep(.07,.15,slope+(b3-.5)*.06)*(1.-k);gc=mix(gc,a.rgb*vec3(.62,.47,.32)*1.1,bare*.55*sfG);gc=mix(gc,vec3(.9)*hT*(.9+.12*b3),hi);hB=vec3(an.xy*2.-1.,0.)*mix(.8,.25,hi);sfN=vec4(0,0,1,.5);
  hB=normalize(N+vec3(hB.x,0.,hB.y));
  if(k>.002){vec3 q=pow(abs(N),vec3(4.));q/=q.x+q.y+q.z;sfM=0.;vec4 c=vec4(0);vec3 m=vec3(0);if(q.x>.02){vec2 u=p.zy*.2;sfSet(u);sfM=smoothstep(.3,.7,sfM);c+=sfT(rM,u)*q.x;vec2 z=sfT(rN,u).xy*2.-1.;m+=vec3(0.,z.y,z.x)*q.x;}if(q.y>.02){vec2 u=p.xz*.2;sfSet(u);sfM=smoothstep(.3,.7,sfM);c+=sfT(rM,u)*q.y;vec2 z=sfT(rN,u).xy*2.-1.;m+=vec3(z.x,0.,z.y)*q.y;}if(q.z>.02){vec2 u=p.xy*.2;sfSet(u);sfM=smoothstep(.3,.7,sfM);c+=sfT(rM,u)*q.z;vec2 z=sfT(rN,u).xy*2.-1.;m+=vec3(z.x,z.y,0.)*q.z;}
    vec3 rc=c.rgb*hR*(.85+.3*b2);rc=mix(rc,vec3(.9)*hT,hi*.7);gc=mix(gc,rc,k);hB=normalize(mix(hB,normalize(N+m),k));}
  diffuseColor.rgb=gc*(1.+(g-.5)*.5);float up=N.y;sfWet=sfW.x*mix(.5,1.,up);diffuseColor.rgb*=1.-.4*sfWet;
  if(sfW.y>0.){float z=sfV(w*.5)*.45+sfV(w*2.3+4.)*.35+sfV(w*9.)*.2;sfSnow=smoothstep(0.,.16,sfW.y*1.35*smoothstep(.5,.85,up)-z*.95);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.89,.93)*(.93+.1*z),sfSnow);hB=normalize(mix(hB,N,sfSnow*.6));}}
`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.5,sfWet*.6);').replace('#include <normal_fragment_maps>', 'normal=normalize(normalMatrix*hB)*faceDirection;');
  }; m.customProgramCacheKey = () => low ? 'hills low' : 'hills'; return m;
}
