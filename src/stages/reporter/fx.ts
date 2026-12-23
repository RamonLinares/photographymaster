/** Fire, water jets, smoke and the breaking light. World state only advances through update(dt). */
import * as THREE from 'three';
import { createSteam, type Fx } from '../../kits/atmosphere';

const NOISE = /* glsl */`float h1( vec3 p ){ p = fract( p * .1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float n3( vec3 p ){ vec3 i = floor( p ), f = fract( p ); f = f*f*( 3.0-2.0*f ); return mix( mix( mix( h1( i ), h1( i+vec3( 1,0,0 ) ), f.x ), mix( h1( i+vec3( 0,1,0 ) ), h1( i+vec3( 1,1,0 ) ), f.x ), f.y ), mix( mix( h1( i+vec3( 0,0,1 ) ), h1( i+vec3( 1,0,1 ) ), f.x ), mix( h1( i+vec3( 0,1,1 ) ), h1( i+vec3( 1,1,1 ) ), f.x ), f.y ), f.z ); }`;
/** flame tongues: upright cards that turn towards the camera, HDR additive. [x, y, z, width, height] */
export function createFlames(list: [number, number, number, number, number][]) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]);
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(f => [f[0], f[1], f[2]])), 3)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f, i) => [f[3], f[4], i * 7.31])), 3)); g.instanceCount = list.length;
  const u = { time: { value: 0 }, power: { value: 1 } };
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, side: THREE.DoubleSide, uniforms: u, vertexShader: /* glsl */`attribute vec3 aP, aS; varying vec2 vU; varying float vS; void main(){ vU = vec2( position.x * 2.0, position.y ); vS = aS.z; vec3 d = cameraPosition - aP; vec2 r = normalize( vec2( d.z, -d.x ) + 1e-4 ); vec3 p = aP + vec3( r.x, 0, r.y ) * position.x * aS.x + vec3( 0, position.y * aS.y, 0 ); gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 ); }`,
    fragmentShader: /* glsl */`precision highp float; varying vec2 vU; varying float vS; uniform float time, power; ${NOISE}
void main(){ float t = time * 1.7 + vS; float a = n3( vec3( vU.x * 1.6 + vS, vU.y * 1.7 - t, t * .23 ) ), b = n3( vec3( vU.x * 3.7 - vS, vU.y * 3.9 - t * 1.7, t * .5 ) ), c = n3( vec3( vU.x * 9.0, vU.y * 8.0 - t * 2.6, t ) ); float n = a * .55 + b * .3 + c * .15;
 float x = vU.x + ( a - .5 ) * 1.1 * vU.y; float w = mix( .92, .18, pow( vU.y, .8 ) ); float s = 1.0 - abs( x ) / w; s += ( n - .52 ) * 2.1; s *= 1.0 - smoothstep( .45, 1.0, vU.y + ( .5 - n ) * .5 ); s *= smoothstep( 0.0, .07, vU.y ) * smoothstep( 1.0, .75, abs( vU.x ) ); s = clamp( s, 0.0, 1.0 );
 float pulse = .8 + .35 * n3( vec3( time * 5.0, vS, 0.0 ) ); vec3 col = mix( vec3( 1.5, .16, .012 ), vec3( 4.6, 1.35, .16 ), smoothstep( .12, .5, s ) ); col = mix( col, vec3( 9.0, 5.2, 1.7 ), smoothstep( .5, .95, s ) ); gl_FragColor = vec4( col * s * s * pulse * power, 0.0 ); }` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 12; return { object: o, power: u.power, update(dt: number) { u.time.value += dt; } };
}
export interface SprayOpts { count: number; life: number; size: number; color: THREE.Color; spread: number; gravity?: number; opacity?: number; additive?: boolean; emitters?: number; seed?: number; /** share of the spread that applies at birth (0 = tight nozzle) */ drag?: number; floor?: number; area?: number }
/** Ballistic droplets. The streak of a drop is the distance it flew during the last step: 1/2000 s freezes beads, 1/60 s draws threads. */
export class Spray {
  object: THREE.Mesh; private u; readonly p0: THREE.Vector3[]; readonly v0: THREE.Vector3[];
  constructor(o: SprayOpts) {
    const E = o.emitters ?? 1; this.p0 = Array.from({ length: E }, () => new THREE.Vector3()); this.v0 = Array.from({ length: E }, () => new THREE.Vector3());
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]); const r = (i: number, s: number) => { const x = Math.sin(i * 12.9898 + s * 78.233 + (o.seed ?? 1) * 3.7) * 43758.5453; return x - Math.floor(x); };
    const a = new Float32Array(o.count * 4), b = new Float32Array(o.count * 4); for (let i = 0; i < o.count; i++) { const u = r(i, 1) * 6.2832, c = r(i, 2) * 2 - 1, k = Math.cbrt(r(i, 3)), q = Math.sqrt(1 - c * c); a.set([Math.cos(u) * q * k, c * k, Math.sin(u) * q * k, r(i, 4)], i * 4); b.set([i % E, r(i, 5), r(i, 6), r(i, 7)], i * 4); } g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aE', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = o.count;
    const u = this.u = { time: { value: 0 }, streak: { value: 1 / 60 }, p0: { value: this.p0 }, v0: { value: this.v0 }, life: { value: o.life }, size: { value: o.size }, spread: { value: o.spread }, grav: { value: o.gravity ?? -9.8 }, color: { value: o.color }, op: { value: o.opacity ?? 0.9 }, tight: { value: o.drag ?? 1 }, floorY: { value: o.floor ?? -10 }, area: { value: o.area ?? 0 }, gain: { value: 1 } };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...(o.additive ? { blending: THREE.AdditiveBlending, premultipliedAlpha: true } : {}), uniforms: u, vertexShader: /* glsl */`attribute vec4 aR, aE; uniform vec3 p0[${E}], v0[${E}]; uniform float time, streak, life, size, spread, grav, tight, floorY, area; varying vec2 vU; varying float vA, vK;
void main(){ int e = int( aE.x + .5 ); float L = life * ( .75 + .25 * aE.y ), c = time / L + aR.w, a = fract( c ) * L, id = floor( c ); float s = sin( id * 2.399 + aE.z * 6.283 ), k = cos( id * 2.399 + aE.z * 6.283 ); vec3 rd = vec3( aR.x * k - aR.z * s, aR.y, aR.x * s + aR.z * k );
 vec3 v = v0[e] * ( .96 + .08 * aE.w ) + rd * spread; vec3 acc = vec3( 0, grav, 0 ); vec3 p = p0[e] + rd * area + v * a + .5 * acc * a * a + rd * tight * a * a * .4; vec3 vel = v + acc * a; float d = max( .05, distance( p, cameraPosition ) ); float w = max( size * ( .45 + aE.y * aE.y * 1.3 ), d * .00055 ); float len = length( vel ) * streak * .5 + w;
 vec3 dir = normalize( vel ), vv = normalize( p - cameraPosition ), sd = normalize( cross( dir, vv ) + 1e-5 ); vU = position.xy; vK = len / w; vec3 q = p + sd * position.x * w + dir * position.y * len; vA = min( 1.0, 1.7 / sqrt( vK ) ) * smoothstep( 0.0, .02, a ) * smoothstep( L, L * .8, a ) * smoothstep( .1, .5, d ); if( p.y < floorY ) vA = 0.0; gl_Position = projectionMatrix * viewMatrix * vec4( q, 1.0 ); }`,
      fragmentShader: /* glsl */`precision highp float; varying vec2 vU; varying float vA, vK; uniform vec3 color; uniform float op, gain; void main(){ vec2 q = vU; float ey = max( 0.0, abs( q.y ) - ( 1.0 - 1.0 / vK ) ) * vK; float r = length( vec2( q.x, ey ) ); float body = smoothstep( 1.0, .55, r ); float hi = smoothstep( .6, .0, length( vec2( q.x + .3, ey - .3 ) ) ); vec3 c = color * ( .55 + .35 * r * r + 1.1 * hi ) * gain; float a = body * vA * op; gl_FragColor = ${o.additive ? 'vec4( c * a, 0.0 )' : 'vec4( c, a )'}; }` });
    this.object = new THREE.Mesh(g, m); this.object.frustumCulled = false; this.object.renderOrder = 25;
  }
  set gain(v: number) { this.u.gain.value = v; }
  update(dt: number) { this.u.time.value += dt; this.u.streak.value = Math.min(1 / 45, Math.max(dt, 1e-5)); }
}
/** velocity that carries water from a to b in t seconds */
export const aim = (a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3, g = 9.8) => out.subVectors(b, a).divideScalar(t).setY((b.y - a.y) / t + 0.5 * g * t);

