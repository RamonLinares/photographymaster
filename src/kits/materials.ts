/** Procedural PBR materials. See docs/kits/arch.md. */
import * as THREE from 'three';
import { bake, bakeLog, macroTexture, prewarm } from './arch/texgen';
import { SURF } from './arch/surfaces';

export type MatName = 'asphalt' | 'asphalt-wet' | 'cobble' | 'paving' | 'concrete' | 'brick' | 'brick-painted' | 'plaster' | 'stucco' | 'marble' | 'tile-white' | 'tile-floor' | 'wood-planks' | 'wood-floor' | 'wood-dark' | 'wood-table' | 'metal-painted' | 'metal-brushed' | 'metal-rust' | 'corrugated' | 'glass' | 'fabric' | 'leather' | 'canvas-awning' | 'grass' | 'dirt' | 'sand' | 'gravel' | 'rock' | 'paper' | 'plastic' | 'gold' | 'chalkboard' | 'tar' | 'roof-tile' | 'zinc' | 'ashlar';
export interface MatOpts {
  /** the average colour the surface will have (texture is re-tinted so its mean equals this) */ color?: number;
  /** metres per tile. Setting it switches from the mesh's own UVs to automatic metric projection */ scale?: number;
  roughness?: number; /** 0..1 damp -> puddles */ wet?: number;
  /** project from world position (static ground/walls that must line up). Default false: object space, does not swim on moving objects */ worldUV?: boolean;
  /** 'uv' mesh UVs, one tile per 0..1; 'metric' mesh UVs are metres; 'local' / 'world' automatic projection */ proj?: 'uv' | 'metric' | 'local' | 'world';
  /** multiply by geometry vertex colours (they then ARE the average colour); a 4-component colour uses alpha as 1-grime */ vertexColors?: boolean;
  normalScale?: number; /** share of large-scale colour variation, default per material */ macro?: number; side?: THREE.Side; envMapIntensity?: number;
}
const cache = new Map<string, THREE.MeshStandardMaterial>();

/** planar reflection inputs for wet surfaces, driven by WetReflections (architecture.ts) */
export const wetReflection = { kRT: { value: null as THREE.Texture | null }, kRM: { value: new THREE.Matrix4() }, kRP: { value: new THREE.Vector4(0, 0, 0, 0) } /* plane y, on, max mip, time */ };
export const WET_REFLECT_PARS = 'uniform sampler2D kRT;uniform mat4 kRM;uniform vec4 kRP;';
/** needs varying vec3 vKW (world position); put after lights_fragment_end */
export const WET_REFLECT_MAIN = `if(kRP.y>.5&&abs(vKW.y-kRP.x)<.35){vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz);float dv=distance(cameraPosition,vKW);vec4 rp=kRM*vec4(vKW.x+wn.x*(.9+dv*.10),kRP.x,vKW.z+wn.z*(.9+dv*.10),1.);vec2 ru=rp.xy/rp.w;float rg=material.roughness;float ld=clamp(rg*9.,0.,kRP.z);
 vec3 rc=vec3(0);float s=.0035+rg*.05;for(int i=0;i<5;i++){float o=(float(i)-2.)*.5;rc+=min(textureLod(kRT,clamp(ru+vec2(0.,o*s*1.6),.002,.998),ld).rgb,vec3(12.));}rc*=.2;
 float k=step(.98,wn.y+.4)*smoothstep(.62,.30,rg);reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,rc*EnvironmentBRDF(normal,normalize(vViewPosition),material.specularColor,material.specularF90,rg),k);}`;
