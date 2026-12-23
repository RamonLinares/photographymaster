/** Table-driven quadruped assembly: torso silhouette + neck + limb profiles + head callback. */
import type { Sculpt, Block, P3 } from './sculpt'; import type { MeshBuilder, VertexInfo } from './builder'; import { sstep } from './builder'; import { skeleton, FB, HB, type Joints } from './quad'; import { addCard, addTube, W, v3 } from './parts'; import type { Rng } from '../../core/rng';
export type R4 = [number, number, number, number]; export type R5 = [number, number, number, number, number];
export interface QuadSpec {
  j: Joints; /** [f, top, bottom, halfWidth] front->back */ torso: R4[]; /** head->chest [f,y,rx,rUp,rDown] */ neck: R5[]; /** nose->occiput [f,y,rx,rUp,rDown] */ head: R5[]; /** chin->angle */ jaw?: R5[];
  /** [joint, rx, rBack, rFront, offF?, offX?] */ front: [number, number, number, number, number?, number?][]; hind: [number, number, number, number, number?, number?][]; tail?: [number, number, number][] /* radius side, up, down per joint + tip */; tailTip?: P3; /** thick bushy tail stays in the sculpt */ tailSdf?: boolean;
  k: number; extra?: (S: Sculpt) => void; blocks: Block[]; paint: (v: VertexInfo) => void; ao?: number; neckK?: number; headK?: number; scap?: number; /** rad the mouth is open in the bind pose */ jawOpen?: number; /** [f1, f2, d] shorten the trunk: see Sculpt.rear */ rear?: [number, number, number];
}
export function buildQuad(S: Sculpt, B: MeshBuilder, q: QuadSpec) {
  S.rear = q.rear ?? null; const j = q.j; if (q.jawOpen && j.jaw) S.jawOpen = { f: j.jaw[0], y: j.jaw[1], th: q.jawOpen }; skeleton(S, j); const hf = j.hips[0], cf = j.chest[0]; const k = q.k;
  const tb = (f: number) => { const t = (f - hf) / (cf - hf), c = sstep(0.4, 1.0, t), h = 1 - sstep(0.0, 0.6, t), m = Math.max(0, 1 - c - h); return ['chest', c + 1e-4, 'hips', h, 'belly', m]; };
  S.torso(q.torso.map(r => [r[0], r[1], r[2], r[3], tb(r[0])] as any), { k });
  const n = j.neck.length, seq = [...Array.from({ length: n }, (_, i) => 'neck' + (n - 1 - i)), 'chest']; S.tube(q.neck.map((r, i) => { const u = (i / (q.neck.length - 1)) * (seq.length - 1), a = Math.min(seq.length - 2, Math.floor(u)), t = u - a; return [r[0], r[1], 0, r[2], r[3], r[4], [seq[a], 1 - t + 1e-4, seq[a + 1], t]] as any; }), { k: q.neckK ?? k * 1.3, tag: 'neck' });
  S.tube(q.head.map(r => [r[0], r[1], 0, r[2], r[3], r[4], 'head'] as any), { k: q.headK ?? k * 0.6, tag: 'head' }); if (q.jaw) S.tube(q.jaw.map(r => S.jw(r)).map(r => [r[0], r[1], 0, r[2], r[3], r[4], 'jaw'] as any), { k: (q.headK ?? k * 0.6) * 0.8, tag: 'jaw' });
  S.limb(j.front, FB, q.front, { k: k * 1.2 }); S.limb(j.hind, HB, q.hind, { k: k * 1.2 });
  if (j.tail && q.tail && q.tailSdf) { const t = j.tail, m = t.length; const rows = q.tail.map((r, i) => { const p = i < m ? t[i] : q.tailTip!; return [p[0], p[1], 0, r[0], r[1], r[2], i === 0 ? ['hips', 0.6, 'tail0', 0.4] : 'tail' + Math.min(m - 1, i)] as any; }); S.tube(rows, { k: k * 0.6, tag: 'tail', s: S.s * 0.6 }); }
  q.extra?.(S); S.mesh(q.blocks, B, q.paint, q.ao);
  if (j.tail && q.tail && !q.tailSdf) { const t = j.tail, m = t.length, rows = q.tail.map((r, i) => { const p = i < m ? t[i] : q.tailTip!; return [p[0], p[1], 0, r[0], (r[1] + r[2]) / 2, i === 0 ? 'hips' : 'tail' + (Math.min(m, i) - 1)] as any; }); const p0 = t[0], p1 = t[1]; rows.unshift([p0[0] + Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) * 0.55, p0[1] + (p0[1] - p1[1]) * 0.1, 0, q.tail[0][0] * 1.1, q.tail[0][1] * 1.1, 'hips']); addTube(S, B, rows, { paint: v => q.paint(v), seg: 8, sub: 4 }); }
}
/** upright or falling mane along a crest polyline (authoring [f,y]) */
export function crest(S: Sculpt, H: MeshBuilder, rng: Rng, pts: P3[], count: number, len: (u: number) => number, wid: number, color: (v: VertexInfo, tip: number, rnd: number, u: number) => void, o: { fall?: number; back?: number; grav?: number; seg?: number; jit?: number } = {}) {
  if (S.lod > 1) { count = Math.ceil(count / 5); wid *= 3.5; }
  { const n = 16, P: P3[] = []; for (let i = 0; i <= n; i++) { const s = (i / n) * (pts.length - 1), a = Math.min(pts.length - 2, Math.floor(s)), t = s - a, q = S.snap([pts[a][0] + (pts[a + 1][0] - pts[a][0]) * t, pts[a][1] + (pts[a + 1][1] - pts[a][1]) * t, 0]); P.push([q[0], q[1]]); } pts = P; }
  for (let i = 0; i < count; i++) { const u = (i + rng.next()) / count, s = u * (pts.length - 1), a = Math.min(pts.length - 2, Math.floor(s)), t = s - a, p = pts[a], q = pts[a + 1], f = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; const T = v3.norm(W([q[0] - p[0], q[1] - p[1], 0])); let up = v3.norm(v3.cross(T, [1, 0, 0])); if (up[1] < 0) up = v3.mul(up, -1); const sd = o.fall ? (rng.chance(0.86) ? 1 : -1) : (i & 1 ? 1 : -1), j = o.jit ?? 0.12; const x = rng.range(-0.3, 0.3) * wid * 0.5; let d = v3.add(up, T, (o.back ?? 0.2) + rng.range(-j, j)); d = v3.add(d, [1, 0, 0], sd * (o.fall ?? 0) + rng.range(-j, j)); addCard(S, H, rng, S.W([f, y, x]), [sd, 0.25, 0], v3.norm(d), len(u) * rng.range(0.8, 1.12), wid, { len: () => 0, wid, seg: o.seg ?? 2, grav: o.grav ?? 0, curl: 0, color: (v, tip, r) => { v.str = 0; color(v, tip, r, u); } }); }
}
/** tail switch / tuft: cards around the last tail joints */
export function tuft(S: Sculpt, H: MeshBuilder, rng: Rng, a: P3, b: P3, bone: string, count: number, len: number, wid: number, r: number, color: (v: VertexInfo, tip: number, rnd: number) => void, o: { spread?: number; grav?: number } = {}) {
  const id = S.id(bone), A = S.W(a), Bp = S.W(b), T = v3.norm(v3.sub(Bp, A)); if (S.lod > 1) { count = Math.ceil(count / 4); wid *= 2.2; } for (let i = 0; i < count; i++) { const t = rng.next(), an = rng.next() * Math.PI * 2, n = v3.norm([Math.cos(an), 0.0, Math.sin(an)]); const p = v3.add(v3.add(A, v3.sub(Bp, A), t), n, r), sp = o.spread ?? 0.15; addCard(S, H, rng, p, n, v3.norm(v3.add(T, n, rng.range(0, sp))), len * rng.range(0.7, 1.1), wid, { len: () => 0, wid, seg: 3, grav: o.grav ?? 0.1, color: (v, tip, r2) => { v.str = 0; color(v, tip, r2); } }, [id]); }
}
/** default bone-weight driven masks */
export const legW = (v: VertexInfo) => v.w('fb') + v.w('fc') + v.w('fd') + v.w('ff') + v.w('ha') + v.w('hb') + v.w('hc') + v.w('hf');
