/** Turf, paint, goals with live nets, LED boards and the four-way floodlight shadows. */
import * as THREE from 'three';
import { makeTexture, materialTextures } from '../../kits/materials';
import { BOARD_H, BOARD_X, BOARD_Z, GOAL_H, GOAL_W, HL, HW, IX, IZ, LINE_X, LINE_Z, NET_D, lerp } from './layout';
import type { Footballer } from './match';

/** direction toward each floodlight bank; [0] is the shadow-mapped key */
export const LIGHTS = [[0.62, 0.86, 0.52], [-0.72, 0.82, 0.5], [-0.66, 0.84, -0.56], [0.7, 0.8, -0.52]].map(a => new THREE.Vector3(...a).normalize());

const ADS: [string, string, string, string][] = [['VOLTA ENERGY', '#0a0c10', '#e8ff3a', 'italic 900'], ['meridian rail', '#0d3f9a', '#ffffff', '700'], ['KIRA COLA', '#c5141c', '#ffffff', 'italic 900'], ['Halden Bank', '#07503f', '#f6e7c2', '600'], ['ORBITA AIR', '#eef1f4', '#d8401e', '900'], ['mira phone', '#4a17a0', '#ffd9f2', '700']];
export function adAtlas() {
  return makeTexture(2048, 1024, c => { ADS.forEach(([t, bg, fg, w], i) => { const y = i * 170; c.save(); c.beginPath(); c.rect(0, y, 2048, 170); c.clip(); c.fillStyle = bg; c.fillRect(0, y, 2048, 170); c.globalAlpha = 0.2; c.fillStyle = fg; for (let k = 0; k < 14; k++) { c.beginPath(); c.moveTo(k * 170 - 60, y + 170); c.lineTo(k * 170 + 10, y + 170); c.lineTo(k * 170 + 110, y); c.lineTo(k * 170 + 40, y); c.fill(); } c.globalAlpha = 1; c.fillStyle = fg; c.textBaseline = 'middle'; c.textAlign = 'center'; c.font = `${w} 118px "Avenir Next", "Helvetica Neue", Arial, sans-serif`; c.fillText(t, 512, y + 90); c.fillText(t, 1536, y + 90); c.beginPath(); c.arc(1024, y + 85, 34, 0, 7); c.fill(); c.fillStyle = bg; c.beginPath(); c.arc(1024, y + 85, 19, 0, 7); c.fill(); c.restore(); }); }, { srgb: true, repeat: true, mipmaps: true, anisotropy: 8 });
}
export const adU = { tAds: { value: null as THREE.Texture | null }, adT: { value: 0 }, adGoal: { value: 0 } };
const AD_GLSL = /* glsl */`uniform sampler2D tAds; uniform float adT, adGoal;
vec3 adAt( vec2 q, float lod ){ float k = floor( adT / 8.0 ), f = fract( adT / 8.0 ); float wipe = step( fract( q.x * 0.25 ), smoothstep( 0.0, 0.09, f ) ); float r = mod( k + wipe + 5.0, 6.0 ); vec2 uv = vec2( q.x + adT * 0.012, 1.0 - ( r + clamp( 1.0 - q.y, 0.03, 0.97 ) ) * 0.166015625 );
  vec3 c = lod < 0.0 ? textureGrad( tAds, uv, dFdx( q ) * vec2( 1.0, 0.166 ), dFdy( q ) * vec2( 1.0, 0.166 ) ).rgb : textureLod( tAds, uv, lod ).rgb; float g = step( 0.5, fract( q.x * 3.0 + q.y * 0.5 - adT * 1.6 ) ); return mix( c, mix( vec3( 0.75, 0.01, 0.02 ), vec3( 0.9 ), g ), adGoal ); }`;