/** Shared world-aware shading: metric projection, tile breaking, macro variation, grime, wetness. Usable on your own MeshStandardMaterial (needs a map). */
export function enhanceMaterial(m: THREE.MeshStandardMaterial, o: { proj?: MatOpts['proj']; tile?: [number, number]; notile?: boolean; macro?: number; wet?: number; heightInB?: boolean; meanH?: number; grime?: boolean }) {
  const proj = { uv: 0, metric: 1, local: 2, world: 3 }[o.proj ?? 'uv']; m.defines = { ...m.defines, K_PROJ: proj };
  if (o.notile) m.defines.K_NOTILE = ''; if (o.wet) m.defines.K_WET = ''; if (o.grime) m.defines.K_GRIME = ''; if (o.heightInB) m.defines.K_HB = '';
  const t = o.tile ?? [1, 1]; const u = { kMacroT: { value: macroTexture() }, kH: { value: o.meanH ?? .5 }, kT: { value: new THREE.Vector4(1 / t[0], 1 / t[1], o.macro ?? .2, o.wet ?? 0) } }; m.userData.k = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, o.wet ? wetReflection : {});
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
varying vec3 vKP;varying vec3 vKN;varying vec3 vKW;`).replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 kp=vec4(transformed,1.);vec3 kn=objectNormal;
#ifdef USE_INSTANCING
 kp=instanceMatrix*kp;kn=mat3(instanceMatrix)*kn;
#endif
 vec4 kw=modelMatrix*kp;vKW=kw.xyz;
#if K_PROJ==3
 vKP=kw.xyz;vKN=mat3(modelMatrix)*kn;
#else
 vec3 ks=vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));vKP=kp.xyz*ks;vKN=kn/ks;
#endif
}`);
    const T = (s: string) => s.replace(/texture2D\(\s*(\w+)\s*,\s*v\w+Uv\s*\)/g, 'kTex($1)');
    const C = THREE.ShaderChunk;
    sh.fragmentShader = sh.fragmentShader.replace('#include <uv_pars_fragment>', `#include <uv_pars_fragment>
varying vec3 vKP;varying vec3 vKN;varying vec3 vKW;uniform sampler2D kMacroT;uniform vec4 kT;uniform float kH;
#ifdef K_WET
${WET_REFLECT_PARS}
#endif
vec2 kUv,kM,kDx,kDy;vec3 kMx,kMy;float kG=0.,kPud=0.,kDamp=0.;
vec2 kRaw(){
#ifdef USE_MAP
 return vMapUv;
#else
 return vec2(0.);
#endif
}
void kSetup(){
#if K_PROJ==0
 kUv=kRaw();kM=kUv/kT.xy;
#elif K_PROJ==1
 kM=kRaw();kUv=kM*kT.xy;
#else
 vec3 n=normalize(vKN);if(abs(n.y)>.72)kM=vec2(vKP.x,-vKP.z);else{float a=floor((atan(n.x,n.z)+.13)/.392699+.5)*.392699;kM=vec2(vKP.x*cos(a)-vKP.z*sin(a),vKP.y);}kUv=kM*kT.xy;
#endif
 kDx=dFdx(kUv);kDy=dFdy(kUv);kMx=texture2D(kMacroT,kM*vec2(.071,.083)+.13).rgb;kMy=texture2D(kMacroT,kM*.31+.57).rgb;}
vec4 kTex(sampler2D s){
#ifdef K_NOTILE
 float k=kMx.g*9.,i=floor(k),f=fract(k);vec2 oa=fract(sin(vec2(3.,7.)*i)*43.7),ob=fract(sin(vec2(3.,7.)*(i+1.))*43.7);
 return mix(textureGrad(s,kUv+oa,kDx,kDy),textureGrad(s,kUv+ob,kDx,kDy),smoothstep(.35,.65,f));
#else
 return texture2D(s,kUv);
#endif
}`).replace('#include <map_fragment>', `kSetup();
${T(C.map_fragment)}
{ float a=(kMx.r-.5)*1.3+(kMy.r-.5)*.9;diffuseColor.rgb*=max(0.,1.+a*kT.z*2.2)*mix(vec3(1.),vec3(1.05,1.,.93),clamp((kMx.b-.45)*kT.z*8.,-1.,1.)); }
#ifdef K_GRIME
 { float st=texture2D(kMacroT,kM*vec2(.9,.055)+.31).g;kG=clamp((1.-vColor.a)*mix(.35,1.5,smoothstep(.32,.68,st))*mix(.75,1.25,kMy.g),0.,1.);diffuseColor.rgb*=mix(vec3(1.),vec3(.33,.295,.25),kG); }
#endif`).replace('#include <roughnessmap_fragment>', `${T(C.roughnessmap_fragment)}
 roughnessFactor=clamp(roughnessFactor*(1.+(kMy.b-.5)*.5)+kG*.2,.02,1.);
#ifdef K_WET
 { float hgt=kH;
#if defined(USE_ROUGHNESSMAP) && defined(K_HB)
 hgt=texelRoughness.b;
#endif
 float w=kT.w;kDamp=smoothstep(0.,.5,w+(kMx.r-.5)*.5);float lv=(kMx.g-.5)*1.5+(kMy.r-.5)*.45+(w-.80)*1.15;kPud=smoothstep(-.02,.05,lv-(hgt-kH)*.32)*step(.001,w);
 diffuseColor.rgb*=mix(1.,.52,max(kDamp,kPud));roughnessFactor=mix(roughnessFactor,mix(roughnessFactor*.42,.05,kPud),max(kDamp,kPud)); }
#endif`).replace('#include <metalnessmap_fragment>', T(C.metalnessmap_fragment)).replace('#include <normal_fragment_maps>', `${T(C.normal_fragment_maps).replace(/vNormalMapUv/g, 'kUv')}
#ifdef K_WET
 normal=normalize(mix(normal,nonPerturbedNormal,max(kPud*.985,kDamp*.35)));
#endif`).replace('#include <normal_fragment_begin>', C.normal_fragment_begin.replace(/vNormalMapUv/g, 'kUv')).replace('#include <aomap_fragment>', T(C.aomap_fragment)).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#ifdef K_WET
 ${WET_REFLECT_MAIN}
