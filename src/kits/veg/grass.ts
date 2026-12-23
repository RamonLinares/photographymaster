/** GPU grass: patches of curved blades in tiles that follow the camera, three density rings that cross-fade without popping. */
import * as THREE from 'three';
import { Geo, WIND_GLSL, leafMaterial, wind, windClock } from './mats';
import { clamp, h2 } from './noise';
import { macroTexture } from '../terrain';

export type MeadowFlower = 'daisy' | 'poppy' | 'buttercup' | 'cornflower' | 'lupin' | 'clover' | 'gentian' | 'seed';
export interface GrassOpts {
  /** world rectangle, or a half-size around the origin */ area: { minX: number; maxX: number; minZ: number; maxZ: number } | number;
  heightAt: (x: number, z: number) => number;
  /** blades per m² next to the camera (default 320) */ density?: number; /** metres (default 0.35) */ height?: number; color?: number; tip?: number; /** dead straw colour and share 0..1 */ dry?: number; dryness?: number;
  /** 0..1 */ wind?: number; /** 0 none .. 1 full, scales density and height */ mask?: (x: number, z: number) => number;
  flowers?: { kind: MeadowFlower; /** per m² */ density: number; color?: number; /** patchiness 0..1 */ patch?: number; height?: number }[];
  /** visible radius, metres (default 110) */ range?: number; quality?: { density: number }; /** blade width in metres */ width?: number; seed?: number; /** 0 short lawn look .. 1 wild clumps */ clump?: number; /** accepted for compatibility, unused */ cards?: boolean;
  /** keep only the nearest 1 or 2 of the 3 blade rings; the stage covers the distance itself (default 3) */ rings?: number;
}
const PARS = /* glsl */`
attribute vec4 aB; 
#ifdef FLOWERS
attribute vec4 aHead,aFl;
#endif
varying vec4 vG; varying vec3 vGN; uniform sampler2D tG,tMacro; uniform vec4 uGA; uniform vec3 uCam; uniform vec4 uRing; uniform vec4 uSz; uniform vec3 uCol,uTip,uDry; uniform vec4 uMix; uniform float uZoom; varying vec3 vGC; vec3 gP;`;
const NORMAL = /* glsl */`
 vec2 org=modelMatrix[3].xz; float th=wh(org*.37+uMix.w); vec2 q=aB.xy; if(th>.5) q=q.yx; if(fract(th*7.)>.5) q.x=1.-q.x; if(fract(th*13.)>.5) q.y=1.-q.y; vec2 b=org+q*uSz.x; float r1=wh(b*17.3),r2=wh(b.yx*9.1+4.),r3=wh(b*5.7+9.);
 vec2 guv=(b-uGA.xy)/uGA.zw; vec2 gs=texture2D(tG,guv).rg; float inside=step(0.,min(min(guv.x,guv.y),min(1.-guv.x,1.-guv.y)));
 vec2 e=vec2(1.2,0.); vec3 gn=normalize(vec3(texture2D(tG,guv-e.xy/uGA.zw).r-texture2D(tG,guv+e.xy/uGA.zw).r,2.4,texture2D(tG,guv-e.yx/uGA.zw).r-texture2D(tG,guv+e.yx/uGA.zw).r));
 vec3 gpos=vec3(b.x,gs.x,b.y); float d=distance(gpos,uCam); float fade=smoothstep(uRing.x,uRing.y,d)*(1.-smoothstep(uRing.z,uRing.w,d));
 vec4 n1=texture2D(tMacro,b*.029),n2=texture2D(tMacro,b*.0093+.3); float patchy=clamp((n1.b-.5)*1.9+.5,0.,1.); float big=clamp((n2.r-.5)*2.+.5,0.,1.); float keep=inside*gs.y*fade;
 #ifdef FLOWERS
 float dens=mix(1.,smoothstep(.42,.62,(texture2D(tMacro,b*.021+aFl.z*.37).g-.5)*1.8+.5)*1.6,aFl.w); keep*=dens;
 #endif
 float sc=smoothstep(aB.z-.02,aB.z+.12,keep*1.14); sc*=smoothstep(.12,.42,d);
 float cl=uMix.z; vec2 cc=floor(b*2.2+r1*.7); float ch=wh(cc),ca=wh(cc+7.)*6.283;
 #ifdef FLOWERS
 float H=aFl.x*(.75+.5*r1)*sc; vec2 lean=(vec2(r2,r3)-.5)*.5;
 #else
 float H=uSz.y*(.5+.65*r1)*mix(1.,.45+.75*patchy+.35*ch,cl)*mix(1.,.65+.7*big,cl)*sc*mix(.55,1.,gs.y); float sh=step(.62,aB.w); H*=1.-.6*sh; vec2 lean=(vec2(r2,r3)-.5)*(1.5+1.3*sh)*(1.+r1)+vec2(cos(ca),sin(ca))*.45*cl;
 #endif
 vec2 gq=b-uWindDir*uTime*(2.5+uWind*5.); gq=vec2(dot(gq,uWindDir),dot(gq,vec2(-uWindDir.y,uWindDir.x))*.45); float gu=smoothstep(.36,.68,texture2D(tMacro,gq*.0125).r*.7+texture2D(tMacro,gq*.03).b*.3); float ph=uTime*(3.5+2.*r2)+r1*6.28+dot(b,vec2(.7,.5)); float flex=clamp(uSz.y*1.6,.25,1.2); vec2 wv=uWindDir*uWind*(.35+1.35*gu)*flex+vec2(sin(ph),cos(ph*.83))*(.03+.16*gu)*uWind*flex; vec2 bend=lean*.75+wv; float th2=max(length(bend),1e-3); vec2 bd=bend/th2; th2=min(th2,2.1);
 float t=position.y; float sx=sin(th2*t)/th2,cx=(1.-cos(th2*t))/th2; vec3 up=normalize(mix(vec3(0,1,0),gn,.35)); vec3 bdir=normalize(vec3(bd.x,0.,bd.y)-up*dot(up,vec3(bd.x,0.,bd.y))); vec3 spine=up*sx*H+bdir*cx*H; vec3 tang=normalize(up*cos(th2*t)+bdir*sin(th2*t));
 float fa=r3*6.283+ca*.2; vec3 side=vec3(cos(fa),0.,sin(fa)); vec3 toC=normalize(uCam-gpos-spine+1e-4); vec3 cs=normalize(cross(tang,toC)+1e-4); side=normalize(side*sign(dot(side,cs)+1e-5)*.75+cs*(.35+.65*smoothstep(4.,25.,d))); side=normalize(side-tang*dot(side,tang)); vec3 bn=normalize(cross(side,tang)); if(dot(bn,toC)<0.) bn=-bn;
 #ifdef FLOWERS
 if(aHead.w>.5){ float hs=aFl.y*(.75+.5*r2)*sc*(1.+smoothstep(12.,60.,d)*1.1); float c1=cos(fa),s1=sin(fa); vec3 h=aHead.xyz; h.xz=mat2(c1,-s1,s1,c1)*h.xz; vec3 tl=normalize(tang+vec3(r1-.5,0.,r3-.5)*.7); vec3 tx=normalize(cross(tl,vec3(0.,0.,1.))),tz=cross(tx,tl); gP=gpos+spine+(tx*h.x+tl*h.y+tz*h.z)*hs; vec3 nn=normal; nn.xz=mat2(c1,-s1,s1,c1)*nn.xz; objectNormal=normalize(tx*nn.x+tl*nn.y+tz*nn.z+vec3(0.,1e-4,0.)); vGC=color; vG=vec4(1.,0.,d,2.); }
 else {
 #endif
 float w=max(uSz.w*(.7+.6*r2),d*.00075/uZoom)*sc*(1.-pow(t,1.7)*.93);
 #ifdef FLOWERS
 w=max(.0016,d*.0006/uZoom)*sc;
 #endif
 gP=gpos-up*.03+spine+side*position.x*w; objectNormal=normalize(mix(bn+side*position.x*.7,gn,clamp(.42+d*.012,0.,.88)));
 float dry=step(1.-uMix.x*(.35+1.3*big),r2); vec3 c0=mix(uCol,uTip,clamp(t*.75+(patchy-.5)*.7+(r3-.5)*.35,0.,1.)); c0*=.78+.5*r1; c0*=mix(vec3(1.14,1.02,.72),vec3(.84,1.,1.02),clamp(big*1.3+(ch-.5)*.5,0.,1.)); vGC=mix(c0,uDry*(.7+.5*r1),dry*(.5+.5*t));
 vG=vec4(t,position.x,d,mix(.12,1.,smoothstep(0.,.7,t+smoothstep(10.,45.,d)*.4)));
 #ifdef FLOWERS
 vG.w=.8; vGC=color*(.8+.3*r1); }
 #endif
 vGN=gn;`;
