/** Parametric body parts added to the same skinned geometry: eyes + lids, ears, horns/tusks/beaks, hair cards, feathers. */
import type { Rng } from '../../core/rng'; import { MeshBuilder, lerp, clamp, sstep, type VertexInfo } from './builder'; import type { Sculpt, P3 } from './sculpt';
type V = [number, number, number];
export const v3 = { sub: (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], cross: (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot: (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm: (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mul: (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k] };
/** authoring [f,y,x] -> world */ export const W = (p: P3 | number[], side = 1): V => [(p[2] ?? 0) * side, p[1] as number, -(p[0] as number)];
const cr = (P: V[], s: number): V => { const n = P.length - 1, i = Math.min(n - 1, Math.floor(s * n)), t = s * n - i, g = (k: number) => P[clamp(k, 0, n)], A = g(i - 1), B = g(i), C = g(i + 1), D = g(i + 2), t2 = t * t, t3 = t2 * t; return [0, 1, 2].map(k => 0.5 * (2 * B[k] + (C[k] - A[k]) * t + (2 * A[k] - 5 * B[k] + 4 * C[k] - D[k]) * t2 + (3 * B[k] - A[k] - 3 * C[k] + D[k]) * t3)) as V; };
const ONE = [1, 0, 0, 0];

/** Eyeball (kind=eye, drawn by the shader: iris, pupil, limbus, catchlight) + skin lids on bone lid*. dir = gaze (authoring f,y,x). */
export function addEye(S: Sculpt, B: MeshBuilder, o: { p: P3; r: number; dir: [number, number, number]; bone?: string; lid?: number; open?: number; seg?: number }) {
  const seg = o.seg ?? 12, head = o.bone ?? 'head';
  for (const sd of [1, -1]) {
    const c = W(o.p, sd), g = v3.norm(W(o.dir, sd)), r = v3.norm(v3.cross([0, 1, 0], g)), u = v3.cross(g, r), hb = [S.id(head)], v = B.info; const ring = (R: number, a0: number, a1: number, nA: number, nB: number, b0: number, b1: number, bone: number, eye: boolean, tint?: number) => {
      // a = polar angle from gaze axis for eye; for lids: latitude strips around axis r
      const base = B.n; for (let i = 0; i <= nA; i++) for (let j = 0; j <= nB; j++) {
        let n: V; if (eye) { const a = lerp(a0, a1, i / nA), b = (j / nB) * Math.PI * 2; n = v3.add(v3.add(v3.mul(g, Math.cos(a)), r, Math.sin(a) * Math.cos(b)), u, Math.sin(a) * Math.sin(b)); }
        else { const lat = lerp(a0, a1, i / nA), lon = lerp(b0, b1, j / nB); const cs = Math.cos(lon); n = v3.add(v3.add(v3.mul(r, Math.sin(lon)), g, cs * Math.cos(lat)), u, cs * Math.sin(lat)); }
        const p = v3.add(c, n, R); v.reset(-p[2], p[1], p[0], n[0], n[1], n[2], 1); v.flow = [g[0], g[1], g[2]]; if (eye) { v.set(0xffffff); v.eye = 1; v.hair = 0; v.rough = 0.06; v.pat = [v3.dot(n, r), v3.dot(n, u), v3.dot(n, g)]; } else { v.set(tint!); v.hair = 0.15; v.rough = 0.5; v.str = 0; v.ao = i === 0 ? 0.55 : 0.9; } B.vert(p[0], p[1], p[2], n[0], n[1], n[2], [bone], ONE, v);
      }
      for (let i = 0; i < nA; i++) for (let j = 0; j < nB; j++) { const a = base + i * (nB + 1) + j, b = a + 1, d = a + nB + 1, e = d + 1; if (eye) { B.tri(a, d, b); B.tri(b, d, e); } else { B.tri(a, b, d); B.tri(b, e, d); } }
    };
    ring(o.r, 0.001, 1.9, 6, seg, 0, 0, hb[0], true); const op = o.open ?? 0.5; const tint = o.lid ?? 0x2a211a; const lb = S.index.has('lidR') ? S.id('lid*') : hb[0], lidB = sd > 0 ? lb : S.mir[lb];
    ring(o.r * 1.09, op, 2.4, 4, 8, -1.5, 1.5, lidB, false, tint); // upper lid: from latitude `op` backwards over the top
    ring(o.r * 1.07, -2.2, -op * 1.15, 4, 8, -1.5, 1.5, hb[0], false, tint);
  }
}

/** Cupped leaf / flap ear, two-sided. dir = base->tip, open = direction the cup faces (authoring f,y,x). width(t): [left,right] extents as multiples of `wid`. */
export function addEar(S: Sculpt, B: MeshBuilder, o: { p: P3; dir: [number, number, number]; open: [number, number, number]; len: number; wid: number; cup?: number; thick?: number; prof?: (t: number) => [number, number]; bend?: number; wave?: number; bones?: string[]; split?: (t: number, u: number) => number; nu?: number; nv?: number; paint: (v: VertexInfo, inside: boolean, t: number, u: number) => void }) {
  const nu = o.nu ?? 6, nv = o.nv ?? 7, prof = o.prof ?? ((t: number) => { const w = Math.pow(Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.8)), 0.75) * (1 - t * 0.12); return [-w, w]; }), bones = o.bones ?? ['ear*'];
  for (const sd of [1, -1]) {
    const c = W(o.p, sd), d = v3.norm(W(o.dir, sd)); let n = W(o.open, sd); n = v3.norm(v3.add(n, d, -v3.dot(n, d))); let r = v3.cross(d, n); if (sd < 0) r = v3.mul(r, -1); const P = (t: number, u: number): V => { const [a, b] = prof(t); const uu = lerp(a, b, (u + 1) / 2); const cup = (o.cup ?? 0.35) * o.wid * (uu * uu) * (1 - 0.25 * t); const be = (o.bend ?? 0) * t * t * o.len; return v3.add(v3.add(v3.add(c, d, t * o.len), r, uu * o.wid), n, cup + be + (o.wave ?? 0) * o.wid * Math.sin(t * 7 + u * 2.4) * Math.abs((u + 1) / 2)); };
    const G: V[][] = [], N: V[][] = []; for (let i = 0; i <= nv; i++) { G.push([]); N.push([]); for (let j = 0; j <= nu; j++) { const t = i / nv, u = (j / nu) * 2 - 1, e = 0.02; const p = P(t, u); G[i].push(p); const du = v3.sub(P(t, Math.min(1, u + e)), P(t, Math.max(-1, u - e))), dt = v3.sub(P(Math.min(1, t + e), u), P(Math.max(0, t - e), u)); let nn = v3.norm(v3.cross(du, dt)); if (v3.dot(nn, n) < 0) nn = v3.mul(nn, -1); N[i].push(nn); } }
    const th = (o.thick ?? 0.12) * o.wid, id0 = S.id(bones[0]), id1 = bones[1] ? S.id(bones[1]) : id0, b0 = sd > 0 ? id0 : S.mir[id0], b1 = sd > 0 ? id1 : S.mir[id1]; const v = B.info; const base = B.n;
    for (const inside of [true, false]) for (let i = 0; i <= nv; i++) for (let j = 0; j <= nu; j++) { const t = i / nv, u = (j / nu) * 2 - 1, edge = Math.max(Math.abs(u), i === nv ? 1 : 0), q = inside ? 0 : th * (1 - Math.pow(edge, 3)); const nn = inside ? N[i][j] : v3.mul(N[i][j], -1), p = v3.add(G[i][j], N[i][j], -q); v.reset(-p[2], p[1], p[0] * sd, nn[0], nn[1], nn[2], 1); v.flow = [d[0], d[1], d[2]]; v.str = 0; v.ao = inside ? lerp(0.45, 1, clamp(t * 1.6) * 0.6 + Math.abs(u) * 0.4) : lerp(0.75, 1, clamp(t * 3)); o.paint(v, inside, t, u); const s = o.split ? clamp(o.split(t, u)) : 0; B.vert(p[0], p[1], p[2], nn[0], nn[1], nn[2], [b0, b1], [1 - s, s], v, (u + 1) / 2, t); }
    const K = (nu + 1) * (nv + 1); for (let q = 0; q < 2; q++) for (let i = 0; i < nv; i++) for (let j = 0; j < nu; j++) { const a = base + q * K + i * (nu + 1) + j, b = a + 1, c2 = a + nu + 1, e = c2 + 1; const nrm = v3.cross(v3.sub(G[i][j + 1], G[i][j]), v3.sub(G[i + 1][j], G[i][j])); const pos = v3.dot(nrm.some(z => z) ? nrm : [0, 0, 1], N[i][j]) > 0; if (pos === (q === 0)) { B.tri(a, b, c2); B.tri(b, e, c2); } else { B.tri(a, c2, b); B.tri(b, c2, e); } }
  }
}

/** Horn / tusk / beak / claw / quill: swept tube through pts (authoring). r(t) radius, flat = section squash [side, up]. */
export function addHorn(S: Sculpt, B: MeshBuilder, o: { pts: P3[]; r: (t: number) => number; bone: string; mirror?: boolean; seg?: number; rings?: number; flat?: (t: number) => [number, number]; paint: (v: VertexInfo, t: number, a: number) => void; ridge?: (t: number) => number; up?: V }) {
  const seg = o.seg ?? 8, rings = o.rings ?? 12; for (const sd of (o.mirror ?? true) ? [1, -1] : [1]) {
    const P = o.pts.map(p => W(p, sd)); const id = S.id(o.bone), bone = sd > 0 ? id : S.mir[id], base = B.n, v = B.info; const cen: V[] = [], sideA: V[] = [], upA: V[] = [];
    for (let i = 0; i <= rings; i++) { const t = i / rings, c = cr(P, t), T = v3.norm(v3.sub(cr(P, Math.min(1, t + 0.02)), cr(P, Math.max(0, t - 0.02)))); let s = v3.cross(T, o.up ?? [0, 1, 0]); if (Math.hypot(...s) < 0.05) s = v3.cross(T, [0, 0, 1]); s = v3.norm(s); if (i && v3.dot(s, sideA[i - 1]) < 0) s = v3.mul(s, -1); cen.push(c); sideA.push(s); upA.push(v3.norm(v3.cross(s, T))); }
    for (let i = 0; i <= rings; i++) { const t = i / rings, rr = o.r(t) * (o.ridge ? o.ridge(t) : 1), [fx, fy] = o.flat ? o.flat(t) : [1, 1]; for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); const p = v3.add(v3.add(cen[i], sideA[i], ca * rr * fx), upA[i], sa * rr * fy), n = v3.norm(v3.add(v3.mul(sideA[i], ca / Math.max(0.05, fx)), upA[i], sa / Math.max(0.05, fy))); v.reset(-p[2], p[1], p[0], n[0], n[1], n[2], 1); const T = v3.cross(upA[i], sideA[i]); v.flow = T; v.hair = 0; v.str = 0; v.rough = 0.45; o.paint(v, t, a); B.vert(p[0], p[1], p[2], n[0], n[1], n[2], [bone], ONE, v, j / seg, t); } }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = base + i * seg + j, b = base + i * seg + ((j + 1) % seg), c = a + seg, d = b + seg; const e = v3.cross(sideA[i], upA[i]), T = v3.sub(cen[i + 1], cen[i]); if (v3.dot(e, T) > 0) { B.tri(a, b, c); B.tri(b, d, c); } else { B.tri(a, c, b); B.tri(b, c, d); } }
  }
}