#endif`);
  };
  m.customProgramCacheKey = () => 'k3' + JSON.stringify(m.defines); return m;
}

export function mat(name: MatName, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = name + JSON.stringify(o); const hit = cache.get(key); if (hit) return hit;
  let base = name as string, wet = o.wet ?? 0; if (name === 'asphalt-wet') { base = 'asphalt'; wet = o.wet ?? .75; }
  const s = SURF[base], b = bake(base); const proj = o.proj ?? (o.worldUV ? 'world' : o.scale ? 'local' : 'uv'); const k = o.scale ? o.scale / s.tile[0] : 1;
  const m = new THREE.MeshStandardMaterial({ map: b.map, normalMap: b.normalMap, roughnessMap: b.orm, aoMap: b.orm, aoMapIntensity: .85, roughness: o.roughness !== undefined ? o.roughness / .8 : 1, metalness: s.metal ? 1 : 0, side: o.side ?? THREE.FrontSide, envMapIntensity: o.envMapIntensity ?? 1 });
  if (s.metal) m.metalnessMap = b.orm; const ns = o.normalScale ?? 1; m.normalScale.set(ns, ns);
  if (o.vertexColors) { m.vertexColors = true; m.color.setRGB(1 / b.avg.r, 1 / b.avg.g, 1 / b.avg.b); } else if (o.color !== undefined) { const c = new THREE.Color(o.color); m.color.setRGB(Math.min(4, c.r / b.avg.r), Math.min(4, c.g / b.avg.g), Math.min(4, c.b / b.avg.b)); }
  if (name === 'glass') { m.transparent = true; m.opacity = .16; m.depthWrite = false; m.normalMap = null; m.aoMap = null; m.roughness = o.roughness ?? 1; m.envMapIntensity = o.envMapIntensity ?? 1.6; }
  enhanceMaterial(m, { proj, tile: [s.tile[0] * k, s.tile[1] * k], notile: s.notile && (s.tile[0] * k > .5), macro: o.macro ?? s.macro, wet, heightInB: !s.metal, meanH: b.meanH, grime: o.vertexColors });
  m.name = name; m.userData.shared = true; cache.set(key, m); return m;
}
/** parallel non-blocking shader compile + bake. `await prewarmMaterials(['asphalt','brick'])` at the start of a stage build. */
export function prewarmMaterials(names: MatName[]) { return prewarm(names.map(n => (n === 'asphalt-wet' ? 'asphalt' : n))); }
/** the raw texture set, for custom shaders (terrain splatting): map sRGB; normalMap; orm = AO, roughness, height(0..1) or metalness; tile size in metres */
export function materialTextures(name: MatName) { const s = SURF[name], b = bake(name); return { map: b.map, normalMap: b.normalMap, orm: b.orm, tile: s.tile, avg: b.avg.clone() }; }
export const materialBakeTimes = bakeLog;

