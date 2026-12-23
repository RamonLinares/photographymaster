/** GPU texture bakery: renders procedural surfaces in a private WebGL2 context, hands them over as ImageBitmaps. */
import * as THREE from 'three';
import { AVG } from './averages';
import { MACRO, NOISE_GLSL, SURF, type Surface } from './surfaces';

export interface BakedSet { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture; /** linear average albedo */ avg: THREE.Color; /** mean of height/hr */ meanH: number }
const VS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const HEAD = `#version 300 es
precision highp float;precision highp int;`;
interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
let gl: WebGL2RenderingContext | null = null, cv: OffscreenCanvas; let finalP: Prog | null = null; const progs = new Map<string, Prog>();
interface Tgt { size: number; a: WebGLTexture; h: WebGLTexture; fb: WebGLFramebuffer; mipFb: WebGLFramebuffer }
const targets = new Map<number, Tgt>();

function ctx() {
  if (gl) return gl; cv = new OffscreenCanvas(1024, 1024);
  gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, premultipliedAlpha: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext;
  if (!gl) throw new Error('texgen: WebGL2 unavailable'); gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('KHR_parallel_shader_compile'); gl.bindVertexArray(gl.createVertexArray()); return gl;
}
function link(fs: string, names: string[]): Prog {
  const g = ctx(), p = g.createProgram()!; for (const [t, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, fs]] as const) { const sh = g.createShader(t)!; g.shaderSource(sh, s); g.compileShader(sh); g.attachShader(p, sh); (p as any)['s' + t] = sh; }
  g.linkProgram(p); return { p, u: new Proxy({} as any, { get: (o, k: string) => (k in o ? o[k] : (o[k] = g.getUniformLocation(p, k))) }) };
}
function check(pr: Prog, name: string) { const g = ctx(); if (!g.getProgramParameter(pr.p, g.LINK_STATUS)) { const s = (pr.p as any)['s' + g.FRAGMENT_SHADER]; throw new Error(`texgen ${name}: ${g.getShaderInfoLog(s) || g.getProgramInfoLog(pr.p)}`); } }
const FINAL = HEAD + `
uniform sampler2D A,B;uniform int mode;uniform vec2 px;uniform float S,hr,aoK;uniform bool metal;out vec4 o;
float hh(ivec2 p,int n){return texelFetch(B,(p+n*4)%n,0).x;}
void main(){int n=int(S);ivec2 p=ivec2(gl_FragCoord.xy);p.y=n-1-p.y;vec4 b=texelFetch(B,p,0);
 if(mode==0){vec2 d;d.x=(hh(p+ivec2(1,0),n)-hh(p-ivec2(1,0),n))*2.+hh(p+ivec2(1,1),n)-hh(p+ivec2(-1,1),n)+hh(p+ivec2(1,-1),n)-hh(p+ivec2(-1,-1),n);d.y=(hh(p+ivec2(0,1),n)-hh(p-ivec2(0,1),n))*2.+hh(p+ivec2(1,1),n)-hh(p+ivec2(1,-1),n)+hh(p+ivec2(-1,1),n)-hh(p+ivec2(-1,-1),n);
  vec3 N=normalize(vec3(-d/(8.*px)*aoK,1.));o=vec4(N*.5+.5,1);return;}
 float ao=0.;for(int i=0;i<18;i++){float a=float(i)*2.39996,r=1.5+float(i)*float(i)*.075*S/1024.;vec2 q=vec2(cos(a),sin(a))*r;float dz=hh(p+ivec2(round(q)),n)-b.x;ao+=clamp(dz/(length(q*px)+1e-5),0.,1.6);}ao=clamp(1.-ao/18.*1.5,.25,1.);
 if(mode==1){vec3 c=texelFetch(A,p,0).rgb*mix(1.,ao,.5);o=vec4(pow(c,vec3(1./2.2)),1);return;}
 o=vec4(ao,b.y,metal?b.z:clamp(b.x/hr,0.,1.),1);}`;