export interface CardOpts { len: (v: VertexInfo) => number; wid: number; seg?: number; /** droop 0..1 */ grav?: number; lift?: number; spread?: number; color: (v: VertexInfo, tip: number, rnd: number) => void; /** fixed direction (authoring) blended by dirW */ dir?: [number, number, number]; dirW?: number; curl?: number }
/** One hair tuft card (alpha strands). root in WORLD coords, normal n, growth d. */
export function addCard(S: Sculpt, H: MeshBuilder, rng: Rng, root: V, n: V, d: V, len: number, wid: number, o: CardOpts, bone?: number[]) {
  const seg = o.seg ?? 3, oi = [0, 0, 0, 0], ow = [0, 0, 0, 0]; if (bone) { oi[0] = bone[0]; ow[0] = 1; } else S.weights(root[0], root[1], root[2], oi, ow); const v = H.info, rnd = rng.next(), tile = Math.floor(rng.next() * 4) / 4; let p = v3.add(root, n, -0.04 * len), dir = d; let side = v3.norm(v3.cross(d, n)); const a = rng.range(-0.7, 0.7); side = v3.norm(v3.add(v3.mul(side, Math.cos(a)), n, Math.sin(a))); const base = H.n; v.names = S.names; v.oi = oi; v.ow = ow; const f0 = -root[2], y0 = root[1], x0 = Math.abs(root[0]);
  for (let i = 0; i <= seg; i++) { const t = i / seg; const nn = v3.norm(v3.add(v3.mul(n, 1), dir, 0.15)); for (const s of [-0.5, 0.5]) { const q = v3.add(p, side, s * wid * (1 - 0.35 * t)); v.reset(f0, y0, x0, nn[0], nn[1], nn[2], lerp(0.5, 1, t)); v.flow = dir; v.rough = 0.62; o.color(v, t, rnd); H.vert(q[0], q[1], q[2], nn[0], nn[1], nn[2], oi, ow, v, tile + (s + 0.5) * 0.25, t); } p = v3.add(p, dir, len / seg); dir = v3.norm(v3.add(v3.add(dir, [0, -1, 0], (o.grav ?? 0.3) * (1.6 / seg)), n, (o.curl ?? 0) / seg)); }
  for (let i = 0; i < seg; i++) { const a = base + i * 2; H.tri(a, a + 1, a + 2); H.tri(a + 1, a + 3, a + 2); }
}
/** Scatter tufts over the already polygonised surface where mask(v) > random. */
export function scatterCards(S: Sculpt, B: MeshBuilder, H: MeshBuilder, rng: Rng, count: number, mask: (f: number, y: number, x: number, nx: number, ny: number, nf: number) => number, o: CardOpts) {
  const cand: number[] = []; const w: number[] = []; let tot = 0; for (let i = 0; i < B.idx.length; i += 3) { const a = B.idx[i] * 3; if (B.misc[a + 2] > 0) continue; const m = mask(-B.pos[a + 2], B.pos[a + 1], Math.abs(B.pos[a]), Math.abs(B.nor[a]), B.nor[a + 1], -B.nor[a + 2]); if (m <= 0) continue; const b = B.idx[i + 1] * 3, c = B.idx[i + 2] * 3; const ar = Math.hypot(...v3.cross([B.pos[b] - B.pos[a], B.pos[b + 1] - B.pos[a + 1], B.pos[b + 2] - B.pos[a + 2]], [B.pos[c] - B.pos[a], B.pos[c + 1] - B.pos[a + 1], B.pos[c + 2] - B.pos[a + 2]])); tot += ar * m; cand.push(i); w.push(tot); }
  if (!cand.length) return; const probe = H.info; for (let q = 0; q < count; q++) {
    const r = rng.next() * tot; let lo = 0, hi = cand.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (w[m] < r) lo = m + 1; else hi = m; } let u = rng.next(), vv = rng.next(); if (u + vv > 1) { u = 1 - u; vv = 1 - vv; } const i = cand[lo], ia = B.idx[i] * 3, ib = B.idx[i + 1] * 3, ic = B.idx[i + 2] * 3; const L = (A: number[], k: number) => A[ia + k] * (1 - u - vv) + A[ib + k] * u + A[ic + k] * vv; const p: V = [L(B.pos, 0), L(B.pos, 1), L(B.pos, 2)], n = v3.norm([L(B.nor, 0), L(B.nor, 1), L(B.nor, 2)]), fl: V = [L(B.flow, 0), L(B.flow, 1), L(B.flow, 2)];
    let d = v3.norm(v3.add(fl, n, -v3.dot(fl, n))); if (o.dir) d = v3.norm(v3.add(v3.mul(d, 1 - (o.dirW ?? 0.5)), v3.norm(W(o.dir, p[0] >= 0 ? 1 : -1)), o.dirW ?? 0.5)); const sp = o.spread ?? 0.25; d = v3.norm(v3.add([d[0] + rng.range(-sp, sp), d[1] + rng.range(-sp, sp), d[2] + rng.range(-sp, sp)], n, o.lift ?? 0.4)); probe.reset(-p[2], p[1], Math.abs(p[0]), n[0], n[1], n[2], 1); const len = o.len(probe) * rng.range(0.7, 1.2); addCard(S, H, rng, p, n, d, len, o.wid * rng.range(0.7, 1.3), o);
  }
}

