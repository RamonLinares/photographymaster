/** Small deterministic scripting layer: looping segment timelines for people, hand props that follow, level-of-detail stepping. */
import * as THREE from 'three';
import { CLIPS, type ClipName, type Expression, type Human } from '../../kits/human';
import { ground } from './world';

export interface Seg { /** seconds (ignored for walks) */ d?: number; /** walk through these points */ to?: [number, number][]; v?: number; clip?: ClipName; phase?: number; once?: boolean; yaw?: number; ex?: Expression; look?: () => THREE.Vector3 | null; /** on entering */ go?: () => void; tag?: string }
const v = new THREE.Vector3();
/** plays segments in a loop. `tag`/`local` tell which segment runs and for how long */
export class Script {
  x: number; z: number; yaw: number; i = 0; local = 0; vel = new THREE.Vector3(); lift = 0; private want: number; private segs: (Seg & { T: number; pts?: [number, number][]; cum?: number[] })[] = [];
  constructor(public h: Human, x: number, z: number, yaw: number, segs: Seg[]) {
    this.x = x; this.z = z; this.yaw = this.want = yaw; let px = x, pz = z;
    for (const s of segs) { if (s.to) { const pts: [number, number][] = [[px, pz], ...s.to], cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])); [px, pz] = pts[pts.length - 1]; this.segs.push({ ...s, pts, cum, T: cum[cum.length - 1] / (s.v ?? 1.1) }); } else this.segs.push({ ...s, T: s.d ?? 3 }); }
    this.enter(); this.place(1);
  }
  get seg() { return this.segs[this.i]; } get tag() { return this.segs[this.i].tag ?? ''; } get cycle() { return this.segs.reduce((a, s) => a + s.T, 0); }
  /** fast-forward */ skip(t: number) { for (; t > 0; t -= 0.25) this.step(Math.min(t, 0.25)); this.place(1); this.yaw = this.want; this.h.root.rotation.y = this.yaw; } pad(t: number) { this.segs[this.segs.length - 1].T += t; }
  private enter() { const s = this.seg, h = this.h; if (s.clip || s.to) { const c = s.clip ?? 'walk'; const sp = s.to ? (s.v ?? 1.1) / ((CLIPS[c].v ?? 1.35) * h.height / 1.75) : 1; h.setClip(c, { speed: sp, fade: 0.35, once: s.once, phase: s.phase ?? (s.once ? 0 : undefined) }); } if (s.yaw !== undefined) this.want = s.yaw; if (s.ex) h.setExpression(s.ex); h.lookAt(s.look?.() ?? null); s.go?.(); }
  private step(dt: number) { this.local += dt; while (this.local >= this.seg.T) { const s = this.seg; this.local -= s.T; if (s.pts) { [this.x, this.z] = s.pts[s.pts.length - 1]; } this.i = (this.i + 1) % this.segs.length; this.enter(); }
    const s = this.seg; if (s.pts && s.cum) { const u = this.local * (s.v ?? 1.1); let k = 1; while (k < s.cum.length - 1 && u > s.cum[k]) k++; const a = s.pts[k - 1], b = s.pts[k], f = (u - s.cum[k - 1]) / Math.max(1e-6, s.cum[k] - s.cum[k - 1]); this.x = a[0] + (b[0] - a[0]) * f; this.z = a[1] + (b[1] - a[1]) * f; this.want = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])); const q = s.v ?? 1.1, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; this.vel.set((b[0] - a[0]) / l * q, 0, (b[1] - a[1]) / l * q); } else this.vel.set(0, 0, 0); }
  private place(k: number) { let e = this.want - this.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); this.yaw += e * k; const r = this.h.root; const y = ground(this.x, this.z) + this.lift; r.position.set(this.x, k === 1 ? y : r.position.y + (y - r.position.y) * Math.min(1, k * 2.5), this.z); r.rotation.y = this.yaw; }
  /** moves the body; the skeleton is stepped by Cast */
  update(dt: number) { if (dt <= 0) return; this.step(dt); this.place(1 - Math.exp(-dt * 6)); }
}
/** pads the shorter loop so that two scripts stay in step for ever */ export const sync = (a: Script, b: Script) => { const d = a.cycle - b.cycle; (d > 0 ? b : a).pad(Math.abs(d)); };
/** Steps every skeleton, less often when far away or behind the camera; hides what is out of reach. */
export class Cast {
  list: { h: Human; acc: number; n: number; small: THREE.Object3D[]; far: boolean; range: number }[] = []; private k = 0; private fwd = new THREE.Vector3();
  add(h: Human, range = 150) { const small: THREE.Object3D[] = []; h.root.traverse(o => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && !m.castShadow) small.push(m); }); this.list.push({ h, acc: this.list.length * 0.001, n: this.list.length % 6, small, far: false, range }); return h; }
  update(dt: number, cam: THREE.Camera) {
    this.k++; cam.getWorldDirection(this.fwd); const c = cam.position;
    for (const e of this.list) { const r = e.h.root; e.acc += dt; if (!r.visible) continue; v.copy(r.position).sub(c); const d = v.length(), behind = v.dot(this.fwd) < -2.5; const every = behind ? (d < 12 ? 3 : 8) : d < 26 ? 1 : d < 48 ? 2 : d < 80 ? 4 : 6; const far = d > 32; if (far !== e.far) { e.far = far; for (const o of e.small) o.visible = !far; } if ((this.k + e.n) % every) continue; e.h.update(Math.min(e.acc, 0.25)); e.acc = 0; }
  }
}
/** keeps an object in somebody's hand, oriented by the body */
export interface Held { o: THREE.Object3D; h: Human; side: 'left' | 'right'; off: THREE.Vector3; rot: THREE.Euler; on: boolean }
const q = new THREE.Quaternion(), qh = new THREE.Quaternion();
export function hold(l: Held) { l.o.visible = l.on && l.h.root.visible; if (!l.o.visible) return; l.h.handWorld(l.side, l.o.position); q.setFromAxisAngle(v.set(0, 1, 0), l.h.root.rotation.y); l.o.quaternion.copy(q).multiply(qh.setFromEuler(l.rot)); l.o.position.add(v.copy(l.off).applyQuaternion(l.o.quaternion)); }
export const bump = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
export const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
