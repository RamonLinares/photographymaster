export const FS_VERT = /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
const LIN = /* glsl */`float linZ(sampler2D t, vec2 uv, float n, float f){ float d=texture2D(t,uv).x; return n*f/(f-d*(f-n)); }`;
export const DOF_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tColor,tDepth; uniform float near,far,focus,cocScale,maxCoc,blades,swirl,seed; uniform vec2 res;
${LIN}
float coc(float z){ return clamp((1.-focus/z)*cocScale*.5,-maxCoc,maxCoc); } // radius px, signed
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){ vec2 px=1./res; float z0=linZ(tDepth,vUv,near,far); float c0=coc(z0); 
 // search radius: own blur or a possible foreground bleeding in
 float R=abs(c0); for(int i=0;i<8;i++){ float a=float(i)*.785398; vec2 d=vec2(cos(a),sin(a)); R=max(R,-coc(linZ(tDepth,vUv+d*px*maxCoc*.55,near,far))); }
 if(R<.6){ gl_FragColor=texture2D(tColor,vUv); return; }
 vec3 sum=texture2D(tColor,vUv).rgb; float w=1.; float rot=ign(gl_FragCoord.xy+seed*5.588)*6.2831853; vec2 rc=vUv*2.-1.;
 const int N=56; for(int i=0;i<N;i++){ float fi=float(i)+.5; float r=sqrt(fi/float(N)); float a=fi*2.39996323+rot; float k=1.; if(blades>4.){ float seg=6.2831853/blades; float am=mod(a,seg); k=cos(seg*.5)/cos(am-seg*.5);} 
  vec2 o=vec2(cos(a),sin(a))*r*R*k; if(swirl>0.){ vec2 dir=normalize(rc+1e-4); float s=dot(rc,rc)*swirl*.55; o-=dir*dot(o,dir)*clamp(s,0.,.75);} 
  vec2 uv=vUv+o*px; float z=linZ(tDepth,uv,near,far); float c=coc(z); float dist=r*R*k; float ac=abs(c); if(z>z0+.02) ac=min(ac,max(abs(c0),.0)*1.0+.01); float m=smoothstep(dist-1.2,dist+1.2,ac+.6); vec3 s=texture2D(tColor,uv).rgb; float l=max(s.r,max(s.g,s.b)); s=min(s,vec3(60.)); m/=max(1.,ac*ac*.02)*.5+.5; sum+=s*m; w+=m; }
 gl_FragColor=vec4(sum/w,1.); }`;
export const DOWN_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float first; vec3 S(vec2 o){ vec3 c=min(texture2D(t,vUv+o*texel).rgb,vec3(80.)); return first>.5? c/(1.+max(c.r,max(c.g,c.b))*.05):c; }
void main(){ vec3 e=S(vec2(0.)); vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));
 gl_FragColor=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1.); }`;
