/** People on rails: every pose is a function of the time in the running round, so the planner can jump to any point of the programme. */
import * as THREE from 'three'; import { CLIPS, createHuman, type ClipName, type Expression, type Human, type HumanOpts } from '../../kits/human'; import { ground } from './world';
export interface Key { t: number; x?: number; z?: number; /** facing when standing */ yaw?: number; clip?: ClipName; /** clip used to walk to the next key */ go?: ClipName; phase?: number; speed?: number; ex?: Expression; w?: number; look?: (() => THREE.Vector3 | null) | null; lift?: number; hide?: boolean }
type Full = Required<Omit<Key, 'look' | 'phase' | 'ex' | 'w'>> & Pick<Key, 'look' | 'phase' | 'ex' | 'w'>;
const v = new THREE.Vector3(); const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export class Track {
  keys: Full[] = []; i = -1; x = 0; z = 0; yaw = 0; vel = new THREE.Vector3(); private mode = ''; private y = 0;
  constructor(public h: Human, keys: Key[], public loop: number) { let p: Full = { t: 0, x: 0, z: 0, yaw: 0, clip: 'idle', go: 'walk', speed: 1, lift: 0, hide: false }; for (const k of keys) { p = { ...p, phase: undefined, ...k } as Full; this.keys.push(p); } }
  update(lt: number, dt: number, snap = false) {
    const K = this.keys, n = K.length, h = this.h; let i = 0; while (i < n - 1 && K[i + 1].t <= lt) i++; const a = K[i], b = K[(i + 1) % n], T = (i + 1 < n ? b.t : this.loop + b.t) - a.t; const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), walk = d > 0.12 && T > 0.01 && T < 60 && !b.hide && !a.hide; const f = walk ? Math.min(1, (lt - a.t) / T) : 0; this.x = a.x + dx * f; this.z = a.z + dz * f; const sp = walk ? d / T : 0; this.vel.set(walk ? dx / T : 0, 0, walk ? dz / T : 0);
    // small steps (stepping in for a kiss, getting up) are glides, not walks
    const real = walk && sp > 0.3; const want = real ? Math.atan2(-dx, -dz) : a.yaw; const e = turn(want - this.yaw); this.yaw = snap ? want : this.yaw + e * (1 - Math.exp(-dt * 5)); const y = ground(this.x, this.z) + (a.lift + (b.lift - a.lift) * f); this.y = snap ? y : this.y + (y - this.y) * Math.min(1, dt * 9);
    if (i !== this.i || snap) { this.i = i; const c = real ? a.go : a.clip, m = c + real + sp.toFixed(2); if (m !== this.mode || a.phase !== undefined || snap) { this.mode = m; const s = real ? sp / ((CLIPS[c].v ?? 1.35) * h.height / 1.75) : a.speed; h.setClip(c, { fade: snap ? 0 : 0.4, speed: s, phase: a.phase }); } h.setExpression(a.ex ?? 'neutral', a.w ?? 0.8); }
    h.lookAt(a.look?.() ?? null); h.root.visible = !a.hide; h.root.position.set(this.x, this.y, this.z); h.root.rotation.y = this.yaw;
  }
}
/** createHuman plus a light copy of the same person that follows the same skeleton and is shown from some distance */
export function makePerson(o: HumanOpts): Human {
  const h = createHuman(o), f = createHuman({ ...o, lod: 'far' }); let near: THREE.SkinnedMesh | null = null; const list: THREE.SkinnedMesh[] = []; h.root.traverse(q => { if (!near && (q as THREE.SkinnedMesh).isSkinnedMesh) near = q as THREE.SkinnedMesh; }); f.root.traverse(q => { if ((q as THREE.SkinnedMesh).isSkinnedMesh) list.push(q as THREE.SkinnedMesh); }); const ref = near as THREE.SkinnedMesh | null;
  if (ref) for (const m of list) { m.bind(ref.skeleton, m.bindMatrix); m.visible = false; m.userData.light = true; ref.parent!.add(m); } return h;
}
interface Part { m: THREE.Mesh; small: boolean; cast: boolean; main: boolean; light: boolean }
/** Steps skeletons less often far away and drops eyes, hair and shadows with the distance seen through the lens. */
export class Cast {
  private list: { h: Human; acc: number; n: number; parts: Part[]; twin: boolean; lod: number; range: number }[] = []; private k = 0; private fwd = new THREE.Vector3();
  add(h: Human, range = 90) { const parts: Part[] = []; h.root.traverse(o => { const m = o as THREE.SkinnedMesh; if (m.isMesh) parts.push({ m, small: m.isSkinnedMesh && !m.castShadow, cast: m.castShadow, main: false, light: !!m.userData.light }); }); for (const w of [false, true]) { let top = 0, best: Part | null = null; for (const p of parts) { const n = p.m.geometry.index?.count ?? 0; if (p.light === w && p.cast && (p.m as THREE.SkinnedMesh).isSkinnedMesh && n > top) { top = n; best = p; } } if (best) best.main = true; } this.list.push({ h, acc: 0, n: this.list.length % 6, parts, twin: parts.some(p => p.light), lod: -1, range }); return h; }
  update(dt: number, cam: THREE.PerspectiveCamera, snap: boolean) {
    this.k++; cam.getWorldDirection(this.fwd); const c = cam.position, tan = Math.tan(cam.fov * 0.00873), zoom = tan / 0.6, cone = Math.cos(Math.min(1.5, Math.atan(tan * 2) + 0.06));
    for (const e of this.list) { const r = e.h.root; e.acc += dt; if (!r.visible) continue; v.copy(r.position).sub(c); v.y = 0; const d = v.length(), q = d * Math.min(1, zoom), out = d > 3 && v.dot(this.fwd) / d < cone - 1.6 / d; const lod = (out && d > 14) || d > e.range ? 4 : q < 8 ? 0 : q < 15 ? 1 : q < 38 ? 2 : 3;
      if (lod !== e.lod) { e.lod = lod; for (const p of e.parts) { const skin = (p.m as THREE.SkinnedMesh).isSkinnedMesh; p.m.visible = lod < 4 && !(p.small && lod >= 2) && (!skin || !e.twin || p.light === lod >= 2); p.m.castShadow = p.cast && (lod === 0 || p.main && lod < 3); } }
      const every = snap ? 1 : lod === 4 ? 10 : out ? 5 : q < 24 ? 1 : q < 44 ? 2 : 4; if ((this.k + e.n) % every) continue; e.h.update(Math.min(e.acc, 0.25)); e.acc = 0; } }
}
/** keeps an object in somebody's hand, oriented by the body */
export interface Held { o: THREE.Object3D; h: Human; side: 'left' | 'right'; off: THREE.Vector3; rot: THREE.Euler; on: () => boolean }
const q = new THREE.Quaternion(), qh = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
export function hold(l: Held) { l.o.visible = l.on() && l.h.root.visible; if (!l.o.visible) return; l.h.handWorld(l.side, l.o.position); q.setFromAxisAngle(UP, l.h.root.rotation.y); l.o.quaternion.copy(q).multiply(qh.setFromEuler(l.rot)); l.o.position.add(v.copy(l.off).applyQuaternion(l.o.quaternion)); }
