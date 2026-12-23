/** Room light. three.js lights every surface with the whole sky, walls or not, so a room would be as bright as the street.
 *  Inside a zone the sky term is replaced by (a) a small warm bounce and (b) the light that really enters through each window,
 *  as a form factor from the opening: strong and directional next to the glass, falling off into the room.
 *  Materials are patched for this stage only; dispose() puts every one of them back. */
import * as THREE from 'three';
export interface Portal { /** centre of the opening */ p: THREE.Vector3; /** direction into the room */ n: THREE.Vector3; w: number; h: number; c: THREE.Color }
export interface Zone { min: THREE.Vector3; max: THREE.Vector3; bounce: THREE.Color; /** share of the sky reflection that survives */ spec: number; portals: Portal[] }
const NZ = 3, NP = 12;
const GLSL = /* glsl */`
uniform vec4 hzMin[${NZ}]; uniform vec4 hzMax[${NZ}]; uniform vec3 hzBounce[${NZ}]; uniform vec4 hpP[${NP}]; uniform vec4 hpN[${NP}]; uniform vec3 hpC[${NP}];
`;
const MAIN = /* glsl */`#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP )
{ vec3 hzW = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition; vec3 hzNw = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz;
  for( int i = 0; i < ${NZ}; i ++ ) { vec3 a = step( hzMin[i].xyz, hzW ) * step( hzW, hzMax[i].xyz ); if( a.x * a.y * a.z > 0.5 ) {
    vec3 E = hzBounce[i] * ( 0.8 + 0.2 * hzNw.y ); int p0 = int( hzMin[i].w ), p1 = int( hzMax[i].w ); float near = 0.0;
    for( int k = 0; k < ${NP}; k ++ ) { if( k < p0 || k >= p1 ) continue; vec3 d = hpP[k].xyz - hzW; float back = dot( - d, hpN[k].xyz ); if( back <= 0.0 ) continue; float r2 = dot( d, d ), A = hpP[k].w * hpN[k].w, r = sqrt( r2 ); float ff = A * back / r / ( r2 + A * 0.5 ); float nl = dot( hzNw, d ) / r; float wrap = 0.35 * min( 1.0, A / ( r2 + A ) ) + 0.12; E += hpC[k] * ff * max( 0.0, ( nl + wrap ) / ( 1.0 + wrap ) ); near += ff; }
    iblIrradiance = E * 3.14159; float sk = min( 1.0, hzNz( i ) + near * 0.22 );
    #if defined( RE_IndirectSpecular )
      radiance *= sk;
      #ifdef USE_CLEARCOAT
        clearcoatRadiance *= sk;
      #endif
    #endif
  } } }
#endif`;
export function installZones(scene: THREE.Scene, zones: Zone[]) {
  const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4()), v3 = (n: number) => Array.from({ length: n }, () => new THREE.Vector3()); const u = { hzMin: { value: v4(NZ) }, hzMax: { value: v4(NZ) }, hzBounce: { value: v3(NZ) }, hpP: { value: v4(NP) }, hpN: { value: v4(NP) }, hpC: { value: v3(NP) } };
  for (const m of u.hzMin.value) m.set(1e5, 1e5, 1e5, 0); let k = 0; zones.slice(0, NZ).forEach((z, i) => { const s = k; for (const p of z.portals) { if (k >= NP) break; u.hpP.value[k].set(p.p.x, p.p.y, p.p.z, p.w); u.hpN.value[k].set(p.n.x, p.n.y, p.n.z, p.h); u.hpC.value[k].set(p.c.r, p.c.g, p.c.b); k++; } u.hzMin.value[i].set(z.min.x, z.min.y, z.min.z, s); u.hzMax.value[i].set(z.max.x, z.max.y, z.max.z, k); u.hzBounce.value[i].set(z.bounce.r, z.bounce.g, z.bounce.b); });
  const pars = GLSL + `float hzNz( int i ) { return ${zones.map((z, i) => `i == ${i} ? ${z.spec.toFixed(3)} : `).join('')}1.0; }\n`;
  const undo: (() => void)[] = [], seen = new Set<THREE.Material>();
  const patch = (m: THREE.Material) => { if (seen.has(m) || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return; seen.add(m); const own = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile'), ownK = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey'); const f0 = m.onBeforeCompile, k0 = m.customProgramCacheKey; const key = k0.call(m);
    m.onBeforeCompile = function (s, r) { f0.call(m, s, r); if (!s.fragmentShader.includes('#include <lights_fragment_maps>')) return; Object.assign(s.uniforms, u); s.fragmentShader = pars + s.fragmentShader.replace('#include <lights_fragment_maps>', MAIN); }; m.customProgramCacheKey = () => key + '|foundry-zones'; m.needsUpdate = true;
    undo.push(() => { if (own) m.onBeforeCompile = f0; else delete (m as { onBeforeCompile?: unknown }).onBeforeCompile; if (ownK) m.customProgramCacheKey = k0; else delete (m as { customProgramCacheKey?: unknown }).customProgramCacheKey; m.needsUpdate = true; }); };
  scene.traverse(o => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) patch(x); });
  return { patch, dispose() { undo.forEach(f => f()); undo.length = 0; } };
}
