import * as THREE from 'three';

// ------------------------------------------------------------------------------------------------------------------
// Global shader patches (installed once, before any material compiles)
//  * fog      : exponential height fog + forward-scattering toward the sun, for every stock material
//  * alpha    : opaque lit materials write "AO exemption" (fog, emissive) in the HDR target's alpha; transparents add their coverage
//  * sun      : filtered 2-cascade sun shadow (see kits/sky.ts)
// ------------------------------------------------------------------------------------------------------------------
/** rgb = extra in-scatter toward the sun, a = 1/scaleHeight. Shared by reference by every material. */
export const FOG_A = new Float32Array(4);
/** strength of the polarizing filter on the lens, read by sky, water and wet ground */ export const POLAR = { value: 0 };
/** xyz = direction to the sun, w = base height */
export const FOG_B = new Float32Array(4);
export const FOG_COLOR_GLSL = /* glsl */`
vec3 pmFogTint( vec3 dir ) { float c = max( dot( dir, pmFogB.xyz ), 0.0 ); float c2 = c * c, c8 = c2 * c2 * c2 * c2; return pmFogA.rgb * ( c2 * 0.18 + c8 * 0.34 + c8 * c8 * c8 * c8 * 0.48 ); }`;
let installed = false;
export function installShaderPatches() {
  if (installed) return; installed = true; const C = THREE.ShaderChunk as unknown as Record<string, string>;
  const uni = { pmFogA: { value: FOG_A }, pmFogB: { value: FOG_B } };
  Object.assign((THREE.UniformsLib as any).fog, uni);
  for (const k in THREE.ShaderLib) { const u = (THREE.ShaderLib as any)[k].uniforms; if (u?.fogColor) { u.pmFogA = { value: FOG_A }; u.pmFogB = { value: FOG_B }; } }
  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vPmFogRay;
#endif`;
  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vPmFogRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif`;
  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vPmFogRay;
	uniform vec4 pmFogA;
	uniform vec4 pmFogB;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
	${FOG_COLOR_GLSL}
#endif`;
  C.fog_fragment = /* glsl */`
#ifdef USE_FOG
	{
		float pmD = length( vPmFogRay );
		#ifdef FOG_EXP2
			float pmH = clamp( vPmFogRay.y * pmFogA.w, -8.0, 40.0 );
			float pmI = abs( pmH ) > 0.001 ? ( 1.0 - exp( - pmH ) ) / pmH : 1.0 - 0.5 * pmH;
			float fogFactor = 1.0 - exp( - fogDensity * exp( - clamp( ( cameraPosition.y - pmFogB.w ) * pmFogA.w, -2.0, 20.0 ) ) * pmI * pmD );
		#else
			float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
		#endif
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor + pmFogTint( vPmFogRay / max( pmD, 0.0001 ) ), fogFactor );
		#if defined( OPAQUE ) && ( defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON ) )
			// alpha of the HDR target = how much ambient occlusion must be ignored here
			gl_FragColor.a = clamp( max( fogFactor, dot( totalEmissiveRadiance, vec3( 0.6 ) ) ), 0.0, 1.0 );
		#endif
	}
#endif`;
  const src = C.shadowmap_pars_fragment, a = src.indexOf('float getSunShadow('), b = src.indexOf('#if NUM_POINT_LIGHT_SHADOWS > 0', a);
  if (a > 0 && b > a) C.shadowmap_pars_fragment = src.slice(0, a) + /* glsl */`float getSunShadow(
			#if defined( SHADOWMAP_TYPE_PCF )
				sampler2DShadow shadowMap,
			#else
				sampler2D shadowMap,
			#endif
			SunLightShadow s, int shadowIndex ) {
			float viewDepth = vSunShadowWorldPosition.w; int o = shadowIndex * SUN_LIGHT_CASCADES; float shadow = 1.0;
			for ( int i = SUN_LIGHT_CASCADES - 1; i >= 0; i -- ) {
				if ( i > 0 && viewDepth >= sunShadowCascade[ o ].x && viewDepth < sunShadowCascade[ o ].z ) continue; // near cascade fully covers this pixel
				vec4 cs = sunShadowCascade[ o + i ]; // begin, end, fade start, world size of a texel
				if ( viewDepth >= cs.x && viewDepth < cs.y ) {
					vec4 p = sunShadowMatrix[ o + i ] * vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * cs.w * s.shadowNormalBias, 1.0 );
					float lit = 1.0; float rel = cs.w / max( sunShadowCascade[ o ].w, 0.00001 );
					p.z += s.shadowBias * rel;
					#if defined( SHADOWMAP_TYPE_PCF )
						float ang = interleavedGradientNoise( gl_FragCoord.xy ) * PI2; vec2 r = vec2( clamp( s.shadowRadius / cs.w, 1.0, 3.5 ) ) / s.shadowMapSize; lit = 0.0;
						for ( int k = 0; k < 8; k ++ ) lit += texture( shadowMap, vec3( p.xy + vogelDiskSample( k, 8, ang ) * r, p.z ) );
						lit *= 0.125;
					#else
						lit = step( p.z, texture2D( shadowMap, p.xy ).r );
					#endif
					lit = mix( 1.0, lit, s.shadowIntensity );
					shadow = mix( lit, shadow, smoothstep( cs.z, cs.y, viewDepth ) );
				}
			}
			return shadow;
		}

	#endif

	` + src.slice(b);
}
installShaderPatches();
export const FS_VERT = /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
const LIN = /* glsl */`float linZ(sampler2D t, vec2 uv, float n, float f){ float d=texture2D(t,uv).x;
#ifdef USE_REVERSED_DEPTH_BUFFER
 return n*f/(n+d*(f-n));
#else
 return n*f/(f-d*(f-n));
#endif
 }`;