export const UP_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float radius; void main(){ vec2 d=texel*radius; vec3 c=texture2D(t,vUv).rgb*4.; c+=(texture2D(t,vUv+vec2(-d.x,0)).rgb+texture2D(t,vUv+vec2(d.x,0)).rgb+texture2D(t,vUv+vec2(0,d.y)).rgb+texture2D(t,vUv-vec2(0,d.y)).rgb)*2.; c+=texture2D(t,vUv+d).rgb+texture2D(t,vUv-d).rgb+texture2D(t,vUv+vec2(d.x,-d.y)).rgb+texture2D(t,vUv+vec2(-d.x,d.y)).rgb; gl_FragColor=vec4(c/16.,1.); }`;
export const ADD_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform float k; void main(){ gl_FragColor=vec4(min(texture2D(t,vUv).rgb,vec3(200.))*k,1.); }`;
export const PROBE_FRAG = /* glsl */`precision highp float; uniform sampler2D tDepth; uniform vec2 uvp; uniform float near,far; ${LIN} void main(){ gl_FragColor=vec4(linZ(tDepth,uvp,near,far)); }`;
export const METER_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; void main(){ vec3 c=texture2D(t,vUv).rgb; gl_FragColor=vec4(vec3(dot(c,vec3(.2126,.7152,.0722))),1.); }`;
export const FINAL_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tColor,tBloom,tDepth; uniform vec2 res; uniform float near,far,bloom,exposure,distortion,vignette,ca,noise,time,flare,sharp,contrast,saturation,temp,tint,fade,mono,grain,halation,peaking,zebra,focus,cocScale,frame,aspect,surround; uniform vec3 lift,gainC,shadowTint,highTint,monoMix;
${LIN}
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
// AgX (Troy Sobotka), minimal fit by Benjamin Wrensch
vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
vec3 agx(vec3 v){ const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v=M*max(v,0.); v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); return agxC((v+12.47393)/16.5); }
vec3 agxInv(vec3 v){ const mat3 M=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return max(M*v,0.); }
void main(){ vec2 p=vUv*2.-1.; float asp=res.x/res.y; vec2 q=p; float inF=1.; if(surround>.5){ vec2 half_=vec2(frame*aspect/asp,frame); q=p/half_; vec2 e=abs(q); inF=step(max(e.x,e.y),1.); }
 float r2=dot(q*vec2(aspect,1.),q*vec2(aspect,1.))/(aspect*aspect+1.); vec2 uv=vUv; 
 if(inF>.5){ float k=1.+distortion*(r2-1.)*.35; uv=(p*k)*.5+.5; }
 vec2 cd=(uv-.5)*ca*.006*r2*inF; vec3 c; c.r=texture2D(tColor,uv+cd).r; c.g=texture2D(tColor,uv).g; c.b=texture2D(tColor,uv-cd).b;
 vec3 b=texture2D(tBloom,uv).rgb; c=mix(c,b,clamp(bloom*(1.+flare*.8),0.,.6)); c+=b*vec3(1.,.28,.1)*halation*.12*smoothstep(.6,3.,max(b.r,max(b.g,b.b))*exposure);
 c*=exposure; c*=mix(1.,1.-smoothstep(.15,1.25,r2)*.85,vignette*inF);
 c*=vec3(1.+temp*.18,1.+tint*.06,1.-temp*.18);
 // sensor noise: shot + read, chroma heavy in shadows
 if(noise>.001){ vec2 g=gl_FragCoord.xy; float s=time*61.7; vec3 n=vec3(h21(g+s),h21(g+s+17.3),h21(g+s+41.9))-.5; float m=h21(g*.5+s+7.7)-.5; vec3 nn=mix(vec3(m),n,.55); c+=nn*(sqrt(max(c,0.))*.16+.03)*noise; }
 c=agx(c); c=agxInv(c); // display-linear-ish, gamma encoded
 float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,saturation*1.12); c=max(c,0.); c=pow(c,vec3(1.)); c=(c-.45)*contrast*1.08+.45; c=c*gainC+lift*(1.-c);
 l=clamp(dot(c,vec3(.2126,.7152,.0722)),0.,1.); c+=shadowTint*(1.-l)*(1.-l)*.5+highTint*l*l*.5; if(mono>.5){ float y=dot(max(c,0.),monoMix); c=vec3(y)+shadowTint*(1.-y)*.4+highTint*y*.4; } c=mix(c,c*(1.-fade)+fade*.55,1.);
 if(grain>.001){ vec2 g=gl_FragCoord.xy*(1080./max(res.y,1.))*(surround>.5?1.:1.); float s=floor(time*24.)*13.7; float n=vn(g*.9+s)*.6+vn(g*.45+s*1.7)*.4-.5; float w=(1.-abs(clamp(l,0.,1.)*2.-1.)*.7); c+=n*grain*.22*w; }
 if(inF>.5&&surround>.5){ float z=linZ(tDepth,uv,near,far); if(peaking>.5){ vec2 px=1./res; vec3 e=abs(texture2D(tColor,uv+vec2(px.x,0)).rgb-texture2D(tColor,uv-vec2(px.x,0)).rgb)+abs(texture2D(tColor,uv+vec2(0,px.y)).rgb-texture2D(tColor,uv-vec2(0,px.y)).rgb); float ed=dot(e,vec3(.33))*exposure; float k=abs(1.-focus/z)*cocScale; c=mix(c,vec3(1.,.15,.1),smoothstep(.12,.3,ed)*(1.-smoothstep(1.,2.2,k))); }
  if(zebra>.5&&min(c.r,min(c.g,c.b))>.985) c=mix(c,vec3(.05),step(.5,fract((gl_FragCoord.x+gl_FragCoord.y+time*30.)/12.))*.7); }
 c+=(h21(gl_FragCoord.xy+time)-.5)/255.; if(surround>.5&&inF<.5) c=c*.16; gl_FragColor=vec4(clamp(c,0.,1.),1.); }`;