const FRAG = /* glsl */`
 vec3 gcol=vGC; float rib=1.-smoothstep(.0,.22,abs(vG.y)); if(vG.w<1.5){ gcol*=1.-rib*.16*step(vG.z,9.)+.0; gcol*=vG.w; } diffuseColor.rgb*=gcol; gTrans=diffuseColor.rgb*(vG.w<1.5?mix(.5,1.35,vG.x):.8)*vec3(1.12,1.1,.62);`;

/** copies of a patch that draw only the first 1/4, 1/2, 3/4 (blades are stored in rank order) */
function variants(g: THREE.BufferGeometry) { const n = g.index!.count; return [0.25, 0.5, 0.75, 1].map(f => { const v = new THREE.BufferGeometry(); for (const k in g.attributes) v.setAttribute(k, g.attributes[k]); v.setIndex(g.index); v.setDrawRange(0, Math.ceil(n * f / 3) * 3); return v; }); }
function shuffle(n: number, seed: number) { const a = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(h2(i, 3, seed) * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function patchGeo(n: number, segs: number, seed: number) {
  const vpb = segs * 2 + 1, P = new Float32Array(n * vpb * 3), B = new Float32Array(n * vpb * 4), I = new (n * vpb > 65535 ? Uint32Array : Uint16Array)(n * (segs * 2 - 1) * 3); let k = 0, q = 0; const s = Math.ceil(Math.sqrt(n)), order = shuffle(n, seed);
  for (let bi = 0; bi < n; bi++) { const b = order[bi], c = b % s, r = (b / s) | 0, x = (c + h2(b, 1, seed)) / s, z = clamp((r + h2(b, 2, seed)) / Math.ceil(n / s), 0, 1), rank = (bi + 0.5) / n, r4 = h2(b, 4, seed), b0 = k;
    for (let i = 0; i <= segs; i++) for (const sd of i === segs ? [0] : [-1, 1]) { P[k * 3] = sd; P[k * 3 + 1] = Math.pow(i / segs, 0.9); B.set([x, z, rank, r4], k * 4); k++; }
    for (let i = 0; i < segs; i++) { const a = b0 + i * 2; if (i < segs - 1) { I.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; } else { I.set([a, a + 1, a + 2], q); q += 3; } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(P.length).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('aB', new THREE.BufferAttribute(B, 4)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}
const HEADS: Record<MeadowFlower, { color: number; size: number; h: number }> = { daisy: { color: 0xf6f4ee, size: 0.02, h: 0.75 }, poppy: { color: 0xd8210f, size: 0.034, h: 1.15 }, buttercup: { color: 0xf2c100, size: 0.012, h: 0.95 }, cornflower: { color: 0x3a55d6, size: 0.019, h: 1.05 }, lupin: { color: 0x6b4fc0, size: 0.03, h: 1.3 }, clover: { color: 0xc77fae, size: 0.014, h: 0.6 }, gentian: { color: 0x1f35c4, size: 0.02, h: 0.35 }, seed: { color: 0xc9b277, size: 0.02, h: 1.5 } };
/** tiny modelled heads (unit radius), merged with a stem */
function headGeo(kind: MeadowFlower, col: THREE.Color, G: Geo, seed: number, detail = 2) {
  const R = (i: number) => h2(i, 5, seed); const pet = (a: number, w: number, r0: number, r1: number, y0: number, y1: number, curl: number, k: number, c = col) => { const rows = detail === 2 ? 2 : 1, ids: number[] = []; for (let i = 0; i <= rows; i++) { const t = i / rows, r = r0 + (r1 - r0) * t, y = y0 + (y1 - y0) * t - curl * t * t, ww = w * Math.sin(Math.PI * (0.18 + 0.68 * t)); for (const s of [-1, 1]) { const x = Math.cos(a) * r - Math.sin(a) * ww * s, z = Math.sin(a) * r + Math.cos(a) * ww * s, sh = k * (0.72 + 0.33 * t); const ny = 1, nr = (y0 - y1) * 0.8; ids.push(G.v(x, y, z, Math.cos(a) * nr, ny, Math.sin(a) * nr, 0, 0, 0, 0, 0, 0, c.r * sh, c.g * sh, c.b * sh)); } } for (let i = 0; i < rows; i++) { const o = i * 2; G.quad(ids[o], ids[o + 1], ids[o + 3], ids[o + 2]); } };
  const dome = (r: number, y: number, h: number, c: THREE.Color, n = 6) => { const top = G.v(0, y + h, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, c.r, c.g, c.b); const ring: number[] = []; for (let i = 0; i < n; i++) { const a = i / n * 6.283; ring.push(G.v(Math.cos(a) * r, y, Math.sin(a) * r, Math.cos(a), 0.5, Math.sin(a), 0, 0, 0, 0, 0, 0, c.r * 0.6, c.g * 0.55, c.b * 0.5)); } for (let i = 0; i < n; i++) G.tri(top, ring[(i + 1) % n], ring[i]); };
  if (detail < 2) { const m = kind === 'lupin' || kind === 'seed'; if (detail === 0) { if (m) { const o = G.v(-0.4, -3, 0, 0, 1, 0.2, 0, 0, 0, 0, 0, 0, col.r, col.g, col.b); G.v(0.4, -3, 0.1, 0, 1, 0.2, 0, 0, 0, 0, 0, 0, col.r, col.g, col.b); G.v(0, 1, 0, 0, 1, 0.2, 0, 0, 0, 0, 0, 0, col.r, col.g, col.b); G.tri(o, o + 1, o + 2); } else for (const a of [0, 2.1, 4.2]) { const k = a ? 0.9 : 1.05, o = G.v(0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, col.r * k, col.g * k, col.b * k); G.v(Math.cos(a) * 0.95, 0.35, Math.sin(a) * 0.95, 0, 1, 0, 0, 0, 0, 0, 0, 0, col.r * k, col.g * k, col.b * k); G.v(Math.cos(a + 2.1) * 0.95, 0.35, Math.sin(a + 2.1) * 0.95, 0, 1, 0, 0, 0, 0, 0, 0, 0, col.r * k, col.g * k, col.b * k); G.tri(o, o + 2, o + 1); } return; }
    if (m) { for (let i = 0; i < 9; i++) { const t = i / 9; pet(i * 2.4, 0.3 * (1 - t * 0.5) * (kind === 'seed' ? 0.4 : 1), 0.05, 0.6 * (1 - t * 0.7) * (kind === 'seed' ? 0.6 : 1), -3.2 + t * 3.8, -2.6 + t * 4, 0, 0.8 + R(i) * 0.4); } return; } const n = kind === 'daisy' || kind === 'cornflower' ? 6 : 5, cup = kind === 'poppy' ? 0.7 : kind === 'daisy' ? 0.1 : 0.45; for (let i = 0; i < n; i++) pet(i / n * 6.283, 0.55, 0.12, 0.95, 0, cup, 0, 0.85 + R(i) * 0.25); dome(0.27, 0.06, 0.16, kind === 'poppy' ? new THREE.Color(0x16120f) : kind === 'cornflower' ? new THREE.Color(0x4a2d8c) : kind === 'clover' ? col : new THREE.Color(0xe6a500), 4); return; }
  const Y = new THREE.Color(0xe6a500), D = new THREE.Color(0x16120f);
  if (kind === 'daisy') { for (let i = 0; i < 13; i++) pet(i / 13 * 6.283, 0.17, 0.25, 0.95 + R(i) * 0.12, 0.05, 0.12, 0.12, 0.9 + R(i + 9) * 0.2); dome(0.32, 0.05, 0.16, Y, 7); }
  else if (kind === 'poppy') { for (let i = 0; i < 5; i++) pet(i / 5 * 6.283 + R(i) * 0.3, 0.72, 0.05, 0.95, 0, 0.7 + R(i) * 0.2, 0.15, 0.8 + R(i + 5) * 0.35); dome(0.17, 0.1, 0.25, D); }
  else if (kind === 'buttercup') { for (let i = 0; i < 5; i++) pet(i / 5 * 6.283, 0.6, 0.05, 0.95, 0, 0.5, 0, 1); dome(0.3, 0.1, 0.2, Y); }
  else if (kind === 'cornflower') { for (let i = 0; i < 9; i++) pet(i / 9 * 6.283, 0.3, 0.2, 0.8 + R(i) * 0.35, 0.1, 0.5, 0.1, 0.8 + R(i) * 0.4); dome(0.35, 0.1, 0.35, new THREE.Color(0x4a2d8c)); }
  else if (kind === 'gentian') { for (let i = 0; i < 5; i++) pet(i / 5 * 6.283, 0.5, 0.12, 0.95, 0.4, 0.75, 0.2, 1); for (let i = 0; i < 5; i++) pet(i / 5 * 6.283, 0.3, 0.1, 0.35, -0.7, 0.42, 0, 0.5); }
  else if (kind === 'clover') { for (let i = 0; i < 12; i++) pet(i * 2.4, 0.2, 0.1, 0.8, 0.1 + (i % 4) * 0.25, 0.3 + (i % 4) * 0.38, 0, 0.7 + R(i) * 0.4); }
  else if (kind === 'lupin') { for (let i = 0; i < 26; i++) { const t = i / 26, r = 0.62 * (1 - t * 0.8); const c = col.clone().lerp(new THREE.Color(0xe9dcff), R(i) * 0.25 + (1 - t) * 0.1); pet(i * 2.4, 0.26 * (1 - t * 0.5), 0.05, r, -3.4 + t * 4.6, -3.1 + t * 4.7, 0.05, 0.75 + R(i) * 0.4, c); } }
  else { for (let i = 0; i < 14; i++) { const t = i / 14; pet(i * 2.4, 0.07, 0.04, 0.3 * (1 - t * 0.6), -2.6 + t * 3, -2 + t * 3.2, 0, 0.8 + R(i) * 0.5); } }
}
type Fl = { kind: MeadowFlower; n: number; color: number; stem: number; h: number; size: number; salt: number; patch: number };
/** all kinds of a tile in one geometry; detail 2 full heads, 1 simple, 0 speck */
function flowerPatch(list: Fl[], detail: number, seed: number) {
  const P: number[] = [], N: number[] = [], B: number[] = [], Hd: number[] = [], C: number[] = [], F: number[] = [], I: number[] = []; const stm = new THREE.Color(); const items: { f: Fl; b: number; rk: number; hs: Geo[] }[] = [];
  list.forEach((f, fi) => { const hs = [0, 1, 2].map(k => { const G = new Geo(); headGeo(f.kind, new THREE.Color(f.color), G, seed + k, detail); return G; }); for (let b = 0; b < f.n; b++) items.push({ f, b, rk: h2(b, 13, seed + fi * 5), hs }); }); items.sort((a, b) => a.rk - b.rk);
  const segs = detail === 2 ? 3 : 1; for (const { f, b, rk, hs } of items) { const sd = seed + f.salt * 10, x = h2(b, 11, sd), z = h2(b, 12, sd); stm.set(f.stem); const o = P.length / 3; if (detail) { for (let i = 0; i <= segs; i++) for (const s of i === segs ? [0] : [-1, 1]) { P.push(s, i / segs, 0); N.push(0, 1, 0); B.push(x, z, rk, 0); Hd.push(0, 0, 0, 0); C.push(stm.r, stm.g, stm.b); F.push(f.h, f.size, f.salt, f.patch); } for (let i = 0; i < segs; i++) { const a = o + i * 2; if (i < segs - 1) I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else I.push(a, a + 1, a + 2); } }
    const G = hs[b % 3], o2 = P.length / 3; for (let i = 0; i < G.count; i++) { P.push(0, 1, 0); N.push(G.n[i * 3], G.n[i * 3 + 1], G.n[i * 3 + 2]); B.push(x, z, rk, 0); Hd.push(G.p[i * 3], G.p[i * 3 + 1], G.p[i * 3 + 2], 1); C.push(G.c[i * 3], G.c[i * 3 + 1], G.c[i * 3 + 2]); F.push(f.h, f.size, f.salt, f.patch); } for (const i of G.i) I.push(o2 + i); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4)); g.setAttribute('aHead', new THREE.Float32BufferAttribute(Hd, 4)); g.setAttribute('aFl', new THREE.Float32BufferAttribute(F, 4)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g;
}
export function createGrass(o: GrassOpts): { object: THREE.Group; update(dt: number, cameraPos: THREE.Vector3): void; dispose(): void } {
  const A = typeof o.area === 'number' ? { minX: -o.area, maxX: o.area, minZ: -o.area, maxZ: o.area } : o.area; const W = A.maxX - A.minX, D = A.maxZ - A.minZ, qd = o.quality?.density ?? 1, H = o.height ?? 0.35, seed = o.seed ?? 1;
  const rx = Math.min(640, Math.ceil(W / 0.5) + 1), rz = Math.min(640, Math.ceil(D / 0.5) + 1), gd = new Float32Array(rx * rz * 2); let hmin = 1e9, hmax = -1e9;
  for (let j = 0; j < rz; j++) for (let i = 0; i < rx; i++) { const x = A.minX + (i + 0.5) / rx * W, z = A.minZ + (j + 0.5) / rz * D, h = o.heightAt(x, z), k = (j * rx + i) * 2; gd[k] = h; gd[k + 1] = o.mask ? clamp(o.mask(x, z)) : 1; if (gd[k + 1] > 0) { hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); } }
  const tG = new THREE.DataTexture(gd, rx, rz, THREE.RGFormat, THREE.FloatType); tG.minFilter = tG.magFilter = THREE.LinearFilter; tG.needsUpdate = true;
  const uZoom = { value: 1 }; let want = 1; const uCam = { value: new THREE.Vector3(0, 1e5, 0) }, uGA = { value: new THREE.Vector4(A.minX, A.minZ, W, D) }, uCol = new THREE.Color(o.color ?? 0x4a6424), uTip = new THREE.Color(o.tip ?? 0x9aa84c), uDry = new THREE.Color(o.dry ?? 0xc2a765); const range = o.range ?? 110, dens = (o.density ?? 320) * qd;
  const R0 = Math.min(10.5, range * 0.35), R1 = Math.min(34, range * 0.6); const bw = o.width ?? clamp(H * 0.0122, 0.002, 0.0065);
  const rings = [ { tile: 5, segs: 4, rho: dens, w: bw, r: [-2, -1, R0 * 0.55, R0] }, { tile: 11, segs: 2, rho: dens * 0.19, w: bw * 2.1, r: [R0 * 0.5, R0 * 0.95, R1 * 0.65, R1] }, { tile: 27, segs: 1, rho: dens * 0.036, w: bw * 5, r: [R1 * 0.6, R1 * 0.95, range * 0.72, range] } ];
  type Set_ = { base: number[]; ringU: THREE.Vector4; tile: number; ring: number[]; geo: THREE.BufferGeometry[]; mat: THREE.Material; pool: THREE.Mesh[]; tris: number; n: number }; const sets: Set_[] = []; const group = new THREE.Group(); group.name = 'grass'; group.userData.noReflect = true;
  const mk = (geo: THREE.BufferGeometry, tile: number, r: number[], sz: THREE.Vector4, fl: boolean, clump: number): Set_ => {
    const ringU = new THREE.Vector4(...(r as [number, number, number, number])); const mat = leafMaterial({ taps: 1, key: 'grass' + (fl ? 'F' : ''), bent: true, roughness: fl ? 0.7 : 0.55, vertexColors: false, transAmount: 1.25, vertPars: (fl ? 'attribute vec3 color;' : '') + PARS, vertNormal: NORMAL, vert: 'transformed=gP-modelMatrix[3].xyz;', fragPars: 'varying vec4 vG; varying vec3 vGN; varying vec3 vGC;', frag: FRAG,
      uniforms: { tMacro: { value: macroTexture() }, tG: { value: tG }, uGA, uCam, uZoom, uRing: { value: ringU }, uSz: { value: sz }, uCol: { value: uCol }, uTip: { value: uTip }, uDry: { value: uDry }, uMix: { value: new THREE.Vector4(o.dryness ?? 0.12, 0, clump, seed * 0.13) } } });
    mat.defines = { ...mat.defines, STANDARD: '', ...(fl ? { FLOWERS: '' } : {}) }; const s = { tile, ring: r, base: r.slice(), ringU, geo: variants(geo), mat, pool: [], tris: (geo.index!.count / 3) | 0, n: 0 }; sets.push(s); return s; };
  rings.slice(0, o.rings ?? 3).forEach((r, i) => mk(patchGeo(Math.max(16, Math.round(r.rho * r.tile * r.tile)), r.segs, seed + i), r.tile, r.r, new THREE.Vector4(r.tile, H, 0, r.w), false, o.clump ?? 1));
  const fls = (o.flowers ?? []).map((f, i) => { const hd = HEADS[f.kind]; return { kind: f.kind, d: f.density * qd, color: f.color ?? hd.color, stem: f.kind === 'seed' ? 0xb79c62 : 0x5b7034, h: f.height ?? H * hd.h, size: hd.size, salt: 3.1 * i + 1, patch: f.patch ?? 0.8 }; });
  if (fls.length) [{ t: 5, d: 1, k: 1, det: 2, r: [-2, -1, 7, 11] }, { t: 12, d: 0.6, k: 1.12, det: 1, r: [7, 10.5, 24, 36] }, { t: 30, d: 0.3, k: 1.35, det: 0, r: [23, 35, range * 0.55, range * 0.85] }].forEach((c, i) => mk(flowerPatch(fls.map(f => ({ ...f, n: Math.min(1500, Math.max(1, Math.round(f.d * c.d * c.t * c.t))), size: f.size * c.k })), c.det, seed + 40 + i * 9), c.t, c.r, new THREE.Vector4(c.t, H, 0, 0), true, 0));
  const clock = windClock(); let lx = 1e9, lz = 1e9, ly = 1e9; const cellY = (x: number, z: number, t: number) => { let a = 1e9, b = -1e9, m = 0; for (let j = 0; j <= 3; j++) for (let i = 0; i <= 3; i++) { const u = clamp(Math.floor((x + i / 3 * t - A.minX) / W * rx), 0, rx - 1), v = clamp(Math.floor((z + j / 3 * t - A.minZ) / D * rz), 0, rz - 1), k = (v * rx + u) * 2; a = Math.min(a, gd[k]); b = Math.max(b, gd[k]); m = Math.max(m, gd[k + 1]); } return [a, b, m]; };
  const place = (c: THREE.Vector3) => { for (const s of sets) { let n = 0; const t = s.tile, R = s.ring[3], x0 = Math.floor((c.x - R) / t), x1 = Math.floor((c.x + R) / t), z0 = Math.floor((c.z - R) / t), z1 = Math.floor((c.z + R) / t);
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) { const x = i * t, z = j * t; if (x + t < A.minX || x > A.maxX || z + t < A.minZ || z > A.maxZ) continue; const [a, b, m] = cellY(x, z, t); if (m < 0.02) continue; const dy = Math.max(0, c.y - b, a - c.y), nx = Math.max(x - c.x, 0, c.x - x - t), nz = Math.max(z - c.z, 0, c.z - z - t), near = Math.hypot(nx, nz, dy), far = Math.hypot(Math.max(Math.abs(x - c.x), Math.abs(x + t - c.x)), Math.max(Math.abs(z - c.z), Math.abs(z + t - c.z)), Math.max(Math.abs(c.y - a), Math.abs(c.y - b))); if (near > R || far < s.ring[0]) continue;
        let me = s.pool[n]; if (!me) { me = new THREE.Mesh(s.geo[3], s.mat); me.receiveShadow = true; me.matrixAutoUpdate = false; me.onBeforeRender = (_r, _s, c) => { const p = c as THREE.PerspectiveCamera; if (p.isPerspectiveCamera && !p.userData.mirror) { const z = 0.6 / Math.tan(p.fov * 0.00872665); want = z < 1.7 ? 1 : z < 2.6 ? 1.5 : 2; } }; me.userData.noReflect = true; me.raycast = () => {}; group.add(me); s.pool.push(me); } me.visible = true; const lo = s.ring[2], hi = s.ring[3], w = near <= lo ? 1 : 1 - clamp((near - lo) / (hi - lo)) ** 2 * (3 - 2 * clamp((near - lo) / (hi - lo))); me.geometry = s.geo[clamp(Math.ceil((w * m * 1.14 + 0.03) * 4) - 1, 0, 3)]; me.position.set(x, a, z); me.updateMatrix(); me.matrixWorldNeedsUpdate = true; n++; }
      for (let k = n; k < s.pool.length; k++) s.pool[k].visible = false; s.n = n; } };
  // generous vertical bounds: shared geometry, tile y = lowest ground in the tile
  let span = 0; for (const s of sets) { let m = 0; for (let z = A.minZ; z < A.maxZ; z += s.tile) for (let x = A.minX; x < A.maxX; x += s.tile) { const [a, b, k] = cellY(x, z, s.tile); if (k > 0.02) m = Math.max(m, b - a); } span = m; const bb = new THREE.Box3(new THREE.Vector3(-0.5, -span * 0.4 - 0.3, -0.5), new THREE.Vector3(s.tile + 0.5, span + H * 2.2, s.tile + 0.5)); for (const g of s.geo) { g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere()); } }
  if (o.wind !== undefined) wind.uWind.value = o.wind;
  return { object: group, update(dt, c) { clock(dt); uCam.value.copy(c); if (want !== uZoom.value) { uZoom.value = want; lx = 1e9; for (const s of sets) { const far = s.base[3] > range * 0.8; s.ring = s.base.map((v, i) => v < 0 ? v : far && i > 1 ? v : Math.min(v * want, range * (i > 1 ? 0.98 : 0.93))); s.ringU.fromArray(s.ring); } } if (Math.abs(c.x - lx) + Math.abs(c.z - lz) + Math.abs(c.y - ly) > 0.5) { lx = c.x; lz = c.z; ly = c.y; place(c); } }, dispose() { sets.forEach(s => { s.geo.forEach(g => g.dispose()); s.mat.dispose(); }); tG.dispose(); group.removeFromParent(); } };
}
void WIND_GLSL;
