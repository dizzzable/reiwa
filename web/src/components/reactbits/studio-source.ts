// All effects are self-contained GLSL ES 1.00 fragments in card coordinates.
const shared=`
precision highp float;
uniform vec2 res, pointer;
uniform float time, zoom, gain, soften;
uniform vec3 a,b,c;
uniform sampler2D stamp;
const float pi=3.14159265;
mat2 rot(float d){return mat2(cos(d),sin(d),-sin(d),cos(d));}
float sat(float v){return clamp(v,0.,1.);}
float sq(float v){return v*v;}
float gl(float d,float w){return exp(-abs(d)*w);}
float line(float d,float w){return 1.-smoothstep(.0,w,abs(d));}
float hash(vec2 p){vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fb(vec2 p){float h=0.,w=.52;for(int i=0;i<5;i++){h+=noise(p)*w;p=mat2(1.63,1.21,-1.21,1.63)*p+5.4;w*=.49;}return h;}
vec2 cells(vec2 p,float t){vec2 k=floor(p),r=fract(p);float mn=5.,mn2=5.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){vec2 s=vec2(float(i),float(j));vec2 d=s+.5+.42*sin(t+6.283*vec2(hash(k+s),hash(k+s+8.1)))-r;float v=dot(d,d);mn2=min(mn2,max(mn,v));mn=min(mn,v);}return sqrt(vec2(mn,mn2));}
float stars(vec2 p,float t){vec2 k=floor(p);float r=hash(k);return step(.83,r)*gl(length(fract(p)-vec2(hash(k+3.),hash(k+2.))),16.)*(1.1+.65*sin(2.*t+r*127.));}
float logo(vec2 q){q=q*vec2(1.,-1.)+.5;return texture2D(stamp,clamp(q,0.,1.)).r*step(max(abs(q.x-.5),abs(q.y-.5)),.499);}
vec3 tint(float x){return mix(a*sat(.1+x*1.6),mix(b,c,smoothstep(.72,1.2,x)),smoothstep(.24,.91,x));}
void main(){
vec2 uv=gl_FragCoord.xy/res,p=(uv-.5)*vec2(1.86,1.);
float t=time;
vec2 raw=p;
p=p/zoom+pointer*.069;
float x=p.x,y=p.y;
vec2 q=p-vec2(.365,.035);
float r=length(q),u=atan(q.y,q.x);
vec3 col=a*(.13+.28*uv.x);
float seed=hash(floor(gl_FragCoord.xy));
`
const fx = {
// Materials
  studioLiquidGlass: `float d=y+.23*sin(4.*x+t*.53)+.12*sin(7.*x-t*.7)+x*.32;
float f=sin(d*8.+1.2*sin(x*3.+t*.4));float v=sqrt(abs(f));
col=mix(a,b,.5+.49*sin(4.*d+t*.42+v*3.))*(.45+.45*v);
col+=c*(gl(f,18.)+.45*gl(v-.27,16.)+.2*gl(f-.7,8.));`,
  studioFlutedGlass: `float z=x+.18*y;float rib=fract(z*13.)-.5;
float w=z-.084*asin(rib*1.98);float h=.34*sin(4.*w+t*.51)-y+.17*sin(8.*w-t*.4);
col=mix(a,b,sat(h+.24))*(.85+.9*rib);
col+=c*(gl(h,4.)*.83+.42*gl(rib-.43,35.));`,
  studioLiquidMetal: `float d=1.5*sin(4.*y+3.*x+t*.6)+sin(4.4*x-t*.43)+1.4*fb(3.*p+vec2(0,t*.4));
float n=sin(5.*d+1.6*sin(3.*d+t));col=tint(.26+.61*smoothstep(-.8,1.,n))+.3*c*gl(n+.45,12.);`,
  studioHolographic: `float z=x*.81+y*.52+.32*sin(4.*y+x+t*.47)+.4*sin(t*.4);
vec3 rainbow=.5+.5*cos(z*12.+vec3(.1,2.1,4.2));col=mix(mix(a,b,rainbow.r),c,rainbow.b*.8);
col+=rainbow*.4+vec3(.48*gl(sin(z*4.+.9),6.)+.14*sin(x*260.+y*49.+t));`,
  studioDiamond: `vec2 m=rot(.36)*p*4.5; m.x+=floor(m.y)*.5;vec2 k=floor(m),f=fract(m);float up=step(1.,f.x+f.y);float h=hash(k+up*2.7);float j=.5+.5*cos(h*12.+t*.8+x*3.+y);col=tint(.16+j*.71+.19*abs(f.x-f.y));col+=c*.5*gl(f.x+f.y-1.,55.)*j;`,
  studioPearl: `float d=length(p*vec2(.78,1.2)+vec2(.14*sin(t*.6),.07*cos(t*.7)))+.16*fb(3.*p+t*.15);
float v=cos(d*11.-t*.32+.55*sin(6.*x+t*.3));col=mix(mix(a,b,.55+.42*v),c,.4+.4*cos(16.*d-t*.4))*(.78+.22*sin(x*5.+y*7.+t*.4));col+=.23*vec3(gl(v-.96,7.));`,
  studioCarbon: `vec2 h=rot(.78)*p*34.;vec2 f=fract(h)-.5;float v=mix(f.x,f.y,mod(floor(h.x)+floor(h.y),2.));float l=gl(x-.5*y-.94*sin(.55*t),4.);
col=a*(.24+.61*cos(3.*v))+(b*l*.84+a*.27)*(.36+.6*cos(4.7*v)+.12*cos(44.*v));col+=c*.21*gl(l-.9,7.);`,
  studioBrushedGold: `float z=x-.44*y+.39*sin(t*.46);float v=.5+.27*cos(5.8*z)+.25*sin(8.*z+.9)+.09*sin(21.*z);col=tint(v+.18*(noise(vec2(x*3.,y*480.))-.5))+c*.18*gl(sin(z*4.-.3),7.);`,
// Nature
  studioWater: `vec2 h=p*4.2;h+=.4*sin(h.yx*1.63+t*.74)+.2*cos(h*2.3-t*.49);
vec2 f=cells(h,t*.6);float g=f.y-f.x;
col=mix(a,b,.3+.34*sin(f.x*4.+t*.7)+.17*noise(h));col+=c*(.86*gl(g,13.)+.29*gl(g,4.));`,
  studioOcean: `float h=.24-y;float sun=x-.36-.12*sin(t*.24);
if(h<0.){col=mix(a*.45,c,exp(h*9.));col+=c*gl(length(vec2(sun,h+.05)),14.);}
else{float z=1./(.26+h);vec2 m=vec2(x*5.*z,z*8.+t*.9);float v=fb(m+fb(.52*m-t*.5)*2.);
col=mix(a*.24,b,.89*v*v)+c*gl(sun+.17*(v-.5),6.)*(.25+smoothstep(.5,.71,v)*1.45)+b*gl(v-.69,36.)*.51;}`,
  studioRainGlass: `vec2 s=p*vec2(10.,6.);float drop=0.;vec2 delta=vec2(0.);
for(int i=0;i<2;i++){s.x+=.6;s.y+=hash(vec2(floor(s.x),4.))+t*(.22+.46*hash(vec2(floor(s.x),3.)));vec2 f=fract(s)-.5;f.x+=.16*sin(t+floor(s.y));f.y*=1.62;float d=length(f);float m=line(d,.29);delta+=f*m*1.9;drop+=gl(d-.19,70.)*(.42-f.y*2.)+gl(length(f-vec2(-.07,.08)),29.);s*=1.76;}
vec2 h=p+delta;col=a*.4+drop*b;
for(int j=0;j<14;j++){float k=float(j);vec2 o=vec2(.9*sin(41.*k+t*.21),.34*cos(k*8.));col+=mix(b,c,hash(vec2(k)))*line(length(h-o),.18)*.68;}`,
  studioClouds: `vec2 h=p*2.65-vec2(.17*t,.03*t);
float d=fb(h+vec2(.2*fb(h*3.),0.))-.36*y;float l=fb(h+vec2(.07,.1))-.36*y;
col=mix(a*.68,b,.38-y*.48);col=mix(col,mix(a*.65,c,sat(.65+4.*(d-l)+y)),smoothstep(.38,.57,d));`,
  studioLava: `vec2 h=p*3.+vec2(.09*t,-.1*t);float m=fb(h+vec2(fb(h+t*.19),fb(h*2.-t*.12))*2.);float d=abs(m-.51);col=a*(.3+1.2*fb(h*7.))+b*gl(d,12.)+c*gl(d,55.);`,
  studioInkFlow: `vec2 h=p*2.;vec2 k=vec2(fb(h+t*.13),fb(h+3.-t*.16));float f=fb(h+3.9*k+vec2(t*.06,0.));col=tint(.18+.64*sin(6.7*f-.96)*f+.39*f)+c*gl(f-.54,43.)*.61+b*gl(f-.39,18.)*.56;`,
  studioSandDunes: `float d=3.*(y+.16*sin(3.2*x+t*.37)+.08*cos(4.*x+5.*y+t*.23)+x*.08);float v=fract(d);
col=mix(a*.39,b,smoothstep(.12,1.,v))+.18*c*gl(v-.97,14.)+a*.22*cos(d*2.2);col+=vec3(.04*sin(d*90.));`,
  studioGodRays: `vec2 h=p-vec2(.52,.78);float z=atan(h.x,-h.y);float v=fb(vec2(z*8.+t*.32,t*.11));float w=pow(v,3.)*3.9;
col+=mix(b,c,sat(v*v))*w/(.28+length(h))+.24*b*fb(p*3.+t*.16)+stars(p*32.,t)*.24;`,
// Space
  studioNebula: `float n=fb(3.*p+vec2(.064*t,0.));float h=fb(p*4.+vec2(2.7*n,t*.079));float g=gl(y-.33*x+n-.52,4.);col+=mix(a,b,h)*g*1.35+c*gl(h-.59,16.)*n*g+stars(p*47.,t)+.64*stars(p*24.+t*.08,t);`,
  studioSupernova: `float k=fb(vec2(cos(u),sin(u))*5.+r*2.+t*.36);float d=.115+.03*sin(t*1.6)+.14*k;
col+=a*gl(r-d,3.)+b*gl(r-d,14.)+c*(gl(r-d,66.)+1.6*gl(r,11.)+gl(q.y,100.)*gl(q.x,3.))+b*pow(k,4.)*2.*gl(r,3.)+stars(p*41.,t);`,
  studioWormhole: `float h=1./(.1+r);float f=sin(3.9*h+1.8*t+2.*sin(3.*u+t*.6));float v=sin(15.*u+7.*log(r+.02)+t*.7);
col+=mix(b,c,.5+.5*cos(u*3.+t))*(.86*gl(f,9.)+.52*gl(v,7.)+.22)*smoothstep(.035,.21,r)*gl(r-.25,2.4)+stars(p*36.,t)*.4;`,
  studioSolarFlare: `vec2 m=p-vec2(.68,-.32);float d=length(m)-.56;float h=fb(m*8.+vec2(t*.31,0.));float k=fb(22.*m+vec2(0.,t*.6)+h*3.);
col+=mix(a,b,h)*gl(d,4.)+c*gl(d,54.)+b*gl(d-.21*(k-.32),25.)*k*2.;if(d<0.)col+=a*.5+c*gl(k-.47,25.)*h;`,
  studioPlanetHorizon: `vec2 h=p-vec2(.62,-1.23);float d=length(h)-1.34+.035*sin(t*.4);
float l=gl(x-.27-.3*sin(t*.25),6.);
col*=.24;col+=stars(p*38.,t)*.78+a*gl(d,5.);if(d<0.)col=a*.115+a*fb(vec2(5.*x+t*.13,24.*d))*gl(d,15.);
col+=b*gl(d,23.)+c*(gl(d,133.)+l*gl(d,9.));`,
  studioQuantumField: `for(int i=0;i<16;i++){float k=float(i)/15.;float d=y+.27*sin(x*3.4+t*.6+3.*k)+.13*sin(x*4.3-t*.56+k)-.36*k+.17;col+=mix(b,c,k)*(.48*gl(d,245.)+.046*gl(d,31.));}col+=.39*stars(p*29.,t);`,
  studioSmokeRing: `float n=fb(p*5.+t*.24);float k=fb(rot(t*.25)*p*4.+n*2.);
float d=r-.298+(n-.53)*.21+(k-.52)*.18;
col+=mix(b,c,k)*(.65*gl(d,17.)+.72*gl(d+.023*sin(k*23.+t),59.))+.18*b*n;`,
  studioMeteorShower: `col+=a*fb(p*4.+t*.07)+stars(p*29.,t)+stars(p*58.,t)*.46;
for(int j=0;j<12;j++){float i=float(j);vec2 h=rot(-.49)*p;h.y+=.76*sin(i*7.54);h.x+=mod(t*(.45+.57*hash(vec2(i)))+i*1.67,2.9)-1.62;
col+=mix(b,c,.4)*gl(h.y,290.)*gl(h.x,h.x<0.?122.:5.)+c*gl(length(h),94.);}`,
// Technology
  studioNeuroNoise: `vec2 h=p*4.;float n=0.;for(int i=1;i<=7;i++){float k=float(i);h+=.61*sin(h.yx*k*.56+t*.49+k);n+=abs(sin(h.x)+cos(h.y));h=rot(.74)*h;}
float k=1./(.21+.21*n*n);col+=b*k+.57*c*sq(k)+c*stars(h*1.6,t)*.27;`,
  studioCircuitBoard: `vec2 z=rot(.42)*p*14.;float stripe=floor(z.y);float h=hash(vec2(stripe,8.));
float v=z.y-stripe-.5-.68*clamp(z.x+4.-8.*h,0.,1.);float d=mod(z.x-5.*h,10.)-5.;
float w=gl(v,17.)*step(-4.4,d)*step(d,4.4);float pulse=gl(mod(z.x-t*3.+h*13.,10.)-5.,1.);
col+=b*w*(.41+pulse)+c*(gl(length(vec2(abs(d)-4.4,v))-.14,29.)*.8+pulse*gl(v,3.));`,
  studioVoronoi: `vec2 f=cells(p*4.5,t*.54);float d=f.y-f.x;col+=a*f.x+b*(.24+gl(d,12.)*.62)+c*gl(d,67.)+c*gl(f.x,13.);`,
  studioTopography: `float v=fb(p*1.57+vec2(t*.1,.05*sin(t*.4)))*17.;float d=abs(fract(v)-.5);col+=mix(b,c,.5+.49*cos(v*.91))*(.82*gl(d,19.)+.13*gl(d,4.))+a*.36*noise(p*6.);`,
  studioDataStream: `vec2 h=rot(.23)*p*vec2(25.,52.);float z=hash(vec2(8.,floor(h.y)));h.x-=t*(2.+9.*z);
float k=hash(floor(h));float d=fract(h.y)-.5;float l=gl(mod(h.x+z*28.,28.)-13.,.37);col+=b*(.14+l)*gl(d,9.)+mix(a,c,l)*step(.21,k)*step(.13,fract(h.x))*line(d,.4)*(.38+z);`,
  studioHexShield: `vec2 h=p*8.;vec2 sz=vec2(1.,1.73205);vec2 m=mod(h,sz)-sz*.5,n=mod(h+.5*sz,sz)-sz*.5;
vec2 f=abs(dot(m,m)<dot(n,n)?m:n);float d=.5-max(f.x,dot(f,vec2(.5,.866)));float v=gl(sin(4.*r-t),4.);
col+=b*(.17+.59*v+gl(d,32.)*.48)+c*(gl(d,66.)*v+gl(sin(4.*r-t),24.)*.37);`,
  studioDotOrbit: `for(int i=0;i<6;i++){float j=float(i);vec2 h=rot(j*.55+t*.12)*q;h.y*=2.6;float d=length(h)-(.28+j*.044);float z=atan(h.y,h.x);float f=sin(z*15.+t*(1.+j*.22));col+=mix(b,c,j*.2)*(.8*gl(length(vec2(d,.035*f)),122.)+.13*gl(d,82.));}col+=c*gl(r,31.);`,
  studioColorPanels: `for(int i=0;i<8;i++){float k=float(i);vec2 h=rot(.12*k+.23*sin(t*.48+k*.43))*(p+vec2(.67-k*.2,0.));float d=h.x-.16*sin(t*.41+k*.55);float f=sin(t*.42+k);col=mix(col,mix(a,mix(b,c,.5+.5*f),sat(1.-3.2*d)),step(0.,d)*.65)+c*gl(d,117.)*.39;}`,
// Operator identity
  studioGemSmoke: `vec2 h=q*1.51;float n=fb(q*4.+t*.22);float k=fb(q*5.+n*3.-t*.29);float m=logo(h);
col+=a*n+mix(b,c,k)*(m*(.4+gl(k-.5,8.))+.32*gl(k-.6,9.))+c*abs(m-logo(h+.007))*.51;`,
  studioMetalLogo: `vec2 h=q*1.51;float d=sin(h.y*12.+h.x*5.+sin(h.x*9.+t*.51)*1.6+t);float m=logo(h);
col+=a*(.18+.31*cos(x*4.-y*6.+t*.56))+m*(tint(.55+.4*d)+.32*c*gl(d,5.))+c*abs(m-logo(h-.006))*.48;`,
  studioNeonLogo: `vec2 h=q*1.51;float m=logo(h);float f=0.;
for(int i=0;i<8;i++){vec2 off=rot(float(i)*.7854)*vec2(.008,0.);f+=abs(m-logo(h+off))+.22*abs(m-logo(h+off*4.));}
col+=mix(b,c,.5+.5*sin(u*2.+t))*((.4+.12*sin(t))*m+.27*f+.18*gl(r-.28,6.));`,
  studioParticleLogo: `vec2 h=q*1.51;float k=.5+.5*sin(.91*t);vec2 cell=floor(h*53.);vec2 d=fract(h*53.)-.5;
float w=hash(cell);float v=logo((cell+.5)/53.+k*k*.13*vec2(sin(t+34.*w),cos(t+58.*w)));
col+=mix(b,c,w)*gl(length(d),4.)*(.13+v*2.7)*(1.+.45*sin(t*3.+w*42.))+.17*b*logo(h)+.43*stars(p*31.+t*.13,t);`,
  studioLogoPattern: `vec2 h=rot(.42)*p*4.6+vec2(t*.25,0.);h.x+=.5*mod(floor(h.y),2.);float v=logo((fract(h)-.5)*1.49);
col+=a*.44+mix(b,c,.54+.4*sin(h.x*.66+t*.5))*v*(.34+.59*gl(sin(.53*h.x-.82*t),5.));`,
  studioEmbossedLogo: `vec2 h=q*1.51;vec2 d=vec2(sin(t*.61),cos(t*.61))*.009;float m=logo(h);
col+=a*.5+b*(.08+.43*gl(x-y-.66*sin(.56*t),4.))+b*m*.21+c*(m-logo(h+d))*.86-a*(m-logo(h-d))*.7+vec3(.11*(noise(p*128.)-.5));`,
  studioHeatmap: `vec2 h=q*1.51;float f=0.;for(int i=0;i<16;i++){float j=float(i);vec2 d=rot(j*2.4)*vec2(.013*j,0.);f+=logo(h+d+sin(p.yx*10.+t)*.032);}
float v=.048*f+.32*logo(h)+.2*fb(h*6.+t*.33)+.08*sin(t*1.5+3.*u);
col+=tint(v)+vec3(smoothstep(1.,1.24,v))*.62;`,
  studioPulsingBorder: `vec2 h=abs(raw)-vec2(.826,.396);float d=abs(length(max(h,0.))+min(max(h.x,h.y),0.)-.089);
float z=atan(raw.y,raw.x);float v=.5+.5*cos(2.*z-t*1.25);
col+=a*.39+mix(b,c,v)*(.35+.65*v)*(gl(d,12.)*.49+gl(d,140.)*1.7)+logo(q*1.51)*b*.25;`
} as const

