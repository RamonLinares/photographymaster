/** Light budget: every lamp is an anchor; five shadowless point lights and one shadow-casting spot follow whatever the photographer is looking at. */
import * as THREE from 'three'; import type { StageContext } from '../../core/types'; import type { LampAnchor } from './world'; import { clamp, KERB, poolTexture, V } from './util';
export interface KeyZone { p: THREE.Vector3; t: THREE.Vector3; c: number; i: number; angle: number; pen: number; d: number; /** centre and radius in which it is active */ at: THREE.Vector3; r: number }
interface Slot { L: THREE.PointLight; a: LampAnchor | null; k: number }
export function createLights(ctx: StageContext, anchors: LampAnchor[], zones: KeyZone[]) {
  const { scene, player } = ctx; const slots: Slot[] = Array.from({ length: ctx.quality.level === 'low' ? 3 : 5 }, () => { const L = new THREE.PointLight(0xffffff, 0, 10, 1.9); scene.add(L); return { L, a: null, k: 0 }; });
  const spot = new THREE.SpotLight(0xffffff, 0, 14, .7, .5, 1.8); spot.castShadow = ctx.quality.level !== 'low'; spot.shadow.mapSize.setScalar(1024); spot.shadow.bias = -.0006; spot.shadow.normalBias = .02; spot.shadow.camera.near = .3; scene.add(spot, spot.target); let zone: KeyZone | null = null, zk = 0;
  // pools of light on the wet ground, one draw call
  const pools = anchors.filter(a => a.pool); const pm = new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false }); const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), pm, pools.length); const m = new THREE.Matrix4(), c = new THREE.Color(); pools.forEach((a, i) => { const [r, s] = a.pool!; const road = Math.abs(a.p.x) < 7 || Math.abs(a.p.z) < 5; const f = a.face; m.compose(V(a.p.x, (road ? .01 : KERB) + .016, a.p.z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), f ?? 0), V(r, 1, f === undefined ? r : 3.1)); inst.setMatrixAt(i, m); inst.setColorAt(i, c.setHex(a.c).multiplyScalar(s * .32)); }); inst.renderOrder = 2; inst.frustumCulled = false; scene.add(inst);
  const eye = V(), fw = V(); let first = true;
  return { spot, update(dt: number) {
    fw.set(player.forward.x, 0, player.forward.z).normalize(); eye.copy(player.position).addScaledVector(fw, player.aiming ? 7 : 5);
    const sc = (a: LampAnchor) => { const dx = a.p.x - eye.x, dz = a.p.z - eye.z, d2 = dx * dx + dz * dz; const bx = a.p.x - player.position.x, bz = a.p.z - player.position.z, bd = Math.hypot(bx, bz); const behind = bd > a.d * .8 && (bx * fw.x + bz * fw.z) / (bd || 1) < .1; const dy = Math.abs(a.p.y - player.position.y - 1.6); return (behind ? .05 : 1) * a.i * (a.k ?? 1) / (d2 + dy * dy * .5 + 14); };
    const best = anchors.map(a => ({ a, s: sc(a) * (slots.some(s => s.a === a) ? 1.3 : 1) })).sort((p, q) => q.s - p.s).slice(0, slots.length).map(x => x.a);
    for (const s of slots) { const keep = s.a && best.includes(s.a); if (keep) s.k = Math.min(1, s.k + dt * 3); else { s.k -= dt * 4; if (s.k <= 0 || !s.a) { const n = best.find(a => !slots.some(o => o.a === a)); s.a = n ?? null; s.k = 0; if (n) { s.L.position.copy(n.p); s.L.color.setHex(n.c); s.L.distance = n.d * 1.25; } } } if (first) s.k = s.a ? 1 : 0; s.L.intensity = s.a ? s.a.i * clamp(s.k) : 0; }
    if (!first || slots.every(s => s.a)) first = false;
    let z: KeyZone | null = null, zd = 1; for (const q of zones) { const d = Math.hypot(q.at.x - eye.x, q.at.z - eye.z) / q.r; if (d < zd) { zd = d; z = q; } }
    if (z !== zone) { zk -= dt * 4; if (zk <= 0) { zone = z; zk = 0; if (zone) { spot.position.copy(zone.p); spot.target.position.copy(zone.t); spot.target.updateMatrixWorld(); spot.color.setHex(zone.c); spot.angle = zone.angle; spot.penumbra = zone.pen; spot.distance = zone.d; } } } else if (zone) zk = Math.min(1, zk + dt * 2.5); spot.intensity = zone ? zone.i * clamp(zk) : 0;
  } };
}
