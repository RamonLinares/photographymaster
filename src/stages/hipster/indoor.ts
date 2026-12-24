/** Room light. three.js lights every surface with the whole sky, walls or not, so a room would be as bright as the street.
 *  Inside a zone the sky term is replaced by (a) a small warm bounce and (b) the light that really enters through each window,
 *  as a form factor from the opening: strong and directional next to the glass, falling off into the room.
 *  Materials are patched for this stage only; dispose() puts every one of them back. */
import * as THREE from 'three';
export interface Portal { /** centre of the opening; it faces -x (all windows of a room in one plane) or down */ p: THREE.Vector3; /** direction into the room */ n: THREE.Vector3; w: number; h: number; c: THREE.Color }
export interface Zone { min: THREE.Vector3; max: THREE.Vector3; bounce: THREE.Color; /** share of the sky reflection that survives */ spec: number; portals: Portal[]; lamps?: Lamp[] }
/** a shaded lamp as an analytic pool: no light object, no shadow map. cone = cosine of the edge of the pool, -1 shines all round */
export interface Lamp { p: THREE.Vector3; c: THREE.Color; cone?: number }
const GLSL = /* glsl */`
uniform vec3 hzLa; uniform vec3 hzLb; uniform vec3 hzZa; uniform vec3 hzZb;
/* light through one opening: E gains it, near = how close the glass is */
void hzPortal( vec3 d, float back, float A, vec3 c, vec3 n, inout vec3 E, inout float near ) { if( back <= 0.0 ) return; float r2 = dot( d, d ), r = sqrt( r2 ), ff = A * back / r / ( r2 + A * 0.5 ), nl = dot( n, d ) / r, wrap = 0.18 * min( 1.0, A / ( r2 + A ) ) + 0.07; E += c * ff * max( 0.0, ( nl + wrap ) / ( 1.0 + wrap ) ); near += ff; }
void hzLamp( vec3 d, float cone, float cone1, vec3 c, vec3 n, inout vec3 E ) { float r2 = dot( d, d ); vec3 dn = d / sqrt( r2 ); E += c * ( max( 0.0, ( dot( n, dn ) + 0.12 ) / 1.12 ) * smoothstep( cone, cone1, dn.y ) / ( r2 + 0.15 ) ); }
// what a glossy surface sees of a window: a soft-edged bright rectangle. q = where the mirrored ray meets the plane of the glass, measured from its centre
float hzPane( vec2 q, vec2 h, float b, float a ) { vec2 c = abs( q ); if( c.x > h.x + b || c.y > h.y + b ) return 0.0; vec2 m = smoothstep( h + b, h - b, c ); return m.x * m.y * a / ( a + b * b * 6.0 ); }
`;
const LIT = THREE.ShaderChunk.lights_fragment_begin, P0 = LIT.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )'), P1 = LIT.indexOf('#pragma unroll_loop_start', P0), P2 = LIT.indexOf('#pragma unroll_loop_end', P1) + '#pragma unroll_loop_end'.length;
/** the lamps hang inside the rooms: beyond their reach the whole loop is skipped, not lamp by lamp. Lossless, and the street is most of the picture. */
const BEGIN = 'vec3 hzW = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;\n' + (P0 >= 0 && P1 > 0 && P2 > P1 ? LIT.slice(0, P1) + 'if( all( greaterThan( hzW, hzLa ) ) && all( lessThan( hzW, hzLb ) ) ) {\n' + LIT.slice(P1, P2) + '\n}\n' + LIT.slice(P2) : LIT);
const F = (x: number) => { const t = +x.toFixed(5) + ''; return /[.e]/.test(t) ? t : t + '.0'; }, V3 = (x: number, y: number, z: number) => `vec3( ${F(x)}, ${F(y)}, ${F(z)} )`, inside = (z: Zone) => `all( greaterThanEqual( hzW, ${V3(z.min.x, z.min.y, z.min.z)} ) ) && all( lessThanEqual( hzW, ${V3(z.max.x, z.max.y, z.max.z)} ) )`;
/** every room written out with its own numbers: tables and loops per pixel cost several ms */
function main(zones: Zone[]): string {
  const diffuse = (z: Zone) => `E = ${V3(z.bounce.r, z.bounce.g, z.bounce.b)} * ( 0.8 + 0.2 * hzNw.y ); spec = ${F(z.spec)};\n` + z.portals.map(p => `d = ${V3(p.p.x, p.p.y, p.p.z)} - hzW; hzPortal( d, ${p.n.x < -.5 ? 'd.x' : p.n.y < -.5 ? 'd.y' : `dot( - d, ${V3(p.n.x, p.n.y, p.n.z)} )`}, ${F(p.w * p.h)}, ${V3(p.c.r, p.c.g, p.c.b)}, hzNw, E, near );\n`).join('')
    + (z.lamps ?? []).map(l => { const c = l.cone ?? .35; return `hzLamp( ${V3(l.p.x, l.p.y, l.p.z)} - hzW, ${F(c)}, ${F(Math.min(1, c + .3))}, ${V3(l.c.r, l.c.g, l.c.b)}, hzNw, E );\n`; }).join('');
  /* the windows of a facade share one plane, so the mirrored ray meets it once */
  const pane = (p: Portal, q: string, x: number, y: number) => `hzS += ${V3(p.c.r, p.c.g, p.c.b)} * hzPane( ${q} - vec2( ${F(x)}, ${F(y)} ), vec2( ${F(p.w / 2)}, ${F(p.h / 2)} ), b, ${F(p.w * p.h)} );\n`;
  const spec = (z: Zone) => { const wall = z.portals.filter(p => p.n.x < -.5), top = z.portals.filter(p => p.n.y < -.5); let o = ''; if (wall.length) o += `if( hzR.x > 0.02 ) { float t = ( ${F(wall[0].p.x)} - hzW.x ) / hzR.x; if( t >= 0.0 ) { vec2 q = hzW.zy + hzR.zy * t; float b = 0.02 + rr * t;\n${wall.map(p => pane(p, 'q', p.p.z, p.p.y)).join('')}} }\n`;
    for (const p of top) o += `if( hzR.y > 0.02 ) { float t = ( ${F(p.p.y)} - hzW.y ) / hzR.y; if( t >= 0.0 ) { vec2 q = hzW.xz + hzR.xz * t; float b = 0.02 + rr * t; ${pane(p, 'q', p.p.x, p.p.z)} } }\n`; return o; };
  const each = (f: (z: Zone) => string) => zones.map((z, i) => `${i ? 'else ' : ''}if( hzI == ${i} ) {\n${f(z)}}\n`).join('');
  return /* glsl */`#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP )
if( all( greaterThan( hzW, hzZa ) ) && all( lessThan( hzW, hzZb ) ) ) { int hzI = ${zones.map((z, i) => `${inside(z)} ? ${i} : `).join('')}- 1;
  if( hzI >= 0 ) { vec3 hzNw = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz, E, d; float near = 0.0, spec;
    ${each(diffuse)}
    iblIrradiance = E * 3.14159; if( hzNw.y > 0.8 && hzW.y < 0.24 ) reflectedLight.directDiffuse *= 2.6; /* the grazing sun would only be a hint on the floor: print the window pools properly */
    #if defined( RE_IndirectSpecular )
      float sk = min( 1.0, spec + near * 0.22 ); vec3 hzR = ( vec4( reflect( - geometryViewDir, geometryNormal ), 0.0 ) * viewMatrix ).xyz, hzS = vec3( 0.0 ); float rr = material.roughness * material.roughness * 1.6;
      ${each(spec)}
      radiance = radiance * sk + hzS * ( 1.0 + 2.0 * step( material.roughness, 0.1 ) );
      #ifdef USE_CLEARCOAT
        clearcoatRadiance *= sk;
      #endif
    #endif
  } }
#endif`;
}
export function installZones(scene: THREE.Scene, zones: Zone[]) {
  const v = () => ({ value: new THREE.Vector3() }), u = { hzLa: v(), hzLb: v(), hzZa: v(), hzZb: v() }, MAIN = main(zones);
  /* reach of all lamps together (one without a limit reaches everywhere), and the box round all zones */ const reach = new THREE.Box3(), all = new THREE.Box3(), at = new THREE.Vector3(); scene.updateMatrixWorld(); scene.traverse(o => { const l = o as THREE.PointLight; if (l.isPointLight) reach.union(new THREE.Box3().setFromCenterAndSize(l.getWorldPosition(at), new THREE.Vector3().setScalar(2 * (l.distance || 1e4)))); }); for (const z of zones) all.union(new THREE.Box3(z.min, z.max)); u.hzLa.value.copy(reach.min); u.hzLb.value.copy(reach.max); u.hzZa.value.copy(all.min); u.hzZb.value.copy(all.max);
  const undo: (() => void)[] = [], seen = new Set<THREE.Material>();
  const patch = (m: THREE.Material) => { if (seen.has(m) || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return; seen.add(m); const own = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile'), ownK = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey'); const f0 = m.onBeforeCompile, k0 = m.customProgramCacheKey; const key = k0.call(m);
    m.onBeforeCompile = function (s, r) { f0.call(m, s, r); if (!s.fragmentShader.includes('#include <lights_fragment_maps>') || !s.fragmentShader.includes('#include <lights_fragment_begin>')) return; Object.assign(s.uniforms, u); s.fragmentShader = GLSL + s.fragmentShader.replace('#include <lights_fragment_begin>', () => BEGIN).replace('#include <lights_fragment_maps>', () => MAIN); }; m.customProgramCacheKey = () => key + '|foundry-zones'; m.needsUpdate = true;
    undo.push(() => { if (own) m.onBeforeCompile = f0; else delete (m as { onBeforeCompile?: unknown }).onBeforeCompile; if (ownK) m.customProgramCacheKey = k0; else delete (m as { customProgramCacheKey?: unknown }).customProgramCacheKey; m.needsUpdate = true; }); };
  scene.traverse(o => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) patch(x); });
  return { patch, dispose() { undo.forEach(f => f()); undo.length = 0; } };
}