/** LED surface: uv.x in ad widths (11 m), uv.y 0..1; metres in uv1 for the diode grid */
export function ledMaterial(gain = 1.5) {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff }); m.onBeforeCompile = s => { Object.assign(s.uniforms, adU); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLed; varying vec4 vLed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLed = aLed;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vLed;\n${AD_GLSL}`).replace('#include <color_fragment>', `#include <color_fragment>\n{ vec2 g = vLed.zw * 62.8318; float fw = fwidth( vLed.w ); float dots = ( 0.5 + 0.5 * cos( g.x * 1.2 ) ) * ( 0.5 + 0.5 * cos( g.y * 1.2 ) ); diffuseColor.rgb = adAt( vLed.xy, -1.0 ) * ${gain.toFixed(2)} * mix( dots * 3.2, 1.0, smoothstep( 0.0012, 0.0045, fw ) ); }`); }; m.customProgramCacheKey = () => 'sports-led' + gain; return m;
}
/** vertical LED strips from polylines on the ground */
export function ledGeometry(strips: { pts: [number, number][]; y0: number; y1: number; tile?: number; lean?: number }[]) {
  const p: number[] = [], l: number[] = [], ix: number[] = []; let base = 0; for (const s of strips) { let d = 0; const tile = s.tile ?? 11; s.pts.forEach(([x, z], i) => { if (i) d += Math.hypot(x - s.pts[i - 1][0], z - s.pts[i - 1][1]); for (const k of [0, 1]) { p.push(x, k ? s.y1 : s.y0, z); l.push(d / tile, k, d, k * (s.y1 - s.y0)); } if (i) { const q = base + i * 2; ix.push(q - 2, q, q - 1, q, q + 1, q - 1); } }); base += s.pts.length * 2; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aLed', new THREE.Float32BufferAttribute(l, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

/** colour and condition of the playing surface, shared by the ground sheet (fragment) and the blades (vertex) */
export const TURF_GLSL = /* glsl */`float h21( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float vn( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + 1.0 ), f.x ), f.y ); }
float ln( float d, float w ){ float a = LN_AA( d ) * 0.75 + 1e-4; return ( 1.0 - smoothstep( w - a, w + a, abs( d ) ) ) * min( 1.0, w * 2.0 / ( a * 2.0 ) + 0.35 ); }
float paint( vec2 p ){ vec2 a = abs( p ); const float W = 0.06; float o = 0.0; float inX = step( a.x, ${(HL + 0.06).toFixed(2)} ), inZ = step( a.y, ${(HW + 0.06).toFixed(2)} );
  o = max( o, ln( a.y - ${HW.toFixed(1)}, W ) * inX ); o = max( o, ln( a.x - ${HL.toFixed(1)}, W ) * inZ ); o = max( o, ln( p.x, W ) * inZ ); float r = length( p ); o = max( o, ln( r - 9.15, W ) ); o = max( o, 1.0 - smoothstep( 0.10, 0.13, r ) );
  float gx = ${HL.toFixed(1)} - a.x; o = max( o, ln( gx - 16.5, W ) * step( a.y, 20.22 ) ); o = max( o, ln( a.y - 20.16, W ) * step( gx, 16.56 ) * step( 0.0, gx ) ); o = max( o, ln( gx - 5.5, W ) * step( a.y, 9.22 ) ); o = max( o, ln( a.y - 9.16, W ) * step( gx, 5.56 ) * step( 0.0, gx ) );
  float ps = length( vec2( gx - 11.0, a.y ) ); o = max( o, 1.0 - smoothstep( 0.10, 0.13, ps ) ); o = max( o, ln( ps - 9.15, W ) * step( 16.5, gx ) ); float cr = length( vec2( gx, a.y - ${HW.toFixed(1)} ) ); o = max( o, ln( cr - 1.0, W ) * step( 0.0, gx ) * step( a.y, ${HW.toFixed(1)} ) );
  // dashed photographers' line and technical areas
  float dash = step( 0.45, fract( ( p.x + p.y ) * 0.42 ) ); vec2 q = a - vec2( ${(LINE_X - 0.2).toFixed(2)}, ${(LINE_Z - 0.2).toFixed(2)} ); float rr = max( q.x, q.y ); o = max( o, 0.8 * ln( rr, 0.05 ) * dash ); return o; }
struct Turf { vec3 col; float band, wear, n1, n3; };
Turf turfAt( vec2 P, vec2 vh, float fx, float fz ){ Turf o; vec2 aP = abs( P ); float bw = 5.25, sx = P.x / bw, ax = fx / bw * 1.0; float saw = abs( fract( sx * 0.5 ) - 0.5 ) * 2.0; o.band = smoothstep( 0.5 - ax, 0.5 + ax, saw ) * 2.0 - 1.0; float sz = P.y / 5.667 + 0.5, az = fz / 5.667; float saw2 = abs( fract( sz * 0.5 ) - 0.5 ) * 2.0; float b2 = smoothstep( 0.5 - az, 0.5 + az, saw2 ) * 2.0 - 1.0;
  float comb = o.band * ( 0.13 * vh.y + 0.085 ) + b2 * ( 0.07 * vh.x + 0.02 ); o.n1 = vn( P * 0.16 ); float n2 = vn( P * 0.9 + 7.0 ); o.n3 = vn( P * 4.3 );
  vec2 g = vec2( ${HL.toFixed(1)} - aP.x, aP.y ); vec2 q = ( g - vec2( 2.2, 0.0 ) ) * vec2( 0.30, 0.21 ); float w = 1.05 * exp( - dot( q, q ) ) + 0.5 * exp( - dot( ( g - vec2( 11.0, 0.0 ) ) * vec2( 0.7, 0.7 ), ( g - vec2( 11.0, 0.0 ) ) * vec2( 0.7, 0.7 ) ) ) + 0.45 * exp( - dot( P, P ) * 0.02 ) + 0.55 * exp( - pow( ( aP.y - ${(HW + 0.8).toFixed(1)} ) * 1.3, 2.0 ) ) * step( aP.x, 50.0 ); o.wear = w * smoothstep( 0.30, 0.78, n2 * 0.5 + o.n3 * 0.5 );
  o.col = vec3( 0.047, 0.118, 0.022 ) * ( 1.0 + comb * 1.5 ) * mix( 0.80, 1.18, o.n1 ) * mix( 0.88, 1.10, n2 ) * mix( vec3( 1.10, 1.0, 0.92 ), vec3( 0.92, 1.0, 1.06 ), o.n3 ); return o; }
/** studs and slides tear the surface: x = open soil, y = raised lip */
vec3 divots( vec2 P ){ vec2 aP = abs( P ); float busy = 0.12 + 0.35 * smoothstep( 20.0, 6.0, ${HL.toFixed(1)} - aP.x ) * smoothstep( 24.0, 10.0, aP.y ) + 0.10 * smoothstep( 24.0, 30.0, aP.y ); vec2 o = vec2( 0.0 ); for( int k = 0; k < 2; k++ ){ vec2 c = P / 1.15 + float( k ) * 7.37, i = floor( c ); float r = h21( i + 11.0 ); if( r > busy ) continue; vec2 d = ( fract( c ) - 0.5 - ( vec2( h21( i ), h21( i + 3.0 ) ) - 0.5 ) * 0.6 ) * 1.15; float a = h21( i + 5.0 ) * 6.283; d = mat2( cos( a ), - sin( a ), sin( a ), cos( a ) ) * d; float L = mix( 0.045, 0.16, h21( i + 8.0 ) * h21( i + 9.0 ) ), W = mix( 0.022, 0.04, r / busy ); float e = length( d / vec2( L, W ) ) + ( vn( P * 60.0 ) - 0.5 ) * 0.8; o.x = max( o.x, 1.0 - smoothstep( 0.75, 1.0, e ) ); o.y = max( o.y, smoothstep( 0.4, 0.0, length( ( d - vec2( L * 1.1, 0.0 ) ) / vec2( W * 1.3, W ) ) - 0.6 ) ); } return vec3( o, 0.0 ); }
`;

export function createPitch(): THREE.Mesh {
  const T = materialTextures('grass'); const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 }); const avg = (T.avg as unknown as { r: number; g: number; b: number; isColor?: boolean }); const av = new THREE.Color(); if (typeof T.avg === 'number') av.setHex(T.avg as unknown as number); else if (Array.isArray(T.avg)) av.fromArray(T.avg as unknown as number[]); else av.setRGB(avg.r, avg.g, avg.b);
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, adU, { tG: { value: T.map }, tN: { value: T.normalMap }, gAvg: { value: av } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
varying vec3 vW; uniform sampler2D tG, tN; uniform vec3 gAvg; ${AD_GLSL}
#define LN_AA( d ) fwidth( d )
${TURF_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */`
vec2 P = vW.xz; vec2 aP = abs( P ); float dist = length( cameraPosition - vW ); vec3 vd = normalize( cameraPosition - vW ); vec2 vh = normalize( vd.xz + 1e-5 );
float turf = ( 1.0 - smoothstep( 57.9, 57.94, aP.x ) ) * ( 1.0 - smoothstep( 38.3, 38.34, aP.y ) ); float play = step( aP.x, 57.9 ) * step( aP.y, 38.3 );
Turf g0 = turfAt( P, vh, fwidth( P.x ) + 0.02, fwidth( P.y ) + 0.02 ); float band = g0.band, n3 = g0.n3, n1 = g0.n1, wear = g0.wear;
vec3 td = texture2D( tG, P * 0.62 ).rgb / max( gAvg, vec3( 0.004 ) ); vec3 td2 = texture2D( tG, P.yx * 0.21 + 0.37 ).rgb / max( gAvg, vec3( 0.004 ) ); float det = dot( mix( td, td2, 0.35 ), vec3( 0.3, 0.5, 0.2 ) );
det = mix( det, 1.0 + ( det - 1.0 ) * 1.5, 1.0 - smoothstep( 4.0, 22.0, dist ) ); vec3 dv = divots( P ); vec3 grass = g0.col * mix( 1.0, det, 0.85 ); vec3 soil = vec3( 0.085, 0.062, 0.036 ) * mix( 0.6, 1.25, vn( P * 31.0 ) ) * mix( 1.0, det, 0.5 );
float bare = smoothstep( 0.34, 0.86, wear * ( 0.75 + 0.5 * vn( P * 9.0 ) ) + ( det - 1.0 ) * 0.10 ); grass = mix( grass, mix( grass * vec3( 1.7, 1.12, 1.0 ), soil, bare ), clamp( wear * 1.5, 0.0, 0.92 ) ); grass = mix( grass, soil * 0.75, dv.x ); grass *= 1.0 + 0.5 * dv.y;
vec3 synth = vec3( 0.022, 0.05, 0.026 ) * mix( 0.85, 1.15, n3 ) * mix( 1.0, det, 0.4 ); vec3 track = vec3( 0.042, 0.045, 0.052 ) * mix( 0.8, 1.2, vn( P * 24.0 ) ) * mix( 0.85, 1.12, n1 ); float inner = step( aP.x, ${LINE_X.toFixed(2)} ) * step( aP.y, ${LINE_Z.toFixed(2)} );
vec3 col = mix( track, mix( synth, grass, inner ), turf ); float pt = turf * paint( P ) * mix( 1.0, 0.72 + 0.5 * n3, 0.8 ) * mix( 1.0, smoothstep( 0.25, 0.95, det ), 0.5 ); col = mix( col, vec3( 0.66, 0.68, 0.64 ), clamp( pt, 0.0, 1.0 ) );
diffuseColor.rgb = col;
float wetN = smoothstep( 0.3, 0.75, vn( P * 0.33 + 3.0 ) );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.62, mix( 0.56, 0.42, wetN ), turf );')
      .replace('#include <normal_fragment_maps>', /* glsl */`{ vec3 t1 = texture2D( tN, P * 0.62 ).xyz * 2.0 - 1.0; float nk = turf * 0.9 * exp( - dist * 0.012 ); vec3 wn = vec3( t1.x * nk, 1.0, - t1.y * nk ); wn.z += band * 0.10 * turf; // blade lean
  float near = turf * ( 1.0 - smoothstep( 3.0, 15.0, dist ) ); if( near > 0.01 ){ vec2 c = floor( P * 46.0 ); float h = h21( c ), h2 = h21( c + 17.3 ); wn.xz += ( vec2( h, h2 ) - 0.5 ) * 0.7 * near * step( 0.86, h21( c + 5.1 ) ); } normal = normalize( ( viewMatrix * vec4( normalize( wn ), 0.0 ) ).xyz ); }`)
      .replace('#include <emissivemap_fragment>', /* glsl */`{ // LED boards mirrored in the damp turf
  float fres = 0.10 + 0.9 * pow( 1.0 - clamp( vd.y, 0.0, 1.0 ), 4.0 ); vec3 g = vec3( 0.0 ); float dz = P.y + ${BOARD_Z.toFixed(2)}; if( aP.x < 51.0 && dz > 0.0 ) g += adAt( vec2( ( P.x + 50.0 ) / 11.0, 0.5 ), 4.5 ) * exp( - dz * 0.55 ); float dx = ${BOARD_X.toFixed(2)} - aP.x; if( aP.y < 31.0 && dx > 0.0 ) g += adAt( vec2( ( P.y + 30.0 ) / 11.0, 0.5 ), 4.5 ) * exp( - dx * 0.55 ); { vec2 c = P * 34.0, i = floor( c ); float r = h21( i + 2.7 ), fwD = length( fwidth( P ) ); float tw = fract( r * 57.0 + dot( vd, vec3( 23.0, 31.0, 19.0 ) ) ); float s0 = 1.0 - smoothstep( 0.0, 0.16, length( fract( c ) - 0.5 ) ); totalEmissiveRadiance += vec3( 1.0, 1.05, 1.15 ) * 1.1 * turf * inner * s0 * step( 0.965, r ) * smoothstep( 0.80, 1.0, tw ) * ( 1.0 - smoothstep( 0.006, 0.016, fwD ) ) * ( 1.0 - wear ); }
  totalEmissiveRadiance += g * ( diffuseColor.rgb * 1.4 + 0.10 * fres * ( 0.6 + 0.8 * n3 ) ); }`);
  };
  m.customProgramCacheKey = () => 'sports-pitch'; const g = new THREE.PlaneGeometry(IX * 2 + 2, IZ * 2 + 2); g.rotateX(-Math.PI / 2); const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.name = 'pitch'; return mesh;
}

// ---------------------------------------------------------------- goals
export class Goal {
  group = new THREE.Group(); private rest: Float32Array[] = []; private meshes: THREE.Mesh[] = []; private active = false;
  constructor(public end: number, net: THREE.Material, steel: THREE.Material) {
    const g = this.group, W = GOAL_W / 2 + 0.06, H = GOAL_H + 0.06; g.position.set(end * HL, 0, 0); g.rotation.y = 0; const e = end; const cy = (r: number, a: [number, number, number], b: [number, number, number], seg = 14) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), steel); m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.castShadow = true; g.add(m); };
    for (const s of [-1, 1]) { cy(0.06, [0, 0, s * W], [0, H + 0.06, s * W]); cy(0.022, [0, H, s * W], [e * 0.85, H - 0.05, s * W], 8); cy(0.03, [e * (NET_D + 0.9), 0, s * (W + 0.1)], [e * (NET_D + 0.9), H + 0.1, s * (W + 0.1)], 10); cy(0.004, [e * (NET_D + 0.9), H + 0.08, s * (W + 0.1)], [e * 0.95, H - 0.06, s * W], 5); } cy(0.06, [0, H, -W], [0, H, W]); cy(0.025, [e * NET_D, 0.025, -W], [e * NET_D, 0.025, W], 8);
    const prof = (t: number): [number, number] => t < 0.28 ? [0.95 * t / 0.28, H - 0.02 - 0.09 * Math.sin(t / 0.28 * Math.PI) - 0.04 * t] : (() => { const k = (t - 0.28) / 0.72; return [lerp(0.95, NET_D, Math.pow(k, 0.75)), (H - 0.06) * (1 - k) + 0.02]; })() as [number, number];
    const sheet = (nu: number, nv: number, f: (u: number, v: number) => [number, number, number], su: number, sv: number) => { const p: number[] = [], uv: number[] = [], ix: number[] = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { p.push(...f(i / nu, j / nv)); uv.push(i / nu * su, j / nv * sv); if (i < nu && j < nv) { const q = j * (nu + 1) + i; ix.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1); } } const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setIndex(ix); G.computeVertexNormals(); const m = new THREE.Mesh(G, net); m.renderOrder = 3; g.add(m); this.meshes.push(m); this.rest.push(new Float32Array(p)); };
    sheet(36, 26, (u, v) => { const [x, y] = prof(v); return [e * x, y, lerp(-W, W, u)]; }, GOAL_W / 0.24, 3.7 / 0.24);
    for (const s of [-1, 1]) sheet(12, 16, (u, v) => { const [x, y] = prof(v); return [e * x * u, y, s * W]; }, NET_D / 0.24, 3.7 / 0.24);
  }
  deform(hit: { end: number; x: number; y: number; z: number; p: number } | null, ball: THREE.Vector3, t: number) {
    const on = !!hit && hit.end === this.end && hit.p > 0.004; if (!on && !this.active) return; this.active = on; const e = this.end, bx = Math.abs(ball.x) - HL, by = ball.y, bz = ball.z, p = hit?.p ?? 0;
    this.meshes.forEach((m, k) => { const a = m.geometry.attributes.position as THREE.BufferAttribute, r = this.rest[k], o = a.array as Float32Array; if (!on) { o.set(r); } else for (let i = 0; i < o.length; i += 3) { const x = r[i] * e, y = r[i + 1], z = r[i + 2]; const dy = y - by, dz = z - bz, d2 = dy * dy + dz * dz; const need = k === 0 ? Math.max(0, bx + 0.14 - x) * Math.exp(-d2 / 0.42) : 0; const wave = p * 0.10 * Math.sin(Math.sqrt(d2) * 5 - t * 26) * Math.exp(-d2 / 5) * Math.min(1, y * 3); o[i] = (x + (y > 0.05 ? need + wave : 0)) * e; o[i + 1] = y - need * 0.25 * (y > 2.2 ? 1 : 0); o[i + 2] = z + (k ? wave : -dz * need * 0.25); } a.needsUpdate = true; });
  }
}
export function netMaterial() { const t = makeTexture(256, 256, c => { c.clearRect(0, 0, 256, 256); c.strokeStyle = '#fff'; c.lineWidth = 3.6; c.lineCap = 'round'; for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { c.beginPath(); c.moveTo(x + 32, y); c.lineTo(x + 96, y); c.lineTo(x + 128, y + 64); c.moveTo(x + 96, y + 128); c.lineTo(x + 128, y + 64); c.moveTo(x, y + 64); c.lineTo(x + 32, y); c.moveTo(x, y + 64); c.lineTo(x + 32, y + 128); c.stroke(); } }, { srgb: true, repeat: true, mipmaps: true, anisotropy: 8 }); return new THREE.MeshStandardMaterial({ map: t, color: 0xc4c8cc, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.7 }); }

// ---------------------------------------------------------------- shadows from the three banks without a shadow map
const SEG = 7;
export class FloodShadows {
  mesh: THREE.Mesh; private A: THREE.InstancedBufferAttribute; private B: THREE.InstancedBufferAttribute; private n = 0;
  constructor(max = 40) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]); this.A = new THREE.InstancedBufferAttribute(new Float32Array(max * SEG * 4), 4); this.B = new THREE.InstancedBufferAttribute(new Float32Array(max * SEG * 4), 4);
    // one instance per limb and light: limb data repeats three times, the light index comes from gl_InstanceID
    this.A.setUsage(THREE.DynamicDrawUsage); this.B.setUsage(THREE.DynamicDrawUsage); this.A.meshPerAttribute = this.B.meshPerAttribute = 3; g.setAttribute('iA', this.A); g.setAttribute('iB', this.B);
    const m = new THREE.ShaderMaterial({ uniforms: { L: { value: [LIGHTS[1], LIGHTS[2], LIGHTS[3]] }, k: { value: 0.23 } }, vertexShader: /* glsl */`attribute vec4 iA, iB; uniform vec3 L[3]; varying vec2 vP; varying vec4 vS; varying float vLen; void main(){ vec3 l = L[ gl_InstanceID % 3 ]; vec2 a = iA.xz - l.xz / l.y * iA.y, b = iB.xz - l.xz / l.y * iB.y; vec2 d = b - a; float len = length( d ); d = len > 1e-4 ? d / len : vec2( 1, 0 ); vec2 n = vec2( -d.y, d.x ); float sa = 0.02 + iA.y * 0.035, sb = 0.02 + iB.y * 0.035; float R = max( iA.w + sa, iB.w + sb ); vec2 q = mix( a - d * R, b + d * R, position.y ) + n * position.x * R; vP = vec2( position.x * R, mix( -R, len + R, position.y ) ); vS = vec4( iA.w, iB.w, sa, sb ); vLen = len; gl_Position = projectionMatrix * viewMatrix * vec4( q.x, 0.026, q.y, 1.0 ); }`,
      fragmentShader: /* glsl */`uniform float k; varying vec2 vP; varying vec4 vS; varying float vLen; void main(){ float t = clamp( vP.y / max( vLen, 1e-4 ), 0.0, 1.0 ); float d = length( vP - vec2( 0.0, t * vLen ) ), r = mix( vS.x, vS.y, t ), s = mix( vS.z, vS.w, t ); float a = k * ( 1.0 - smoothstep( r - s, r + s, d ) ); gl_FragColor = vec4( vec3( 1.0 - a ), 1.0 ); }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.side = THREE.DoubleSide;
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.name = 'flood-shadows'; (g as any).instanceCount = 0;
  }
  begin() { this.n = 0; }
  private seg(a: THREE.Vector3, ra: number, b: THREE.Vector3, rb: number) { if (this.n >= this.A.count) return; const i = this.n++; this.A.setXYZW(i, a.x, Math.max(0, a.y), a.z, ra); this.B.setXYZW(i, b.x, Math.max(0, b.y), b.z, rb); }
  person(h: Footballer['h']) { const p = S; h.footWorld('left', p[0]); h.footWorld('right', p[1]); h.handWorld('left', p[2]); h.handWorld('right', p[3]); h.headWorld(p[4]); // rough hips / shoulders between the known joints
    const up = p[5].lerpVectors(p[0], p[1], 0.5); const hip = p[6].lerpVectors(up, p[4], 0.52), sh = p[7].lerpVectors(up, p[4], 0.86); this.seg(p[0], 0.055, hip, 0.1); this.seg(p[1], 0.055, hip, 0.1); this.seg(hip, 0.15, sh, 0.17); this.seg(sh, 0.09, p[2], 0.04); this.seg(sh, 0.09, p[3], 0.04); this.seg(sh, 0.06, p[4], 0.1); }
  ball(b: THREE.Vector3) { this.seg(b, 0.1, b, 0.1); }
  end() { (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n * 3; this.A.clearUpdateRanges(); this.B.clearUpdateRanges(); this.A.addUpdateRange(0, this.n * 4); this.B.addUpdateRange(0, this.n * 4); this.A.needsUpdate = this.B.needsUpdate = true; }
}
const S = Array.from({ length: 8 }, () => new THREE.Vector3());