export function createFire(scene: THREE.Scene, density: number) {
  const X = 64, Y = 0.14, Z = 13.02; const at = (x: number, y: number, z: number, w: number, h: number): [number, number, number, number, number] => [X + x, Y + y, Z + z, w, h];
  const flames = createFlames([at(5.6, 0.2, 2.6, 1.8, 2.6), at(7.1, 0.2, 3.1, 2.4, 3.6), at(8.7, 0.2, 2.4, 1.9, 2.9), at(6.4, 0.1, 1.5, 1.1, 1.3), at(8.0, 0.1, 1.3, 1.0, 1.1), at(2.4, 0.8, 1.6, 1.8, 2.2), at(2.3, 5.0, 0.9, 1.9, 2.9), at(5.5, 5.1, 1.0, 1.7, 2.5), at(5.4, 5.2, 0.25, 1.4, 2.9), at(8.6, 5.0, 1.0, 1.8, 2.8), at(8.8, 5.3, 0.2, 1.5, 3.3), at(11.9, 5.0, 1.1, 1.9, 2.5), at(9.4, 0.2, 4.0, 2, 3), at(4.9, 0.2, 4.2, 2, 3)]); scene.add(flames.object);
  const n = (k: number) => Math.max(6, Math.round(k * Math.min(1, density))); const wind = new THREE.Vector3(-0.38, 0, -0.16);
  const smoke: Fx[] = [createSteam({ pos: [X + 5.5, 7.6, Z - 0.3], count: n(26), height: 24, radius: 0.9, spread: 7.5, color: 0x24211f, opacity: 0.75, life: 10, wind, light: 0.75, seed: 3 }), createSteam({ pos: [X + 9.6, 7.4, Z - 0.3], count: n(24), height: 21, radius: 0.9, spread: 6.4, color: 0x2e2a28, opacity: 0.7, life: 9, wind, light: 0.8, seed: 8 }),
    createSteam({ pos: [X + 7.1, 3.4, Z + 0.4], count: n(14), height: 7, radius: 0.8, spread: 2.2, color: 0x4a3a30, opacity: 0.5, life: 4.5, wind: new THREE.Vector3(-0.2, 0, -0.35), light: 0.8, seed: 5 }), createSteam({ pos: [X + 11.8, 2.1, Z + 0.3], count: n(12), height: 5, radius: 0.5, spread: 1.7, color: 0x6a6460, opacity: 0.5, life: 4, wind: new THREE.Vector3(-0.15, 0, -0.5), light: 0.85, seed: 6 }),
    // haze drifting down the street, and steam where the jets land
    createSteam({ pos: [X + 3, 0.4, 8], count: n(12), height: 4, radius: 5, spread: 5.5, color: 0x8d8a88, opacity: 0.13, life: 14, wind: new THREE.Vector3(-1.2, 0, -0.1), light: 0.9, seed: 9 }), createSteam({ pos: [X + 5.5, 6.4, Z - 0.35], count: n(12), height: 2.6, radius: 0.6, spread: 1.6, color: 0xe6e8ea, opacity: 0.42, life: 1.6, wind: new THREE.Vector3(0, 0, -0.9), light: 0.85, seed: 12 })];
  for (const s of smoke) scene.add(s.object);
  const embers = new Spray({ count: n(90), life: 3.6, size: 0.012, color: new THREE.Color(9, 2.6, 0.5), spread: 1.3, gravity: 1.1, additive: true, emitters: 3, seed: 5, drag: 0.9, area: 0.6, opacity: 1 }); embers.p0[0].set(X + 7.1, 2.6, Z - 0.2); embers.v0[0].set(-0.5, 1.2, -0.7); embers.p0[1].set(X + 5.5, 7.2, Z - 0.3); embers.v0[1].set(-0.6, 1.9, -0.4); embers.p0[2].set(X + 8.6, 7.2, Z - 0.3); embers.v0[2].set(-0.6, 2.1, -0.4); scene.add(embers.object);
  const cam = new THREE.Vector3(); let t = 0; return { flicker: 1, update(dt: number, c: THREE.Vector3) { t += dt; cam.copy(c); this.flicker = 0.82 + 0.12 * Math.sin(t * 11.3) * Math.sin(t * 7.1 + 1) + 0.12 * Math.sin(t * 17.9 + 2) * Math.sin(t * 3.3) + 0.06 * Math.sin(t * 31); flames.update(dt); embers.update(dt); for (const s of smoke) s.update(dt, cam); } };
}
/** cloud gaps drifting over the sun: 0.45 (thin cloud) .. 1 (open). Mostly soft, with a clear break about every 40 s */
export function sunGap(t: number) { const n = 0.66 + 0.3 * Math.sin(t * 0.155 + 0.9) + 0.2 * Math.sin(t * 0.067 + 2.1) + 0.12 * Math.sin(t * 0.31); const s = Math.min(1, Math.max(0, (n - 0.28) / 0.5)); return 0.45 + 0.55 * s * s * (3 - 2 * s); }

