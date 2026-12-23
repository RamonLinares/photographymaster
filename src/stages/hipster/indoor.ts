/** Room light. three.js lights every surface with the whole sky, walls or not, so a room would be as bright as the street.
 *  Inside a zone the sky term is replaced by (a) a small warm bounce and (b) the light that really enters through each window,
 *  as a form factor from the opening: strong and directional next to the glass, falling off into the room.
 *  Materials are patched for this stage only; dispose() puts every one of them back. */
import * as THREE from 'three';
export interface Portal { /** centre of the opening */ p: THREE.Vector3; /** direction into the room */ n: THREE.Vector3; w: number; h: number; c: THREE.Color }
export interface Zone { min: THREE.Vector3; max: THREE.Vector3; bounce: THREE.Color; /** share of the sky reflection that survives */ spec: number; portals: Portal[]; lamps?: Lamp[] }
/** a shaded lamp as an analytic pool: no light object, no shadow map. cone = cosine of the edge of the pool, -1 shines all round */
export interface Lamp { p: THREE.Vector3; c: THREE.Color; cone?: number }
const NZ = 3, NP = 12, NL = 20;
const GLSL = /* glsl */`
uniform vec4 hzMin[${NZ}]; uniform vec4 hzMax[${NZ}]; uniform vec3 hzBounce[${NZ}]; uniform vec4 hpP[${NP}]; uniform vec4 hpN[${NP}]; uniform vec3 hpC[${NP}]; uniform vec4 hlP[${NL}]; uniform vec3 hlC[${NL}]; uniform vec2 hlR[${NZ}];
// what a glossy surface sees of a window: a soft-edged bright rectangle
float hzPane( vec3 W, vec3 R, vec4 P, vec4 N, float rough ) { float dn = dot( R, N.xyz ); if( dn > - 0.02 ) return 0.0; float t = dot( P.xyz - W, N.xyz ) / dn; if( t < 0.0 ) return 0.0; vec3 q = W + R * t - P.xyz; vec2 c = abs( N.y ) > 0.5 ? q.xz : q.zy; float b = 0.02 + rough * rough * t * 1.6; vec2 h = vec2( P.w, N.w ) * 0.5; vec2 m = smoothstep( h + b, h - b, abs( c ) ); float a = P.w * N.w; return m.x * m.y * a / ( a + b * b * 6.0 ); }
`;
const MAIN = /* glsl */`#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP )
{ vec3 hzW = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition; vec3 hzNw = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz;
  for( int i = 0; i < ${NZ}; i ++ ) { vec3 a = step( hzMin[i].xyz, hzW ) * step( hzW, hzMax[i].xyz ); if( a.x * a.y * a.z > 0.5 ) {
    vec3 E = hzBounce[i] * ( 0.8 + 0.2 * hzNw.y ); int p0 = int( hzMin[i].w ), p1 = int( hzMax[i].w ); float near = 0.0;
    for( int k = 0; k < ${NP}; k ++ ) { if( k < p0 || k >= p1 ) continue; vec3 d = hpP[k].xyz - hzW; float back = dot( - d, hpN[k].xyz ); if( back <= 0.0 ) continue; float r2 = dot( d, d ), A = hpP[k].w * hpN[k].w, r = sqrt( r2 ); float ff = A * back / r / ( r2 + A * 0.5 ); float nl = dot( hzNw, d ) / r; float wrap = 0.18 * min( 1.0, A / ( r2 + A ) ) + 0.07; E += hpC[k] * ff * max( 0.0, ( nl + wrap ) / ( 1.0 + wrap ) ); near += ff; }
    int l0 = int( hlR[i].x ), l1 = int( hlR[i].y ); for( int k = 0; k < ${NL}; k ++ ) { if( k < l0 || k >= l1 ) continue; vec3 d = hlP[k].xyz - hzW; float r2 = dot( d, d ), r = sqrt( r2 ); vec3 dn = d / r; E += hlC[k] * max( 0.0, ( dot( hzNw, dn ) + 0.12 ) / 1.12 ) * smoothstep( hlP[k].w, min( 1.0, hlP[k].w + 0.3 ), dn.y ) / ( r2 + 0.15 ); }
    iblIrradiance = E * 3.14159; if( hzNw.y > 0.8 && hzW.y < 0.24 ) reflectedLight.directDiffuse *= 2.6; /* the grazing sun would only be a hint on the floor: print the window pools properly */ float sk = min( 1.0, hzNz( i ) + near * 0.22 );
    #if defined( RE_IndirectSpecular )
      radiance *= sk; vec3 hzR = ( vec4( reflect( - geometryViewDir, geometryNormal ), 0.0 ) * viewMatrix ).xyz; float hzG = 1.0 + 2.0 * step( material.roughness, 0.1 ); vec3 hzS = vec3( 0.0 ); for( int k = 0; k < ${NP}; k ++ ) { if( k < p0 || k >= p1 ) continue; hzS += hpC[k] * hzPane( hzW, hzR, hpP[k], hpN[k], material.roughness ); } radiance += hzS * hzG;
      #ifdef USE_CLEARCOAT
        clearcoatRadiance *= sk;
      #endif
    #endif
  } } }
#endif`;
export function installZones(scene: THREE.Scene, zones: Zone[]) {
  const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4()), v3 = (n: number) => Array.from({ length: n }, () => new THREE.Vector3()); const u = { hzMin: { value: v4(NZ) }, hzMax: { value: v4(NZ) }, hzBounce: { value: v3(NZ) }, hpP: { value: v4(NP) }, hpN: { value: v4(NP) }, hpC: { value: v3(NP) }, hlP: { value: v4(NL) }, hlC: { value: v3(NL) }, hlR: { value: Array.from({ length: NZ }, () => new THREE.Vector2()) } };
  for (const m of u.hzMin.value) m.set(1e5, 1e5, 1e5, 0); let k = 0, n = 0; zones.slice(0, NZ).forEach((z, i) => { const s = k; for (const p of z.portals) { if (k >= NP) break; u.hpP.value[k].set(p.p.x, p.p.y, p.p.z, p.w); u.hpN.value[k].set(p.n.x, p.n.y, p.n.z, p.h); u.hpC.value[k].set(p.c.r, p.c.g, p.c.b); k++; } const n0 = n; for (const l of z.lamps ?? []) { if (n >= NL) break; u.hlP.value[n].set(l.p.x, l.p.y, l.p.z, l.cone ?? .35); u.hlC.value[n].set(l.c.r, l.c.g, l.c.b); n++; } u.hlR.value[i].set(n0, n); u.hzMin.value[i].set(z.min.x, z.min.y, z.min.z, s); u.hzMax.value[i].set(z.max.x, z.max.y, z.max.z, k); u.hzBounce.value[i].set(z.bounce.r, z.bounce.g, z.bounce.b); });
  const pars = GLSL + `float hzNz( int i ) { return ${zones.map((z, i) => `i == ${i} ? ${z.spec.toFixed(3)} : `).join('')}1.0; }\n`;
  const undo: (() => void)[] = [], seen = new Set<THREE.Material>();
  const patch = (m: THREE.Material) => { if (seen.has(m) || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return; seen.add(m); const own = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile'), ownK = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey'); const f0 = m.onBeforeCompile, k0 = m.customProgramCacheKey; const key = k0.call(m);
    m.onBeforeCompile = function (s, r) { f0.call(m, s, r); if (!s.fragmentShader.includes('#include <lights_fragment_maps>')) return; Object.assign(s.uniforms, u); s.fragmentShader = pars + s.fragmentShader.replace('#include <lights_fragment_maps>', MAIN); }; m.customProgramCacheKey = () => key + '|foundry-zones'; m.needsUpdate = true;
    undo.push(() => { if (own) m.onBeforeCompile = f0; else delete (m as { onBeforeCompile?: unknown }).onBeforeCompile; if (ownK) m.customProgramCacheKey = k0; else delete (m as { customProgramCacheKey?: unknown }).customProgramCacheKey; m.needsUpdate = true; }); };
  scene.traverse(o => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) patch(x); });
  return { patch, dispose() { undo.forEach(f => f()); undo.length = 0; } };
}
