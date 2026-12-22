// The desert is one full-screen shader. The dunes are baked once into a tiling height map (BAKE),
// then every pixel walks a ray across it (SCENE). The worm, thumper and figure are distance fields.

export const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

/** World size of one height-map tile. */
export const TILE = 640;

export const BAKE = `#version 300 es
precision highp float;
uniform float uSize;
out vec4 o;
vec2 grad(vec2 i, float per){
  i = mod(i, per);
  uvec2 q = uvec2(i) * uvec2(1597334673u, 3812015801u) + uint(per) * 747796405u;
  uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13;
  float a = float(n) * 6.2831853 / 4294967295.;
  return vec2(cos(a), sin(a));
}
float pn(vec2 p, float per){ // gradient noise that repeats every 'per' cells
  vec2 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6.-15.)+10.);
  return 1.4 * mix(
    mix(dot(grad(i,per),f), dot(grad(i+vec2(1,0),per),f-vec2(1,0)), u.x),
    mix(dot(grad(i+vec2(0,1),per),f-vec2(0,1)), dot(grad(i+vec2(1),per),f-vec2(1)), u.x), u.y);
}
// Cross-section of a real dune: a long climb on the windward side, a sharp crest, a steep slip face.
vec2 dune(float ph, float crest){
  float t = fract(ph);
  if (t < crest) { float s = t/crest; return vec2(.45*s + .55*s*s*(3.-2.*s), 0.); }
  float v = 1. - (t-crest)/(1.-crest);
  return vec2(pow(v, 1.35), smoothstep(0.,.15,1.-v));
}
vec2 height(vec2 u){
  float w1 = pn(u*3.,3.), w2 = pn(u*7.+.3,7.), w3 = pn(u*17.,17.);
  float a1 = mix(.3,1.,smoothstep(-.6,.6,pn(u*4.+.7,4.)));
  vec2 big = dune(u.x*5. + .75*w1 + .3*w2 + .03*w3, .8);
  float a2 = smoothstep(-.35,.6,pn(u*9.+.2,9.));
  vec2 small = dune(u.x*14. + u.y*4. + .7*w2 + .35*w3, .74);
  float h = 15.*a1*big.x + 2.6*a2*small.x*(1.-.85*big.y)*(.35+.65*big.x) + 6.*pn(u*2.,2.) + .25*w3;
  return vec2(h, max(big.y*a1, small.y*a2*.6));
}
void main(){
  vec2 u = gl_FragCoord.xy/uSize; float e = 1./uSize;
  vec2 c = height(u);
  float dx = (height(u+vec2(e,0)).x - height(u-vec2(e,0)).x) / (2.*e*${TILE}.);
  float dz = (height(u+vec2(0,e)).x - height(u-vec2(0,e)).x) / (2.*e*${TILE}.);
  o = vec4(c.x, dx, dz, c.y);
}`;

