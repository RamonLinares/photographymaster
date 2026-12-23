/** Light. Three.js has no cheap way to light a market with 400 lamps, so the many are baked and the few are real:
 *  - every lamp is baked at load into two small maps over the ground plan (colour of the light, and where it comes from). All standard materials read them.
 *  - five real point lights and one shadow-casting spot follow the photographer for highlights and shadows. */
import * as THREE from 'three'; import type { StageContext } from '../../core/types'; import { clamp, REST, STUDIO, V } from './plan';
export interface Lamp { p: THREE.Vector3; c: number; /** strength */ i: number; /** softness, m */ s?: number; /** may use a real light */ real?: number; d?: number; day?: boolean; /** live multiplier, for fires */ flick?: () => number }
export interface KeyZone { p: THREE.Vector3; t: THREE.Vector3; c: number; i: number; angle: number; pen: number; d: number; at: THREE.Vector3; r: number; k?: () => number }
const X0 = -13, Z0 = -64, WX = 38, WZ = 132, NX = 95, NZ = 330;
const inStudio = (x: number, z: number) => x < REST.split && x > REST.x0 - .5 && z < REST.z1 - .4 && z > REST.z0 - .5, inRest = (x: number, z: number) => x > REST.x0 - .5 && x < REST.x1 + .4 && z < REST.z1 - .3 && z > REST.z0 - .5;
export function bakeField(lamps: Lamp[]) {
  const E = new Float32Array(NX * NZ * 4), D = new Float32Array(NX * NZ * 4), c = new THREE.Color(); const L = lamps.map(l => { c.setHex(l.c); return { ...l, r: c.r * l.i, g: c.g * l.i, b: c.b * l.i, in: inRest(l.p.x, l.p.z), st: inStudio(l.p.x, l.p.z) || !!l.day }; });
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const x = X0 + (i + .5) / NX * WX, z = Z0 + (j + .5) / NZ * WZ, y = 1.15; let r = 0, g = 0, b = 0, dx = 0, dy = 0, dz = 0, w = 0; const ir = inRest(x, z), is = inStudio(x, z);
    for (const l of L) { const ax = l.p.x - x, ay = l.p.y - y, az = l.p.z - z, h2 = ax * ax + az * az; if (h2 > 190) continue; let k = 1 / (h2 + ay * ay * .7 + (l.s ?? 1.2) ** 2); k *= Math.max(0, 1 - h2 / 190); if (l.in !== ir) k *= .3; if (is !== l.st && (l.in || ir)) k *= .1; r += l.r * k; g += l.g * k; b += l.b * k; const q = (l.r + l.g + l.b) * k, n = q / Math.sqrt(h2 + ay * ay + .01); dx += ax * n; dy += ay * n; dz += az * n; w += q; }
    const o = (j * NX + i) * 4; E[o] = r; E[o + 1] = g; E[o + 2] = b; E[o + 3] = 1; w = w || 1; D[o] = dx / w; D[o + 1] = dy / w; D[o + 2] = dz / w; D[o + 3] = 1; }
  const half = (a: Float32Array) => { const h = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) h[i] = THREE.DataUtils.toHalfFloat(Math.min(6e4, a[i])); const t = new THREE.DataTexture(h, NX, NZ, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  return { E: half(E), D: half(D) };
}
const PARS = `uniform sampler2D lfE, lfD; uniform vec4 lfR; uniform vec2 lfK;\n`;
const MAIN = /* glsl */`#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP )
{ vec3 lW = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition; vec3 lN = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz; vec2 lU = ( lW.xz - lfR.xy ) / lfR.zw;
  if( all( greaterThan( lU, vec2( 0.0 ) ) ) && all( lessThan( lU, vec2( 1.0 ) ) ) ) { vec3 lE = texture2D( lfE, lU ).rgb, lD = texture2D( lfD, lU ).xyz; float ll = min( length( lD ), .92 ); vec3 ld = lD / max( length( lD ), 1e-3 );
    float hf = lW.y > 3.4 ? exp( - ( lW.y - 3.4 ) * .5 ) : 1.0; float nl = max( 0.0, ( dot( lN, ld ) + .35 ) / 1.35 ); vec3 lI = lE * hf * lfK.x * ( ( 1.0 - ll ) * ( .72 + .28 * lN.y ) + ll * nl * 1.5 );
    iblIrradiance += lI * PI;
    #if defined( RE_IndirectSpecular )
      { vec3 lV = normalize( cameraPosition - lW ), lH = normalize( lV + ld ); float lr = max( material.roughness, .16 ), la = lr * lr, dn = max( dot( lN, lH ), 0.0 ), lq = dn * dn * ( la * la - 1.0 ) + 1.0; radiance += lE * hf * lfK.y * min( la * la / ( lq * lq ) * .3, 5.0 ) * step( 0.0, dot( lN, ld ) + .2 ); }
    #endif
  } }
#endif`;
export function installField(scene: THREE.Scene, f: { E: THREE.Texture; D: THREE.Texture }) {
  const u = { lfE: { value: f.E }, lfD: { value: f.D }, lfR: { value: new THREE.Vector4(X0, Z0, WX, WZ) }, lfK: { value: new THREE.Vector2(1, 1) } }; const undo: (() => void)[] = [], seen = new Set<THREE.Material>();
  const patch = (m: THREE.Material) => { if (seen.has(m) || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial || m.userData.noField) return; seen.add(m); const has = (k: string) => Object.prototype.hasOwnProperty.call(m, k), own = has('onBeforeCompile'), ownK = has('customProgramCacheKey'), f0 = m.onBeforeCompile, k0 = m.customProgramCacheKey, key = k0.call(m);
    m.onBeforeCompile = function (s, r) { f0.call(m, s, r); if (!s.fragmentShader.includes('#include <lights_fragment_maps>')) return; Object.assign(s.uniforms, u); s.fragmentShader = PARS + s.fragmentShader.replace('#include <lights_fragment_maps>', MAIN); }; m.customProgramCacheKey = () => key + '|lantern-field'; m.needsUpdate = true;
    undo.push(() => { if (own) m.onBeforeCompile = f0; else delete (m as { onBeforeCompile?: unknown }).onBeforeCompile; if (ownK) m.customProgramCacheKey = k0; else delete (m as { customProgramCacheKey?: unknown }).customProgramCacheKey; m.needsUpdate = true; }); };
  const scan = () => scene.traverse(o => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) patch(x); }); scan();
  return { u, scan, dispose() { undo.forEach(q => q()); undo.length = 0; f.E.dispose(); f.D.dispose(); } };
}
interface Slot { L: THREE.PointLight; a: Lamp | null; k: number }
export function createLights(ctx: StageContext, all: Lamp[], zones: KeyZone[]) {
  const { scene, player } = ctx, lamps = all.filter(l => l.real), low = ctx.quality.level === 'low'; const slots: Slot[] = Array.from({ length: low ? 3 : 5 }, () => { const L = new THREE.PointLight(0xffffff, 0, 10, 1.9); scene.add(L); return { L, a: null, k: 0 }; });
  const spot = new THREE.SpotLight(0xffffff, 0, 14, .7, .5, 1.7); spot.castShadow = !low; spot.shadow.mapSize.setScalar(1536); spot.shadow.bias = -.0004; spot.shadow.normalBias = .012; spot.shadow.radius = 4; spot.shadow.camera.near = .2; scene.add(spot, spot.target); let zone: KeyZone | null = null, zk = 0, first = 3; const eye = V(), fw = V();
  return { spot, update(dt: number) {
    fw.set(player.forward.x, 0, player.forward.z); if (fw.lengthSq() < .02) fw.set(0, 0, 0); else fw.normalize(); eye.copy(player.position).addScaledVector(fw, player.aiming ? 5 : 4);
    const score = (a: Lamp) => { const bx = a.p.x - player.position.x, bz = a.p.z - player.position.z, bd = Math.hypot(bx, bz), behind = bd > 5 && bx * fw.x + bz * fw.z < 0; const d2 = (a.p.x - eye.x) ** 2 + (a.p.z - eye.z) ** 2; if (inRest(a.p.x, a.p.z) !== inRest(player.position.x, player.position.z) && bd > 6) return .01 * a.real! / (d2 + 9); return (behind ? .1 : 1) * a.real! / (d2 + 9); };
    const best = lamps.map(a => ({ a, s: score(a) * (slots.some(s => s.a === a) ? 1.35 : 1) })).sort((p, q) => q.s - p.s).slice(0, slots.length).map(x => x.a);
    for (const s of slots) { if (s.a && best.includes(s.a)) s.k = Math.min(1, s.k + dt * 2.5); else { s.k -= dt * 3; if (s.k <= 0 || !s.a) { const n = best.find(a => !slots.some(o => o.a === a)); s.a = n ?? null; s.k = 0; if (n) { s.L.position.copy(n.p); s.L.color.setHex(n.c); s.L.distance = n.d ?? 9; } } } if (first) s.k = s.a ? 1 : 0; s.L.intensity = s.a ? s.a.real! * clamp(s.k) * (s.a.flick?.() ?? 1) : 0; }
    let z: KeyZone | null = null, zd = 1; for (const q of zones) { const d = Math.hypot(q.at.x - eye.x, q.at.z - eye.z) / q.r, e = Math.hypot(q.at.x - player.position.x, q.at.z - player.position.z) / q.r, m = Math.min(d, e * 1.05); if (m < zd) { zd = m; z = q; } }
    if (z !== zone) { zk -= dt * 4; if (zk <= 0 || first) { zone = z; zk = first ? 1 : 0; if (zone) { spot.position.copy(zone.p); spot.target.position.copy(zone.t); spot.target.updateMatrixWorld(); spot.color.setHex(zone.c); spot.angle = zone.angle; spot.penumbra = zone.pen; spot.distance = zone.d; } } } else if (zone) zk = Math.min(1, zk + dt * 2.5); spot.intensity = zone ? zone.i * clamp(zk) * (zone.k?.() ?? 1) : 0; if (first) first--;
  } };
}
void STUDIO;