/** One feather: curved strip; the card shader draws barbs + rachis (misc.eye = 2 marks a feather). */
export function addFeather(H: MeshBuilder, root: V, dir: V, nrm: V, len: number, wid: number, oi: number[], ow: number[], paint: (v: VertexInfo, t: number, s: number) => void, o: { seg?: number; droop?: number; blunt?: number } = {}) {
  const seg = o.seg ?? 4, side = v3.norm(v3.cross(dir, nrm)), base = H.n, v = H.info; for (let i = 0; i <= seg; i++) { const t = i / seg; const p = v3.add(v3.add(root, dir, t * len), nrm, -(o.droop ?? 0.06) * t * t * len); for (const s of [-1, 1]) { const q = v3.add(p, side, s * wid * 0.5); const n = v3.norm(v3.add(nrm, side, s * 0.35)); v.reset(-q[2], q[1], q[0], n[0], n[1], n[2], 1); v.flow = dir; v.eye = 2; v.rough = 0.6; v.str = 0; v.ao = lerp(0.65, 1, sstep(0, 0.5, t)); paint(v, t, s); H.vert(q[0], q[1], q[2], n[0], n[1], n[2], oi, ow, v, (s + 1) / 2, t); } }
  for (let i = 0; i < seg; i++) { const a = base + i * 2; H.tri(a, a + 1, a + 2); H.tri(a + 1, a + 3, a + 2); }
}