export const SCENE = (low: boolean) => `#version 300 es
precision highp float;
#define STEPS ${low ? 56 : 110}
#define SHADOW ${low ? 8 : 22}
#define WORM_STEPS ${low ? 34 : 64}
uniform sampler2D uH;
uniform vec2 uRes; uniform float uT;
uniform vec3 uRo; uniform vec3 uLook;      // camera position; yaw, pitch, roll
uniform float uNight, uStorm, uBlack;
uniform vec4 uThump;                       // xyz foot of the thumper, w = planted (0..1)
uniform float uBeat;                       // seconds of thumping, <0 when silent
uniform vec4 uMound;                       // xz of the travelling ridge, direction angle, height
uniform vec4 uWorm;                        // base x, base y, base z, head angle (0 = hidden)
uniform vec2 uWormDir;                     // from the worm toward the camera
uniform vec3 uFig;                         // the lone figure's feet
uniform vec4 uDust[6]; uniform float uDustA[6];
out vec4 o;

const float A = 30., R = 10.5, PERIOD = 1.15;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h3(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x), mix(h1(i+vec2(0,1)),h1(i+vec2(1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
float vn3(vec3 p){ float z=floor(p.z), f=fract(p.z); f=f*f*(3.-2.*f); return mix(vn(p.xy+z*37.17), vn(p.xy+(z+1.)*37.17), f); }
float fbm3(vec3 p){ return .5*vn3(p)+.3*vn3(p*2.1+7.)+.2*vn3(p*4.3+2.); }

// ── Terrain ──
float bulge(vec2 p){
  if (uMound.w < .01) return 0.;
  vec2 d = vec2(cos(uMound.z), sin(uMound.z)), q = p-uMound.xy;
  float al = dot(q,d), la = dot(q, vec2(-d.y,d.x));
  float run = al>0. ? exp(-al*al/45.) : exp(al/75.);
  la += sin(al*.09)*2.*smoothstep(0.,-40.,al);
  return uMound.w*run*(exp(-la*la/26.) - .28*exp(-pow(abs(la)-8.5,2.)/9.));
}
float H(vec2 p){ return textureLod(uH, p/${TILE}., 0.).r + bulge(p); }
float shadow(vec3 p, vec3 l);

// ── The worm: a tube bent round a quarter circle, so it rises, arches and looks down at you ──
vec4 wormSpace(vec3 p){ // distance from the spine, metres behind the mouth, angle round the body, spine angle
  vec3 q = p - uWorm.xyz;
  float d = dot(q.xz,uWormDir), la = dot(q.xz, vec2(-uWormDir.y,uWormDir.x));
  float a = atan(q.y, A-d), rad = length(vec2(A-d,q.y))-A;
  return vec4(length(vec2(rad,la)), (uWorm.w-a)*A, atan(la,rad), a);
}
float wormR(float s, float phi){
  float r = R*(1. - .26*exp(-max(s,0.)/9.) + .1*exp(-max(s,0.)/1.6));
  // Rings wander round the body, and the hide is lumpy, so it reads as an animal and not a pipe.
  float ws = s + .9*sin(phi*3.+s*.11) + .5*sin(phi*7.-s*.2);
  float seg = fract(ws/4.6);
  r += .55*sin(phi*2.+s*.13)*smoothstep(1.,12.,s) + .3*sin(phi*5.-s*.37);
  r += (.2*sin(phi*3.+.6)+.22*abs(sin(phi*11.)))*exp(-max(s,0.)*.5);
  r += .5*smoothstep(0.,.25,seg)*smoothstep(1.,.55,seg) - .25;
  r += .22*sin(phi*9.+floor(ws/4.6)*2.4)*smoothstep(3.,9.,s)*smoothstep(0.,.2,seg)*smoothstep(1.,.8,seg);
  return r;
}
float worm(vec3 p){
  vec4 w = wormSpace(p);
  float r = wormR(w.y,w.z);
  float body = max(w.x-r, -w.y);
  float cav = w.x - r*.9*(1.-smoothstep(0.,20.,w.y)*.8);
  return max(body, -max(cav, w.y-24.))*.62;
}

float cap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa=p-a, ba=b-a; return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r; }
float hammer(){ if(uBeat<0.) return 0.; float t=fract(uBeat/PERIOD); return t<.12 ? 1.-t/.12 : smoothstep(.2,.95,t); }
float thumper(vec3 p){
  p -= uThump.xyz; p.y += (1.-uThump.w)*2.2;
  float rod = cap(p, vec3(0,-.4,0), vec3(0,1.72,0), .035);
  float h = 1.05 + .42*hammer();
  float drum = max(length(p.xz)-.15, abs(p.y-h)-.17)-.015;
  float collar = max(length(p.xz)-.1, abs(p.y-.72)-.05)-.01;
  float top = max(length(p.xz)-.085, abs(p.y-1.72)-.05)-.01;
  vec3 q=p; float an=atan(q.z,q.x), k=6.2831853/3.; an=mod(an+k*.5,k)-k*.5; q.xz=length(p.xz)*vec2(cos(an),sin(an));
  float leg = cap(q, vec3(.06,.7,0), vec3(.52,-.12,0), .022);
  return min(min(min(rod,drum),min(collar,top)),leg);
}
float figure(vec3 p){
  p -= uFig;
  float fl = smoothstep(1.4,.2,p.y);
  p.x += fl*.12*sin(uT*2.6+p.y*4.); 
  float robe = (length(p.xz*vec2(1.,1.35)) - mix(.36,.17,clamp(p.y/1.45,0.,1.)) - .03*sin(atan(p.z,p.x)*7.)*fl);
  robe = max(robe, max(p.y-1.48,-p.y-.4));
  vec3 c=p-vec3(.12,1.32,0.); float k=clamp(c.x/.62,0.,1.); // cloak lifting off the shoulder
  c.y += k*(.42+.1*sin(uT*3.-k*4.)); float cape = max(max(abs(c.y)-.03-.2*k*(1.-k), abs(c.z+.08*sin(k*6.+uT*3.))-.05), max(-c.x,c.x-.62));
  float head = length((p-vec3(0,1.62,0))*vec3(1.1,.9,1.))-.15;
  return min(min(robe,head),cape)*.7;
}
bool ball(vec3 ro, vec3 rd, vec3 c, float r, out float t){
  vec3 q=ro-c; float b=dot(q,rd), k=b*b-dot(q,q)+r*r; if(k<0.) return false; k=sqrt(k); t=max(0.,-b-k); return -b+k>0.;
}

float shadow(vec3 p, vec3 l){
  float s=1., t=.6;
  for(int i=0;i<SHADOW;i++){
    vec3 q=p+l*t; float d=q.y-H(q.xz);
    s=min(s, 9.*d/t+.35); if(s<.01||q.y>26.) break; t+=clamp(d*1.1, .5+t*.09, 14.);
  }
  float tb;
  if(uWorm.w>.02 && ball(p,l,uWorm.xyz+vec3(uWormDir.x,0,uWormDir.y)*A, A+R*1.3, tb)){
    t=tb+.5; for(int i=0;i<14;i++){ float d=worm(p+l*t); s=min(s,5.*d/max(t*.12,1.)+.2); if(s<.01) break; t+=max(d*1.4,1.2); }
  }
  if(uThump.w>.1 && ball(p,l,uThump.xyz+vec3(0,.8,0),1.3,tb)){
    t=tb; for(int i=0;i<12;i++){ float d=thumper(p+l*t); s=min(s,smoothstep(0.,.05,d)); t+=max(d,.05); }
  }
  if(ball(p,l,uFig+vec3(0,.9,0),1.3,tb)){
    t=tb; for(int i=0;i<8;i++){ float d=figure(p+l*t); s=min(s,smoothstep(0.,.1,d)); t+=max(d,.09); }
  }
  return clamp(s,0.,1.);
}

// ── Sky ──
vec3 sunDir(){ return normalize(mix(vec3(.62,.25,.78), vec3(-.75,.36,.45), uNight)); }
float el(vec2 p, vec2 c, vec2 r, float a){ p-=c; p=mat2(cos(a),-sin(a),sin(a),cos(a))*p; return length(p/r)-1.; }
vec3 moon(vec3 rd, vec3 dir, float size, vec3 col, bool mouse, vec3 sky){
  vec3 u=normalize(cross(vec3(0,1,0),dir)), v=cross(dir,u);
  vec2 p=vec2(-dot(rd,u),dot(rd,v))/size; float r=length(p);
  if(dot(rd,dir)<0.) return sky;
  float disc=smoothstep(1.02,.98,r);
  vec3 n=vec3(p,sqrt(max(0.,1.-r*r)));
  float lit=smoothstep(-.15,.7,dot(n,normalize(vec3(.65,.25,.6))));
  float tex=.72+.45*fbm(p*3.2+size*90.);
  if(mouse){ // the second moon carries the shape of the desert mouse, Muad'Dib
    float m=min(el(p,vec2(-.02,-.2),vec2(.36,.27),.25), el(p,vec2(.3,.12),vec2(.18,.14),-.2));
    m=min(m,min(el(p,vec2(.2,.42),vec2(.11,.15),.2), el(p,vec2(.42,.33),vec2(.10,.14),-.35)));
    m=min(m,abs(length(p-vec2(-.42,.1))-.34)*5.-.3+step(-.38,p.x)*9.);
    m=min(m,el(p,vec2(.12,-.45),vec2(.24,.06),0.));
    tex*=mix(.5,1.,smoothstep(-.12,.16,m));
  }
  vec3 c=col*tex*lit;
  sky=mix(sky, sky*.35+c*mix(.42,1.25,uNight), disc*mix(.45,1.,uNight));
  return sky+col*uNight*.12*exp(-max(r-1.,0.)*2.2)*(1.-disc);
}
vec3 skyCol(vec3 rd, bool full){
  float y=max(rd.y,0.); vec3 s=sunDir(); float sd=max(dot(rd,s),0.);
  vec3 day=mix(vec3(.50,.335,.195), vec3(.215,.185,.165), 1.-exp(-y*3.4));
  day+=vec3(1.,.66,.34)*(.30*pow(sd,5.)+.6*pow(sd,48.));
  if(full) day+=vec3(1.,.82,.55)*(smoothstep(.99930,.99985,sd)*4.+.9*pow(sd,700.));
  vec3 night=mix(vec3(.040,.056,.088), vec3(.005,.009,.022), 1.-exp(-y*4.));
  if(full && uNight>.01){
    vec2 g=rd.xy/(1.+abs(rd.z))*330.; vec3 k=h3(floor(g));
    night+=smoothstep(.985,1.,k.x)*smoothstep(.4,0.,length(fract(g)-.5))*k.y*smoothstep(.02,.35,y)*1.1;
  }
  vec3 c=mix(day,night,uNight);
  if(full){
    c=moon(rd,normalize(vec3(-.44,.31,1.)),.062,vec3(.93,.86,.76),false,c);
    c=moon(rd,normalize(vec3(-.255,.20,1.)),.035,vec3(.95,.76,.58),true,c);
  }
  vec3 storm=mix(vec3(.40,.245,.125),vec3(.075,.062,.055),uNight);
  return mix(c, storm*(.75+.5*pow(sd,3.)), uStorm*.72*exp(-y*1.6));
}

// ── Sand ──
vec3 sand(vec3 p, vec3 rd, float t){
  vec4 g=textureLod(uH,p.xz/${TILE}.,0.);
  vec2 dh=g.yz;
  if(uMound.w>.01){ float e=.4,b=bulge(p.xz); dh+=vec2(bulge(p.xz+vec2(e,0))-b, bulge(p.xz+vec2(0,e))-b)/e; }
  float slip=g.w;
  // Wind ripples: bent by noise, asymmetric, gone on slip faces and in the distance.
  float near=exp(-t*.028)*(1.-.85*slip);
  if(near>.02){
    vec2 q=p.xz; float w=2.2*vn(q*.13)+.8*vn(q*.6);
    float ph=q.x*6.2+q.y*1.1+w*3.4, s=sin(ph+.55*sin(ph));
    dh+=vec2(1.,.18)*s*.17*near*(.45+.55*vn(q*.35+9.));
    dh+=(vec2(vn(q*19.),vn(q*19.+40.))-.5)*.13*exp(-t*.1);
  }
  // Each beat of the thumper sends a ring through the sand.
  float ring=0.;
  if(uBeat>=0.){
    vec2 q=p.xz-uThump.xz; float r=length(q);
    for(int k=0;k<3;k++){ float age=mod(uBeat,PERIOD)+float(k)*PERIOD; if(age>uBeat) break;
      float x=r-age*13.; ring+=exp(-x*x*1.1)*exp(-age*1.15)*exp(-r*.03); 
      dh+=q/max(r,.3)*sin(x*3.2)*exp(-x*x*.7)*exp(-age*1.05)*.55; }
  }
  vec3 n=normalize(vec3(-dh.x,1.,-dh.y)), l=sunDir();
  float sh=shadow(p+vec3(0,.06,0),l);
  float grain=.5+.5*mix(.5,h1(floor(p.xz*70.)),exp(-t*.14));
  vec3 alb=mix(vec3(.70,.47,.27),vec3(.80,.60,.39),fbm(p.xz*.045))*(.82+.36*(grain-.5));
  alb=mix(alb,vec3(.55,.30,.16),.35*smoothstep(.55,.75,fbm(p.xz*.018+4.))); // spice in the sand
  float nl=dot(n,l), dif=clamp(nl*1.5+.03,0.,1.);
  vec3 sunC=mix(vec3(1.75,1.20,.70),vec3(.20,.265,.40),uNight)*(1.-.62*uStorm);
  vec3 amb=mix(vec3(.155,.135,.14),vec3(.014,.021,.040),uNight)*(.65+.35*n.y);
  vec3 bounce=mix(vec3(.13,.075,.035),vec3(.01),uNight)*clamp(1.-n.y+.25,0.,1.);
  vec3 c=alb*(sunC*dif*sh+amb+bounce);
  vec3 h=normalize(l-rd);
  c+=sunC*sh*pow(clamp(dot(n,h),0.,1.),36.)*.10;                   // sheen along the crests
  c+=sunC*sh*pow(1.-clamp(dot(n,-rd),0.,1.),5.)*.10;
  // Glitter: every grain is a tiny mirror with its own tilt. A few happen to catch the sun.
  float gl=exp(-t*.030);
  if(gl>.03){
    float sc=exp2(floor(log2(90./max(t*.16,1.))));
    vec3 k=h3(floor(p.xz*sc)); vec3 gn=normalize(n*.9+(k-.5)*1.7);
    c+=sunC*sh*pow(clamp(dot(gn,h),0.,1.),220.)*3.2*gl*step(.55,k.z);
  }
  c+=ring*sunC*.10*(.4+.6*sh);
  // Sand smoking along the ground, thicker over crests.
  float drift=fbm(vec2(p.x*.09-uT*1.5,p.z*.55+.4*sin(p.x*.05)))*fbm(vec2(p.x*.022-uT*.6,p.z*.06));
  c=mix(c,skyCol(normalize(vec3(rd.x,.04,rd.z)),false),clamp(smoothstep(.22,.55,drift)*(.22+.55*uStorm)*smoothstep(2.,30.,t),0.,.8));
  return c;
}

vec3 wormShade(vec3 p, vec3 rd){
  vec2 e=vec2(.06,-.06);
  vec3 n=normalize(e.xyy*worm(p+e.xyy)+e.yyx*worm(p+e.yyx)+e.yxy*worm(p+e.yxy)+e.xxx*worm(p+e.xxx));
  vec4 w=wormSpace(p); vec3 l=sunDir(); float r=wormR(w.y,w.z);
  vec3 sunC=mix(vec3(2.1,1.4,.8),vec3(.34,.41,.54),uNight)*(1.-.35*uStorm);
  vec3 amb=mix(vec3(.17,.14,.125),vec3(.045,.056,.085),uNight);
  if(w.x<r*.93 && w.y<24.8){ // inside the mouth: rings of crystal needles around a black throat
    float dep=1.-w.x/(r*.9);
    float needles=0.;
    for(int k=0;k<3;k++){ float f=float(k), cnt=58.-f*12.; float a=w.z/6.2831853*cnt+f*.37+.35*sin(w.z*5.+f*2.);
      float len=.16+.27*h1(vec2(floor(a),f)), st=f*.19;
      float x=(dep-st)/len; if(x>0.&&x<1.) needles=max(needles,smoothstep(.5*(1.-x),.12*(1.-x),abs(fract(a)-.5))*(1.-f*.24)*(1.-.45*x)); }
    float dark=exp(-dep*dep*7.);
    vec3 gum=vec3(.16,.065,.045)*exp(-dep*5.)*(.5+fbm(vec2(w.z*14.,w.y*2.)));
    float li=.35+.65*clamp(dot(n,l)*.5+.5,0.,1.);
    return (gum+vec3(.74,.60,.42)*needles*dark*(.65+.5*h1(vec2(floor(w.z*9.),2.))))*(amb*1.5+sunC*.42*li);
  }
  float ws=w.y+.9*sin(w.z*3.+w.y*.11)+.5*sin(w.z*7.-w.y*.2), seg=fract(ws/4.6), crev=smoothstep(0.,.16,seg)*smoothstep(1.,.86,seg);
  float tex=fbm(vec2(w.z*5.,w.y*.9)), fine=fbm(vec2(w.z*22.,w.y*3.));
  vec3 alb=mix(vec3(.12,.082,.058),vec3(.36,.255,.17),tex)*(.4+1.1*fine);
  alb=mix(alb,vec3(.72,.53,.34),smoothstep(.35,.95,n.y+.35*tex)*.7);
  float pour=smoothstep(.56,.78,fbm(vec2(w.z*13.,w.y*.12+p.y*.12+uT*2.6)));
  alb=mix(alb,vec3(.80,.60,.40),pour*.65*smoothstep(26.,2.,p.y-uWorm.y));
  float dif=clamp(dot(n,l),0.,1.);
  float rim=pow(1.-clamp(dot(n,-rd),0.,1.),3.);
  return alb*(.35+.65*crev)*(sunC*dif+amb*(.6+.4*n.y)+vec3(.20,.12,.06)*(1.-uNight)*clamp(-n.y,0.,1.))+rim*skyCol(vec3(rd.x,.1,rd.z),false)*.22;
}

void main(){
  vec2 uv=(2.*gl_FragCoord.xy-uRes)/uRes.y;
  float cr=cos(uLook.z), sr=sin(uLook.z); uv=mat2(cr,sr,-sr,cr)*uv;
  float cy=cos(uLook.x), sy=sin(uLook.x), cp=cos(uLook.y), sp=sin(uLook.y);
  vec3 f=vec3(sy*cp,sp,cy*cp), rt=vec3(cy,0,-sy), up=cross(f,rt);
  vec3 rd=normalize(uv.x*rt+uv.y*up+1.75*f), ro=uRo;

  float t=.3, tMax=1100.; bool hit=false; float pt=0.;
  for(int i=0;i<STEPS;i++){
    vec3 p=ro+rd*t;
    if((rd.y>0.&&p.y>30.)||t>tMax) break;
    float d=p.y-H(p.xz);
    if(d<.0012*t){ hit=true; break; }
    pt=t; t+=max(d*(.42+.0012*t),.0011*t);
  }
  if(hit){ for(int i=0;i<5;i++){ float m=.5*(pt+t); vec3 p=ro+rd*m; if(p.y<H(p.xz)) t=m; else pt=m; } }
  else if(rd.y<-.001 && t<tMax) hit=true;
  float d=hit?t:tMax; int id=hit?1:0;

  float tb;
  if(uWorm.w>.02 && ball(ro,rd,uWorm.xyz+vec3(uWormDir.x,0,uWormDir.y)*A,A+R*1.35,tb) && tb<d){
    float q=tb; for(int i=0;i<WORM_STEPS;i++){ float k=worm(ro+rd*q); if(k<.02){ if(q<d){d=q;id=2;} break; } q+=k; if(q>d) break; }
  }
  if(uThump.w>.02 && ball(ro,rd,uThump.xyz+vec3(0,.7,0),1.6,tb) && tb<d){
    float q=tb; for(int i=0;i<44;i++){ float k=thumper(ro+rd*q); if(k<.0012*q){ if(q<d){d=q;id=3;} break; } q+=k; if(q>d||q>tb+3.3) break; }
  }
  if(ball(ro,rd,uFig+vec3(0,.9,0),1.5,tb) && tb<d){
    float q=tb; for(int i=0;i<30;i++){ float k=figure(ro+rd*q); if(k<.0012*q){ if(q<d){d=q;id=4;} break; } q+=k; if(q>d||q>tb+3.1) break; }
  }

  vec3 c, p=ro+rd*d;
  if(id==0) c=skyCol(rd,true);
  else {
    if(id==1) c=sand(p,rd,d);
    else if(id==2) c=wormShade(p,rd);
    else {
      vec2 e=vec2(.004,-.004); vec3 n;
      if(id==3) n=normalize(e.xyy*thumper(p+e.xyy)+e.yyx*thumper(p+e.yyx)+e.yxy*thumper(p+e.yxy)+e.xxx*thumper(p+e.xxx));
      else { e*=4.; n=normalize(e.xyy*figure(p+e.xyy)+e.yyx*figure(p+e.yyx)+e.yxy*figure(p+e.yxy)+e.xxx*figure(p+e.xxx)); }
      vec3 l=sunDir(), sunC=mix(vec3(2.3,1.7,1.05),vec3(.3,.36,.48),uNight), alb=id==3?vec3(.17,.15,.14):vec3(.13,.095,.075);
      c=alb*(sunC*clamp(dot(n,l),0.,1.)+mix(vec3(.36,.32,.3),vec3(.05,.06,.09),uNight));
      if(id==3) c+=sunC*.35*pow(clamp(dot(n,normalize(l-rd)),0.,1.),40.);
    }
    // Haze: thicker toward the sun, in low ground and when the storm comes in.
    float dens=mix(.0019,.0050,uStorm)*mix(1.,.72,uNight);
    float fog=1.-exp(-d*dens*(1.+.9*exp(-max(p.y-4.,0.)*.16)));
    c=mix(c,skyCol(normalize(vec3(rd.x,max(rd.y,.012),rd.z)),false),fog);
  }

  // Dust clouds: soft balls integrated along the ray and broken up with noise.
  for(int i=0;i<6;i++){
    if(uDustA[i]<.01) continue;
    vec3 q=uDust[i].xyz-ro; float r=uDust[i].w, b=dot(q,rd); if(b<0.) continue;
    float d2=dot(q,q)-b*b; if(d2>r*r*4.) continue;
    vec3 m=ro+rd*b-uDust[i].xyz;
    float n=fbm3(m*(2.4/r)+vec3(0,-uT*.9,float(i)*5.+uT*.25));
    float a=uDustA[i]*exp(-d2/(r*r)*1.5)*smoothstep(.16,.62,n+.22*exp(-d2/(r*r)*3.))*smoothstep(-r,r,d-b);
    float li=.62+.55*smoothstep(-r,r,dot(m,sunDir()))+.4*(n-.5);
    c=mix(c,mix(vec3(.56,.375,.215),vec3(.10,.10,.12),uNight)*li*.86*(1.-.25*uStorm),clamp(a,0.,.97));
  }

  c*=1.-uBlack;
  c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
  c=pow(clamp(c,0.,1.),vec3(.4545*1.02));
  c+=(h1(gl_FragCoord.xy+fract(uT)*61.)-.5)/160.;
  o=vec4(c,1.);
}`;