function surfSrc(name: string, s: Surface | null) { return HEAD + `
uniform float S;layout(location=0) out vec4 oA;layout(location=1) out vec4 oB;const vec2 TILE=vec2(${(s?.tile[0] ?? 1).toFixed(4)},${(s?.tile[1] ?? 1).toFixed(4)});${NOISE_GLSL}
${s ? `void surf(vec2 uv,out vec3 c,out float h,out float r,out float m){${s.glsl}\n}` : MACRO}
void main(){vec3 c;float h,r,m;surf(gl_FragCoord.xy/S,c,h,r,m);oA=vec4(pow(clamp(c,0.,1.),vec3(2.2)),1);oB=vec4(h,clamp(r,.02,1.),m,1);}`; }
function program(name: string) { let p = progs.get(name); if (!p) { p = link(surfSrc(name, name === '_macro' ? null : SURF[name]), []); progs.set(name, p); } return p; }
function final() { return (finalP ??= link(FINAL, [])); }
function target(size: number): Tgt {
  let t = targets.get(size); if (t) return t; const g = ctx(); const mk = (f: number, m: boolean) => { const x = g.createTexture()!; g.bindTexture(g.TEXTURE_2D, x); g.texStorage2D(g.TEXTURE_2D, m ? Math.log2(size) + 1 : 1, f, size, size); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST); return x; };
  const a = mk(g.RGBA16F, true), h = mk(g.RGBA32F, false), fb = g.createFramebuffer()!, mipFb = g.createFramebuffer()!;
  g.bindFramebuffer(g.FRAMEBUFFER, fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, a, 0); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT1, g.TEXTURE_2D, h, 0); g.drawBuffers([g.COLOR_ATTACHMENT0, g.COLOR_ATTACHMENT1]);
  g.bindFramebuffer(g.FRAMEBUFFER, mipFb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, a, Math.log2(size)); t = { size, a, h, fb, mipFb }; targets.set(size, t); return t;
}
function wrap(bmp: ImageBitmap, srgb: boolean) { const t = new THREE.Texture(bmp as any); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.userData.shared = true; t.needsUpdate = true; return t; }
function run(name: string, s: Surface | null, size: number) {
  const g = ctx(), t = target(size), p = program(name); check(p, name); if (cv.width !== size) { cv.width = cv.height = size; } g.viewport(0, 0, size, size); g.disable(g.BLEND);
  g.bindFramebuffer(g.FRAMEBUFFER, t.fb); g.useProgram(p.p); g.uniform1f(p.u.S, size); g.drawArrays(g.TRIANGLES, 0, 3);
  g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, t.h); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, t.a); g.generateMipmap(g.TEXTURE_2D);
  const f = final(); check(f, 'final'); g.useProgram(f.p); g.uniform1i(f.u.A, 0); g.uniform1i(f.u.B, 1); g.uniform1f(f.u.S, size); g.uniform2f(f.u.px, (s?.tile[0] ?? 1) / size, (s?.tile[1] ?? 1) / size); g.uniform1f(f.u.hr, s?.hr ?? 1); g.uniform1i(f.u.metal, s?.metal ? 1 : 0); g.uniform1f(f.u.aoK, s?.ns ?? 1);
  const out = (mode: number) => { g.bindFramebuffer(g.FRAMEBUFFER, null); g.uniform1i(f.u.mode, mode); g.drawArrays(g.TRIANGLES, 0, 3); return cv.transferToImageBitmap(); };
  return { t, out };
}
function measure(g: WebGL2RenderingContext, t: Tgt, hr: number) {
  const px = new Float32Array(4); g.bindFramebuffer(g.FRAMEBUFFER, t.mipFb); g.readPixels(0, 0, 1, 1, g.RGBA, g.FLOAT, px); const all = new Float32Array(t.size * t.size * 4); g.bindFramebuffer(g.FRAMEBUFFER, t.fb); g.readBuffer(g.COLOR_ATTACHMENT1); g.readPixels(0, 0, t.size, t.size, g.RGBA, g.FLOAT, all); g.readBuffer(g.COLOR_ATTACHMENT0);
  let h = 0; for (let i = 0; i < all.length; i += 4) h += all[i]; return [...px.slice(0, 3), h / (t.size * t.size) / hr].map(x => +x.toFixed(4));
}
/** developer tool: returns the content of averages.ts */
export function dumpAverages() { const g = ctx(), o: Record<string, number[]> = {}; for (const n of Object.keys(SURF)) o[n] = measure(g, run(n, SURF[n], SURF[n].size).t, SURF[n].hr); return o; }
const sets = new Map<string, BakedSet>(); export const bakeLog: Record<string, number> = {};
export function bake(name: string): BakedSet {
  let b = sets.get(name); if (b) return b; const s = SURF[name]; if (!s) throw new Error('unknown material ' + name); const t0 = performance.now();
  const g = ctx(), { t, out } = run(name, s, s.size); const map = wrap(out(1), true), normalMap = wrap(out(0), false), orm = wrap(out(2), false);
  // precomputed (averages.ts) so that no synchronous GPU readback is needed; regenerate with dumpAverages() after changing a surface
  const v = AVG[name] ?? measure(g, t, s.hr); b = { map, normalMap, orm, avg: new THREE.Color(v[0], v[1], v[2]), meanH: v[3] };
  sets.set(name, b); bakeLog[name] = +(performance.now() - t0).toFixed(1); return b;
}
let macro: THREE.Texture | null = null;
/** RGB = three independent tileable fbm fields */
export function macroTexture() { if (!macro) { const { t, out } = run('_macro', null, 512); const g = ctx(); const f = finalP!; g.uniform1f(f.u.aoK, 0); macro = wrap(out(1), false); void t; } return macro; }
/** compile shaders in parallel without blocking; call at stage start with the materials you will use */
export async function prewarm(names: string[]) {
  const g = ctx(), ext = g.getExtension('KHR_parallel_shader_compile'); const ps = [...new Set([...names.filter(n => SURF[n] && !sets.has(n)), '_macro'])]; final(); const list = ps.map(program); if (ext) for (let i = 0; i < 400 && !list.every(p => g.getProgramParameter(p.p, ext.COMPLETION_STATUS_KHR)); i++) await new Promise(r => setTimeout(r, 4));
  macroTexture(); for (const n of ps) if (n !== '_macro') { bake(n); await new Promise(r => setTimeout(r, 0)); }
}