/** Shapes the flat overcast deck of the sky kit into broken news-day cloud: dark ragged bellies, bright thin places, a torn opening on the sun's side. Multiplies what is behind it, HDR. */
export function createCloudBreaks(sunDir: THREE.Vector3) {
  const u = { time: { value: 0 }, sunD: { value: sunDir.clone().normalize() } };
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, transparent: true, uniforms: u, vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position = p.xyww; gl_Position.z *= .99999; }`,
    fragmentShader: /* glsl */`precision highp float; varying vec3 vD; uniform float time; uniform vec3 sunD; ${NOISE}
float fb( vec3 p ){ float a = 0.0, w = .5; for( int i = 0; i < 5; i++ ){ a += w * n3( p ); p = p * 2.03 + 7.1; w *= .5; } return a / .97; }
void main(){ vec3 d = normalize( vD ); float h = max( d.y, 0.0 ); vec2 q = d.xz / ( h + .16 ); vec3 p = vec3( q * .85 + time * vec2( .006, .003 ), 3.0 + time * .004 ); float w1 = fb( p * .8 + 11.0 ), w2 = fb( p * .8 + 31.0 ); float n = fb( p + vec3( w1, w2, 0.0 ) * 1.5 ), f = fb( p * 2.6 + vec3( w2, w1, 0.0 ) * 1.2 );
 float body = smoothstep( .36, .62, n * .8 + f * .24 ); float s = max( 0.0, dot( normalize( vec3( d.x, d.y * .6, d.z ) ), normalize( vec3( sunD.x, sunD.y * .6, sunD.z ) ) ) ); float gap = ( 1.0 - body ) * ( .55 + .75 * pow( s, 3.0 ) ); float edge = smoothstep( .0, .5, body ) * smoothstep( 1.0, .5, body );
 vec3 c = mix( vec3( 1.28, 1.24, 1.16 ), vec3( .37, .42, .51 ), body ); c *= .86 + .3 * f; c += vec3( .75, .68, .55 ) * gap * ( .5 + pow( s, 6.0 ) ) + vec3( .16, .14, .1 ) * edge; float k = smoothstep( -.01, .16, d.y ); gl_FragColor = vec4( mix( vec3( .93, .95, .98 ), c, k ), 1.0 ); }` });
  const o = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), m); o.frustumCulled = false; o.renderOrder = -900; o.name = 'cloud-breaks'; return { object: o, update(dt: number) { u.time.value += dt; } };
}