const COC = /* glsl */`uniform float near,far,focus,cocScale,maxCoc; float cocOf(float z){ return clamp((1.-focus/z)*cocScale*.5,-maxCoc,maxCoc); }`;
/** half-res split into premultiplied far / near layers (mip-mapped) + CoC radii in half-res px */
export const DOF_PRE_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tColor,tDepth; uniform vec2 res; ${COC}
${LIN}
layout(location=0) out highp vec4 oFar; layout(location=1) out highp vec4 oNear; layout(location=2) out highp vec4 oCoc;
void main(){ vec2 px=1./res; vec4 f=vec4(0.),n=vec4(0.); float cf=0.,cn=0.; for(int i=0;i<4;i++){ vec2 uv=vUv+(vec2(float(i&1),float(i>>1))-.5)*px; float c=cocOf(linZ(tDepth,uv,near,far))*.5; vec3 s=min(texture2D(tColor,uv).rgb,vec3(90.)); float wn=smoothstep(.12,.7,-c), wf=max(smoothstep(.12,.7,c),.004*(1.-wn)); /* sharp pixels only matter where nothing else is known (behind a near blur) */ f+=vec4(s*wf,wf); n+=vec4(s*wn,wn); cf=max(cf,c); cn=max(cn,-c); if(cn>.4||c<0.) cn=max(cn,-cocOf(linZ(tDepth,vUv+(vec2(float(i&1),float(i>>1))-.5)*5.*px,near,far))*.5); } /* the wider taps repair the averaged depth of antialiased silhouettes */
 oFar=f*.25; oNear=n*.25; oCoc=vec4(max(cf,0.),max(cn,0.),0.,1.); }`;
/** 1/16 res maximum of the near CoC, already dilated by its own reach */
export const DOF_TILE_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tCoc; uniform vec2 texel; uniform float dilate; void main(){ float m=0.; if(dilate<.5){ for(int y=0;y<4;y++) for(int x=0;x<4;x++) m=max(m,texture2D(tCoc,vUv+(vec2(float(x),float(y))-1.5)*2.*texel).g); } else { for(int y=-4;y<=4;y++) for(int x=-4;x<=4;x++){ vec2 o=vec2(float(x),float(y)); float c=texture2D(tCoc,vUv+o*texel).g; float d=max(0.,length(o)-1.2)*8.; m=max(m,c*step(d,c)); } } gl_FragColor=vec4(0.,m,0.,1.); }`;
/** ring gather. far = gather with coc rejection, near = scatter-as-gather with true partial coverage */
export const DOF_GATHER_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tFar,tNear,tCoc,tTile; uniform vec2 res, box; uniform float blades,swirl,rot; uniform int rings;
layout(location=0) out highp vec4 oFar; layout(location=1) out highp vec4 oNear;
vec2 lens(float a,float r,vec2 rc){ float k=1.; if(blades>4.){ float seg=6.2831853/blades,am=mod(a+.3,seg); k=cos(seg*.5)/cos(am-seg*.5); } vec2 o=vec2(cos(a),sin(a))*r*k; if(swirl>0.){ vec2 d=normalize(rc+1e-4); float s=dot(rc,rc)*swirl*.6; o-=d*dot(o,d)*clamp(s,0.,.78); } return o; }
void main(){ vec2 px=1./res; vec2 rc=vUv*2.-1.; if(abs(rc.x)>box.x||abs(rc.y)>box.y){ oFar=vec4(0.); oNear=vec4(0.); return; } vec2 c0=texture2D(tCoc,vUv).rg;
 float N=texture2D(tTile,vUv).g; float R=c0.r; float hid=0.; if(c0.g>.45&&c0.g>R){ R=max(c0.g,N); hid=1.; } vec4 f=textureLod(tFar,vUv,0.); if(R>.45){ int rn=clamp(int(ceil(R/1.5)),2,rings); float fr=float(rn); float lod=max(0.,log2(R/fr)+.45); f=textureLod(tFar,vUv,lod); for(int i=1;i<=rn;i++){ int n=i*6; float r=float(i)/fr*(R-.35*R/fr); for(int j=0;j<n;j++){ float a=(float(j)+.5*float(i&1))/float(n)*6.2831853+rot; vec2 o=lens(a,r,rc); vec2 uv=vUv+o*px; float c=min(texture2D(tCoc,uv).r,R); float w=max(hid,smoothstep(r-1.6,r+.4,c+R/fr*.5)); f+=textureLod(tFar,uv,lod)*w; } } }
 oFar=f.a>1e-5?vec4(f.rgb/f.a,1.):vec4(0.);
 vec4 nn=vec4(0.); if(N>.45){ int rn=clamp(int(ceil(N/1.5)),2,rings); float fr=float(rn); float tot=1.+3.*fr*(fr+1.); float lod=max(0.,log2(N/fr)+.45); float el=N*N/tot; vec4 s=textureLod(tNear,vUv,lod); nn=s*min(1.,el/max(c0.g*c0.g,1.)); for(int i=1;i<=rn;i++){ int n=i*6; float r=float(i)/fr*N; for(int j=0;j<n;j++){ float a=(float(j)+.5*float(i&1))/float(n)*6.2831853+rot; vec2 uv=vUv+lens(a,r,rc)*px; float c=texture2D(tCoc,uv).g; float w=smoothstep(r-1.5,r+1.5,c+N/fr*.5); nn+=textureLod(tNear,uv,lod)*w*min(1.,el/max(c*c,1.)); } } }
 oNear=nn.a>1e-4?vec4(nn.rgb/nn.a,clamp(nn.a*1.12,0.,1.)):vec4(0.); }`;
export const DOF_COMP_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tColor,tDepth,tFar,tNear; uniform vec2 texel; ${COC}
${LIN}
vec4 tent(sampler2D t,vec2 uv){ vec2 d=texel*.75; vec4 a=texture2D(t,uv)*2.; float w=2.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i&1)==0?-1.:1.)*d; a+=texture2D(t,uv+o); w+=1.; } return a/w; }
void main(){ float c=cocOf(linZ(tDepth,vUv,near,far)); vec4 s=texture2D(tColor,vUv); vec3 o=s.rgb; vec2 fp=1./vec2(textureSize(tDepth,0)); float cm=c; for(int i=0;i<4;i++) cm=min(cm,cocOf(linZ(tDepth,vUv+(i<2?vec2(float(i)*2.-1.,0.):vec2(0.,float(i)*2.-5.))*1.2*fp,near,far))); if(cm<-1.5&&cm<c-1.) c=cm; /* antialiased rim of a blurred foreground object */ float k=smoothstep(.55,2.1,abs(c)); float known=1.; if(k>0.){ vec4 f=tent(tFar,vUv); if(f.a>.02) o=mix(o,f.rgb/f.a,k); else known=0.; } vec4 n=tent(tNear,vUv), nc=texture2D(tNear,vUv); if(n.a>.003&&nc.a>.002){ float a=n.a; if(c<0.&&known<.5) a=max(a,k); o=mix(o,nc.rgb,a); } gl_FragColor=vec4(o,1.); }`;
export const DOWN_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float first; vec3 S(vec2 o){ vec3 c=min(texture2D(t,vUv+o*texel).rgb,vec3(80.)); return first>.5? c/(1.+max(c.r,max(c.g,c.b))*.05):c; }
void main(){ vec3 e=S(vec2(0.)); vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));
 gl_FragColor=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1.); }`;
export const UP_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float radius; void main(){ vec2 d=texel*radius; vec3 c=texture2D(t,vUv).rgb*4.; c+=(texture2D(t,vUv+vec2(-d.x,0)).rgb+texture2D(t,vUv+vec2(d.x,0)).rgb+texture2D(t,vUv+vec2(0,d.y)).rgb+texture2D(t,vUv-vec2(0,d.y)).rgb)*2.; c+=texture2D(t,vUv+d).rgb+texture2D(t,vUv-d).rgb+texture2D(t,vUv+vec2(d.x,-d.y)).rgb+texture2D(t,vUv+vec2(-d.x,d.y)).rgb; gl_FragColor=vec4(c/16.,1.); }`;
export const ADD_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform float k; void main(){ gl_FragColor=vec4(clamp(texture2D(t,vUv).rgb,vec3(0.),vec3(400.))*k,1.); }`;
/** exact time coverage of a round light sweeping from A to B during one sample: turns moving lamps into continuous trails */
export const STREAK_VERT = /* glsl */`attribute vec4 a, b, col; uniform vec2 res; varying vec2 vP; varying vec3 vC; varying float vL, vR, vZ; void main(){ vec4 A=projectionMatrix*viewMatrix*vec4(a.xyz,1.), B=projectionMatrix*viewMatrix*vec4(b.xyz,1.); vC=col.rgb; if(A.w<.1||B.w<.1){ gl_Position=vec4(2.,2.,2.,1.); return; }
 vec2 sa=A.xy/A.w*res*.5, sb=B.xy/B.w*res*.5; vec2 d=sb-sa; float l=length(d); vec2 t=l>1e-3?d/l:vec2(1.,0.), n=vec2(-t.y,t.x); float r=max(.7,b.w*projectionMatrix[1][1]/min(A.w,B.w)*res.y*.5); float e=r+1.5; vL=l; vR=r; vP=vec2(position.x>0.?l+e:-e,position.y*2.*e-e); float w=position.x>0.?B.w:A.w; vZ=w; vec2 s=sa+t*vP.x+n*vP.y; gl_Position=vec4(s/(res*.5),0.,1.); }`;
export const STREAK_FRAG = /* glsl */`precision highp float; varying vec2 vP; varying vec3 vC; varying float vL, vR, vZ; uniform sampler2D tDepth; uniform vec2 res; uniform float near,far; ${LIN} void main(){ float y=abs(vP.y); float c=sqrt(max(0.,vR*vR-y*y)); float ov=max(0.,min(vP.x+c,vL)-max(vP.x-c,0.)); float f=vL>.5?ov/vL:step(length(vP),vR); f*=smoothstep(vR+.5,vR-.5,y); float z=linZ(tDepth,gl_FragCoord.xy/res,near,far); f*=step(vZ-.25,z); gl_FragColor=vec4(vC*f,0.); }`;
export const PROBE_FRAG = /* glsl */`precision highp float; uniform sampler2D tDepth; uniform vec2 uvp; uniform float near,far; ${LIN} void main(){ gl_FragColor=vec4(linZ(tDepth,uvp,near,far)); }`;
export const METER_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; void main(){ vec3 c=texture2D(t,vUv).rgb; gl_FragColor=vec4(vec3(dot(c,vec3(.2126,.7152,.0722))),1.); }`;
/** sunstars: diffraction at a small iris throws a ray off every blade edge (even blade counts overlap in pairs). Pass 0 keeps only light sources, pass 1 streaks them. */
export const STAR_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float stage,exposure,axes,span,rot;
void main(){ if(stage<.5){ vec3 s=vec3(0.); for(int y=0;y<4;y++)for(int x=0;x<4;x++){ vec3 c=min(texture2D(t,vUv+(vec2(x,y)-1.5)*texel).rgb*exposure,vec3(400.)); float m=max(c.r,max(c.g,c.b)); s+=c/max(m,1e-4)*min(max(m-9.,0.),90.); } s/=16.; float me=max(s.r,max(s.g,s.b)); if(me>0.){ float ring=0.,asp=texel.x/texel.y; for(int k=0;k<12;k++){ float q=float(k)*.5236; vec3 c=texture2D(t,vUv+vec2(cos(q)*asp,sin(q))*.045).rgb*exposure; ring+=clamp((max(c.r,max(c.g,c.b))-4.)/8.,0.,1.); } s*=1.-smoothstep(.08,.3,ring/12.); } /* wide glare, such as a glitter path, has no rays: only compact lights do */ gl_FragColor=vec4(s,1.); return; }
 vec3 o=vec3(0.); for(int a=0;a<9;a++){ if(float(a)>=axes) break; float th=rot+3.14159265*float(a)/axes; vec2 d=vec2(cos(th),sin(th))*texel; for(int i=1;i<=64;i++){ float s=float(i); if(s>span) break; float w=(1.-s/span); w*=w/(1.+s*.22); o+=(texture2D(t,vUv+d*s).rgb+texture2D(t,vUv-d*s).rgb)*w; } } gl_FragColor=vec4(o,1.); }`;
export const FINAL_FRAG = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D tColor,tBloom,tDepth,tStar; uniform vec2 res; uniform float star,near,far,bloom,exposure,distortion,vignette,ca,noise,time,flare,sharp,contrast,saturation,temp,tint,fade,mono,grain,halation,peaking,zebra,focus,cocScale,frame,aspect,surround,flip,fish; uniform vec3 wb,lift,gainC,shadowTint,highTint,monoMix;
${LIN}
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
vec3 h33(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
vec3 gauss(vec2 p){ return (h33(p)+h33(p+37.1)+h33(p+91.7)-1.5)*1.15; } // ~unit variance, soft tails
// AgX (Troy Sobotka), curve fit by Benjamin Wrensch. The log window is narrowed from 16.5 to 12.8 stops around 18% grey: the punch and the ~5 stops of
// highlight headroom of a real camera profile instead of the flat log look.
vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
vec3 agx(vec3 v){ const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v=M*max(v,0.)*1.1; v=clamp(.606+(log2(max(v,1e-7))+2.474)/12.8,0.,1.); return agxC(v); }
vec3 agxInv(vec3 v){ const mat3 M=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return max(M*v,0.); }
void main(){ vec2 V=vec2(vUv.x,flip>.5?1.-vUv.y:vUv.y); vec2 p=V*2.-1.; float asp=res.x/res.y; vec2 q=p; float inF=1.; if(surround>.5){ vec2 half_=vec2(frame*aspect/asp,frame); q=p/half_; vec2 e=abs(q); inF=step(max(e.x,e.y),1.); }
 float r2=dot(q*vec2(aspect,1.),q*vec2(aspect,1.))/(aspect*aspect+1.); vec2 uv=V;
 if(inF>.5){ float r1=max(sqrt(r2),1e-4); float k=fish>.01?tan(min(r1*fish,1.45))/(r1*tan(fish)):1.+distortion*(r2-1.)*.35; uv=(p*k)*.5+.5; }
 vec2 cd=(uv-.5)*ca*.006*r2*inF; vec3 c=texture2D(tColor,uv).rgb; if(ca>.001){ c.r=texture2D(tColor,uv+cd).r; c.b=texture2D(tColor,uv-cd).b; }
 { vec2 d=.75/res; vec3 bl=(texture2D(tColor,uv+d).rgb+texture2D(tColor,uv-d).rgb+texture2D(tColor,uv+vec2(d.x,-d.y)).rgb+texture2D(tColor,uv+vec2(-d.x,d.y)).rgb)*.25; c+=clamp((c-bl)*mix(.3,.95,sharp*(1.-.5*r2)),-c*.12,c*.12+.001); }
 vec3 b=texture2D(tBloom,uv).rgb; c=mix(c,b,clamp(bloom*(1.+flare*.8),0.,.6)); c+=b*vec3(1.,.28,.1)*halation*.12*smoothstep(.6,3.,max(b.r,max(b.g,b.b))*exposure);
 c*=exposure; if(star>.001) c+=texture2D(tStar,uv).rgb*star; c*=wb; c*=mix(1.,1.-smoothstep(.15,1.25,r2)*.85,vignette*inF);
 c*=vec3(1.+temp*.18,1.+tint*.06,1.-temp*.18);
 // sensor noise in linear light: shot noise (sqrt of the signal) + read noise; fine luma grain plus coarser chroma blotches, like a developed raw
 if(noise>.001){ vec2 g=floor(gl_FragCoord.xy*(res.y>1300.?1300./res.y:1.)); float s=mod(floor(time*61.7),977.)*13.13; vec3 n1=gauss(g+s); vec2 g2=g*.42+s; vec2 i=floor(g2),f=fract(g2); f=f*f*(3.-2.*f); vec3 n2=mix(mix(gauss(i),gauss(i+vec2(1,0)),f.x),mix(gauss(i+vec2(0,1)),gauss(i+vec2(1,1)),f.x),f.y); vec3 chroma=n2-dot(n2,vec3(.333)); float fine=n1.g*.8+(n1.r-n1.b)*.12; vec3 nn=vec3(fine)+(n1-vec3(n1.g))*.22+chroma*vec3(1.1,.55,1.35); float Y=dot(max(c,0.),vec3(.3,.59,.11)); c+=nn*(sqrt(max(mix(vec3(Y),c,.5),0.))*.085+.011)*noise; c=max(c,vec3(0.)); }
 c=agxInv(agx(c)); // display encoded
 float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,saturation*1.2),0.); c=(c-.45)*contrast+.45; c=c*gainC+lift*(1.-c);
 l=clamp(dot(c,vec3(.2126,.7152,.0722)),0.,1.); c+=shadowTint*(1.-l)*(1.-l)*.5+highTint*l*l*.5; if(mono>.5){ float y=dot(max(c,0.),monoMix); c=vec3(y)+shadowTint*(1.-y)*.4+highTint*y*.4; } c=c*(1.-fade)+fade*.55;
 if(grain>.001){ vec2 g=gl_FragCoord.xy*(1080./max(res.y,1.)); float s=floor(time*24.)*13.7; float n=vn(g*.9+s)*.6+vn(g*.45+s*1.7)*.4-.5; float w=(1.-abs(clamp(l,0.,1.)*2.-1.)*.7); c+=n*grain*.22*w; }
 if(inF>.5&&surround>.5){ if(peaking>.5){ float z=linZ(tDepth,uv,near,far); vec2 px=1./res; vec3 e=abs(texture2D(tColor,uv+vec2(px.x,0)).rgb-texture2D(tColor,uv-vec2(px.x,0)).rgb)+abs(texture2D(tColor,uv+vec2(0,px.y)).rgb-texture2D(tColor,uv-vec2(0,px.y)).rgb); float ed=dot(e,vec3(.33))/(dot(texture2D(tColor,uv).rgb,vec3(.33))+.05); float k=abs(1.-focus/z)*cocScale; c=mix(c,vec3(1.,.15,.1),smoothstep(.25,.6,ed)*(1.-smoothstep(1.,2.2,k))); }
  if(zebra>.5&&min(c.r,min(c.g,c.b))>.985) c=mix(c,vec3(.05),step(.5,fract((gl_FragCoord.x+gl_FragCoord.y+time*30.)/12.))*.7); }
 c+=(h21(gl_FragCoord.xy+time)-.5)/255.; if(surround>.5&&inF<.5) c=c*.16; gl_FragColor=vec4(clamp(c,0.,1.),1.); }`;