// ---------- canvas helpers ----------
export interface TexOpts { srgb?: boolean; repeat?: boolean; mipmaps?: boolean; anisotropy?: number; shared?: boolean }
export function makeTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, o: TexOpts = {}): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = o.anisotropy ?? 8; if (o.mipmaps === false) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; } if (o.shared) t.userData.shared = true; return t;
}
/** height (0..1 floats, or a canvas read as luminance) -> tangent normal map. strength = height amplitude in pixels */
export function heightToNormal(src: Float32Array | HTMLCanvasElement, w: number, h: number, strength = 4, wrap = true): THREE.DataTexture {
  let H: Float32Array; if (src instanceof HTMLCanvasElement) { const d = src.getContext('2d')!.getImageData(0, 0, w, h).data; H = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[(h - 1 - y) * w + x] = d[(y * w + x) * 4] / 255; } else H = src;
  const out = new Uint8Array(w * h * 4); const X = (x: number) => wrap ? (x + w) % w : Math.max(0, Math.min(w - 1, x)), Y = (y: number) => wrap ? (y + h) % h : Math.max(0, Math.min(h - 1, y));
  for (let y = 0; y < h; y++) { const y0 = Y(y - 1) * w, y1 = Y(y + 1) * w, yc = y * w; for (let x = 0; x < w; x++) { const x0 = X(x - 1), x1 = X(x + 1); const dx = ((H[yc + x1] - H[yc + x0]) * 2 + H[y0 + x1] - H[y0 + x0] + H[y1 + x1] - H[y1 + x0]) * strength / 8, dy = ((H[y1 + x] - H[y0 + x]) * 2 + H[y1 + x0] - H[y0 + x0] + H[y1 + x1] - H[y0 + x1]) * strength / 8; const l = 1 / Math.hypot(dx, dy, 1), i = (yc + x) * 4; out[i] = (-dx * l * .5 + .5) * 255; out[i + 1] = (-dy * l * .5 + .5) * 255; out[i + 2] = (l * .5 + .5) * 255; out[i + 3] = 255; } }
  const t = new THREE.DataTexture(out, w, h); t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
export type SignFont = 'serif' | 'sans' | 'condensed' | 'script' | 'slab' | 'mono' | 'round' | 'hand' | 'display';
export const FONTS: Record<SignFont, string> = { serif: 'Didot, "Bodoni 72", Georgia, "Times New Roman", serif', sans: '"Helvetica Neue", Helvetica, Arial, sans-serif', condensed: '"Avenir Next Condensed", "Arial Narrow", Impact, sans-serif', script: '"Snell Roundhand", "Brush Script MT", "Segoe Script", cursive', slab: 'Rockwell, "American Typewriter", "Courier New", serif', mono: 'Menlo, Consolas, monospace', round: '"Arial Rounded MT Bold", "Avenir Next", Verdana, sans-serif', hand: '"Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive', display: 'Copperplate, "Gill Sans", Optima, Palatino, serif' };
export interface SignStyle { w?: number; h?: number; bg?: string | null; fg?: string; font?: SignFont; weight?: string; border?: string; sub?: string; kind?: 'painted' | 'neon' | 'enamel' | 'chalk' | 'led' | 'plain'; spacing?: number; wear?: number; stripe?: string }
/** draws a sign into any 2D context region */
export function drawSign(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, s: SignStyle = {}) {
  const kind = s.kind ?? 'painted', fg = s.fg ?? (kind === 'chalk' ? '#e9e6da' : '#f3ead2'); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const bg = s.bg === undefined ? (kind === 'chalk' ? '#23282a' : kind === 'neon' || kind === 'led' ? '#0c0c10' : '#1f3b34') : s.bg; if (bg) { g.fillStyle = bg; g.fillRect(x, y, w, h); if (kind !== 'plain' && kind !== 'led') { const l = g.createLinearGradient(0, y, 0, y + h); l.addColorStop(0, 'rgba(255,255,255,.07)'); l.addColorStop(.5, 'rgba(0,0,0,0)'); l.addColorStop(1, 'rgba(0,0,0,.16)'); g.fillStyle = l; g.fillRect(x, y, w, h); } }
  if (s.stripe) { g.fillStyle = s.stripe; g.fillRect(x, y + h * .86, w, h * .06); } if (s.border) { g.strokeStyle = s.border; g.lineWidth = h * .022; const p = h * .07; g.strokeRect(x + p, y + p, w - 2 * p, h - 2 * p); g.lineWidth = h * .008; g.strokeRect(x + p * 1.55, y + p * 1.55, w - 3.1 * p, h - 3.1 * p); }
  const lines = text.split('\n'), subH = s.sub ? .2 : 0; const fam = FONTS[s.font ?? 'serif'], wt = s.weight ?? (s.font === 'serif' || s.font === 'script' ? '600' : '700'); const area = h * (.74 - subH), lh = area / lines.length; let fs = lh * .84; (g as any).letterSpacing = '0px'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const setF = (z: number) => { g.font = `${wt} ${z}px ${fam}`; (g as any).letterSpacing = `${(s.spacing ?? .03) * z}px`; }; setF(fs); const mw = Math.max(...lines.map(l => g.measureText(l).width)); if (mw > w * .86) { fs *= w * .86 / mw; setF(fs); }
  lines.forEach((l, i) => { const cx = x + w / 2, cy = y + h * (.5 - subH * .62) + (i - (lines.length - 1) / 2) * lh;
    if (kind === 'neon') { g.lineJoin = 'round'; for (const [bl, a, lw] of [[.5, .5, .10], [.2, .8, .07]] as const) { g.shadowColor = fg; g.shadowBlur = fs * bl; g.globalAlpha = a; g.strokeStyle = fg; g.lineWidth = fs * lw; g.strokeText(l, cx, cy); } g.shadowBlur = 0; g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = fs * .022; g.strokeText(l, cx, cy); }
    else { if (kind === 'enamel' || kind === 'painted') { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillText(l, cx + fs * .025, cy + fs * .035); } g.fillStyle = fg; g.fillText(l, cx, cy); if (kind === 'chalk') { g.globalAlpha = .35; g.strokeStyle = fg; g.lineWidth = 1; g.strokeText(l, cx + 1, cy + 1); g.globalAlpha = 1; } } });
  if (s.sub) { setF(h * .115); (g as any).letterSpacing = `${h * .02}px`; g.fillStyle = fg; g.globalAlpha = .85; g.fillText(s.sub, x + w / 2, y + h * .80, w * .84); g.globalAlpha = 1; }
  if (kind === 'led') { g.fillStyle = 'rgba(0,0,0,.55)'; const p = Math.max(3, h / 24); for (let a = 0; a < w; a += p) g.fillRect(x + a, y, p * .3, h); for (let a = 0; a < h; a += p) g.fillRect(x, y + a, w, p * .3); }
  const wear = s.wear ?? (kind === 'painted' ? .5 : kind === 'chalk' ? .8 : 0); if (wear > 0) { let sd = 7 + text.length * 131 + text.charCodeAt(0) * 17; const R = () => ((sd = (sd * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 90 * wear; i++) { g.globalAlpha = .03 + .06 * R(); g.fillStyle = R() > .5 ? '#000' : kind === 'chalk' ? '#fff' : '#b9a98c'; const r = h * (.02 + .2 * R() * R()); g.beginPath(); g.ellipse(x + R() * w, y + R() * h, r * (1 + 3 * R()), r * .5, R() * 3, 0, 7); g.fill(); } }
  g.restore();
}
const signs = new Map<string, THREE.CanvasTexture>();
/** cached sign texture; aspect from style.w/h (default 1024x256). kind 'neon'/'led' textures suit emissiveMap */
export function signTexture(text: string, style: SignStyle = {}): THREE.CanvasTexture { const k = text + JSON.stringify(style); let t = signs.get(k); if (!t) { const w = style.w ?? 1024, h = style.h ?? 256; t = makeTexture(w, h, g => drawSign(g, 0, 0, w, h, text, style), { shared: true }); signs.set(k, t); } return t; }