export type ShaderId = keyof typeof fx
export function fragmentFor(id: ShaderId) {
  return shared + fx[id] + `
    col = clamp(col * gain, 0., 1.);
    // The label rails stay calm while the material catches light in the open
    // area. Part of the shader only: no film on the operator's gradient.
    float left = 1. - smoothstep(.44, .75, uv.x);
    float rails = 1. - smoothstep(.12, .37, min(uv.y, 1. - uv.y));
    float strength = max(left, rails) * soften;
    float energy = length(col * vec3(.46, .846, .269));
    float excess = max(energy - .25, 0.);
    float softEnergy = min(energy, .25) + excess / (1. + 4.7 * excess);
    col *= mix(1., softEnergy / max(.001, energy), strength);
    gl_FragColor = vec4(clamp(col + (seed - .5) * .032, 0., 1.), 1.);
  }`
}

export const reiwaMark = "M 805.524 141.502 C 785.737 153.876, 769.010 164, 768.352 164 C 767.694 164, 757.108 157.862, 744.828 150.361 C 710.924 129.650, 704.809 126, 704.016 126 C 703.356 126, 671.256 145.283, 650 158.449 C 645.325 161.344, 626.875 172.626, 609 183.520 C 591.125 194.414, 575.043 204.266, 573.262 205.413 L 570.025 207.500 570.012 247.631 L 570 287.763 566.750 290.232 C 564.962 291.590, 556.300 297.105, 547.500 302.487 C 538.700 307.869, 530.993 312.774, 530.374 313.386 C 528.795 314.949, 527.727 320, 528.976 320 C 530.165 320, 556.751 303.833, 586.500 285.019 C 598.050 277.714, 627.075 259.489, 651 244.518 C 674.925 229.547, 704.400 211.082, 716.500 203.483 C 728.600 195.885, 749.075 183.089, 762 175.047 C 843.893 124.096, 842.988 124.691, 842.994 121.750 C 842.997 120.237, 842.663 119.001, 842.250 119.002 C 841.837 119.004, 825.311 129.129, 805.524 141.502 M 821 143.895 C 803.742 154.748, 767.273 177.438, 708 214.202 C 686.275 227.677, 644.425 253.748, 615 272.137 C 585.575 290.527, 554.203 310.056, 545.285 315.536 C 529.749 325.083, 529.068 325.636, 529.035 328.750 C 529.016 330.538, 529.259 332, 529.574 332 C 529.890 332, 538.437 326.812, 548.567 320.472 C 558.696 314.131, 567.663 308.683, 568.492 308.365 C 569.828 307.852, 570 316.747, 570 386.359 L 570 464.933 573.750 462.731 C 575.813 461.521, 584.076 456.473, 592.113 451.515 C 600.150 446.557, 617.125 436.200, 629.835 428.500 L 652.945 414.500 652.972 334.823 L 653 255.147 677.826 239.609 C 691.481 231.063, 703.294 223.843, 704.076 223.564 C 704.859 223.286, 716.525 229.688, 730 237.791 L 754.500 252.524 754.500 277.390 L 754.500 302.255 725 320.745 C 708.775 330.914, 694.265 339.969, 692.756 340.867 C 691.247 341.765, 690.010 343.126, 690.006 343.892 C 690.001 345.115, 698.849 360.450, 715.440 387.971 L 720.546 396.442 742.523 409.230 C 768.826 424.534, 787.074 435.205, 815.944 452.160 L 837.500 464.819 838 366.792 L 838.500 268.765 858.668 256.132 C 876.033 245.255, 878.917 243.096, 879.425 240.590 C 879.749 238.990, 879.803 237.470, 879.546 237.213 C 879.288 236.955, 875.573 238.912, 871.289 241.561 C 850.084 254.673, 764.368 308.003, 756.417 313.031 C 746.642 319.213, 740.988 322.341, 740.524 321.824 C 738.383 319.438, 753.245 309.630, 846.356 251.979 C 878.463 232.100, 879.510 231.353, 879.823 228.094 C 880.236 223.805, 880.795 223.573, 861.272 235.791 C 852.598 241.220, 843.813 246.675, 841.750 247.913 L 838 250.163 838 192.082 C 838 160.137, 837.663 134.033, 837.250 134.074 C 836.837 134.114, 829.525 138.534, 821 143.895 M 704.673 144.750 C 703.845 146.146, 696.377 160.427, 688.477 175.723 C 684.152 184.096, 680.813 191.107, 681.057 191.302 C 681.301 191.497, 686.484 194.667, 692.575 198.346 L 703.649 205.035 728.819 189.268 C 742.663 180.595, 753.992 173.239, 753.995 172.920 C 754.002 172.129, 707.479 144, 706.165 144 C 705.589 144, 704.918 144.338, 704.673 144.750 M 806.500 159.615 C 797.150 165.460, 788.265 170.975, 786.756 171.871 C 785.247 172.767, 784.027 173.725, 784.044 174 C 784.095 174.821, 823.089 198.245, 823.582 197.751 C 823.832 197.501, 823.916 186.428, 823.768 173.143 L 823.500 148.988 806.500 159.615 M 667.915 164.016 C 659.987 168.977, 653.393 173.366, 653.263 173.768 C 652.870 174.985, 668.076 183.329, 668.954 182.379 C 670.485 180.722, 683.228 155.895, 682.779 155.445 C 682.531 155.198, 675.843 159.055, 667.915 164.016 M 612.755 197.940 C 598.595 206.634, 586.332 214.309, 585.505 214.996 C 584.224 216.059, 584 220.907, 584 247.622 C 584 264.880, 584.264 279, 584.588 279 C 585.384 279, 629.676 251.370, 633.710 248.357 C 636.017 246.634, 639.212 241.397, 645.075 229.730 C 649.561 220.803, 655.254 209.763, 657.727 205.195 C 660.199 200.627, 661.965 196.632, 661.651 196.318 C 661.337 196.004, 657.350 193.500, 652.790 190.754 C 648.231 188.008, 643.150 184.945, 641.500 183.947 L 638.500 182.134 612.755 197.940 M 743.800 198.317 C 730.215 206.668, 719.078 213.753, 719.050 214.062 C 719.023 214.370, 730.138 221.345, 743.750 229.562 L 768.500 244.500 768.773 262.250 C 768.923 272.012, 769.387 280, 769.804 280 C 770.221 280, 775.685 271.563, 781.946 261.250 C 788.207 250.938, 797.597 235.544, 802.813 227.042 C 813.164 210.169, 813.899 208.559, 811.646 207.694 C 810.812 207.374, 801.319 201.687, 790.551 195.056 C 779.782 188.425, 770.415 183.030, 769.735 183.067 C 769.056 183.104, 757.385 189.966, 743.800 198.317 M 673.153 205.744 C 668.361 214.853, 661.267 228.849, 660.727 230.262 C 660.102 231.897, 660.262 231.916, 662.944 230.529 C 664.534 229.707, 670.686 225.876, 676.615 222.017 C 682.544 218.158, 687.756 215, 688.197 215 C 691.247 215, 684.802 209.534, 676.987 205.493 C 674.326 204.117, 673.998 204.139, 673.153 205.744 M 821.041 224.250 C 820.249 225.488, 813.465 236.625, 805.965 249 C 798.465 261.375, 790.910 273.718, 789.175 276.428 C 787.441 279.138, 786.199 281.532, 786.414 281.748 C 787.012 282.346, 793.088 278.818, 809 268.633 L 823.500 259.353 823.772 240.677 C 823.922 230.404, 823.692 222, 823.263 222 C 822.833 222, 821.833 223.012, 821.041 224.250 M 627 270.729 C 626.175 271.043, 625.256 271.670, 624.958 272.123 C 624.660 272.575, 616.023 278.245, 605.765 284.723 C 595.507 291.200, 586.428 296.950, 585.590 297.500 C 584.260 298.373, 584.053 304.989, 583.965 349.500 C 583.910 377.550, 583.895 401.288, 583.933 402.250 C 584.009 404.242, 586 404.687, 586 402.711 C 586 402.003, 586.900 399.658, 588 397.500 C 589.100 395.342, 590 393.004, 590 392.303 C 590 391.603, 591.324 387.086, 592.943 382.265 C 621.878 296.087, 630 271.681, 630 270.916 C 630 269.909, 629.273 269.864, 627 270.729 M 785.282 301.820 C 765.361 314.314, 748.630 324.979, 748.100 325.518 C 747.478 326.153, 754.627 336.800, 768.319 355.626 C 779.968 371.645, 796.132 393.920, 804.239 405.126 C 812.345 416.332, 820.091 426.850, 821.453 428.500 L 823.928 431.500 823.964 355.250 C 823.993 294.871, 823.740 279.011, 822.750 279.052 C 822.063 279.080, 805.202 289.326, 785.282 301.820 M 636.878 295.750 C 633.390 304.693, 590.907 433.221, 591.175 434.020 C 591.354 434.554, 602.178 428.580, 615.230 420.745 L 638.960 406.500 638.980 349.750 C 638.991 318.538, 638.764 293, 638.475 293 C 638.187 293, 637.468 294.238, 636.878 295.750 M 730.500 335.045 C 728.850 336.162, 723.337 339.549, 718.250 342.571 C 713.163 345.593, 709.007 348.388, 709.015 348.783 C 709.039 349.866, 726.403 378.942, 729.658 383.347 C 731.888 386.366, 738.311 390.532, 759.500 402.702 C 795.960 423.643, 798.845 425.225, 799.856 424.837 C 800.756 424.490, 793.958 414.838, 762 371.088 C 743.907 346.318, 738.091 338.283, 735.702 334.750 C 734.227 332.568, 734.151 332.573, 730.500 335.045"
