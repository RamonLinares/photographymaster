/** Pose channels (plain floats so everything cross-fades) and the solver that turns them into bone matrices with IK. */
import * as THREE from 'three';
import { ARM_D, ARM_E, ANKLE, arm, CHEST, CLAV, EYEL, EYER, fin, FINGERS, FORE, FORE2, HAIR, HAND, handScale, HEAD, HIPS, L_FORE, L_SHIN, L_THIGH, L_UP, leg, NB, NECK, SP1, SP2, THUMB, UP, UP2, type Rig } from './rig';
import { clamp, lerp, ss, type V3 } from './math';
// ---- channel layout
export const HP = 0, HR = 3, SPN = 6, HD = 9, SHR = 12, PRO = 14, AL = 16, AN = 19, LL = AL + AN * 2, LN = 7, BD = LL + LN * 2, FC = BD + 6, LOOK = FC + 6, EY = LOOK + 1, /** how much each hand (left, right) follows the object it holds */ HOLD = EY + 2, NP = HOLD + 2;
/** finger angles: index to little finger x [sideways, knuckle, middle joint, last joint], then the thumb [across the palm, out, turn, hinge, last hinge] */
const weight = (h: Hold, ch: number) => typeof h.w === 'function' ? h.w() : h.w ?? ch;
export const FA = 21; const fa = new Float32Array(FA);
export const handBasis = (s: number): { d: THREE.Vector3; e: THREE.Vector3 } => sideC[s];
/** a grip: finger angles, and for objects fixed to the head also the arm (wrist, fingers, palm in authored head space). `w` overrides the pose channel HOLD */
export interface Hold { a: Float32Array; w?: number | (() => number); arm?: { p: THREE.Vector3; f: THREE.Vector3; n: THREE.Vector3; /** in the space of the root, for things that do not follow the body */ root?: boolean } | null }
// arm: 0-2 wrist, 3-5 fingers dir, 6-8 palm normal, 9-11 elbow pole, 12 auto wrist, 13 curl, 14 thumb, 15 spread, 16 head space, 17 root space, 18 index straightness
export type Pose = Float32Array;
/** convenience author: x of side-specific things is OUTWARD positive for both sides */
export interface ArmSpec { f?: V3; n?: V3; pole?: V3; curl?: number; thumb?: number; spread?: number; head?: number; root?: number; auto?: number; idx?: number }
export const L = 0, R = 1;
export function setArm(p: Pose, side: number, x: number, y: number, z: number, o: ArmSpec = {}) { const b = AL + side * AN, m = side ? 1 : -1; p[b] = x * m; p[b + 1] = y; p[b + 2] = z; if (o.f) { p[b + 3] = o.f[0] * m; p[b + 4] = o.f[1]; p[b + 5] = o.f[2]; p[b + 12] = 0; } if (o.n) { p[b + 6] = o.n[0] * m; p[b + 7] = o.n[1]; p[b + 8] = o.n[2]; } if (o.pole) { p[b + 9] = o.pole[0] * m; p[b + 10] = o.pole[1]; p[b + 11] = o.pole[2]; } if (o.auto !== undefined) p[b + 12] = o.auto; if (o.curl !== undefined) p[b + 13] = o.curl; if (o.thumb !== undefined) p[b + 14] = o.thumb; else if (o.curl !== undefined) p[b + 14] = o.curl * 0.8; if (o.spread !== undefined) p[b + 15] = o.spread; p[b + 16] = o.head ?? 0; p[b + 17] = o.root ?? 0; p[b + 18] = o.idx ?? 0; }
export function setLeg(p: Pose, side: number, x: number, y: number, z: number, o: { pitch?: number; yaw?: number; knee?: number; toe?: number } = {}) { const b = LL + side * LN, m = side ? 1 : -1; p[b] = x * m; p[b + 1] = y + ANKLE; p[b + 2] = z + 0.016; p[b + 3] = o.pitch ?? 0; p[b + 4] = (o.yaw ?? 0.12) * -m; p[b + 5] = (o.knee ?? 0) * -m; p[b + 6] = o.toe ?? 0; }
/** place an arm by joint angles: swing (+forward), abduction (+out), elbow flex, all radians */
export function swingArm(p: Pose, side: number, swing: number, abd: number, flex: number, o: ArmSpec & { inn?: number } = {}) { const S = 0.186, ca = Math.cos(abd), sa = Math.sin(abd); const u: V3 = [sa, -ca * Math.cos(swing), -ca * Math.sin(swing)]; const fw: V3 = [-(o.inn ?? 0.12) * Math.sin(flex), 0, 0]; const a2 = swing + flex; const d: V3 = [sa * 0.8 + fw[0], -Math.cos(a2) * ca, -Math.sin(a2) * ca]; const l = Math.hypot(...d); setArm(p, side, S + u[0] * L_UP + d[0] / l * L_FORE, 1.392 + u[1] * L_UP + d[1] / l * L_FORE, 0.012 + u[2] * L_UP + d[2] / l * L_FORE, { auto: 1, pole: [0.25 + abd * 0.6, 0.1 - Math.sin(swing) * 0.6, 1], curl: 0.38, ...o }); }
export function neutral(p: Pose = new Float32Array(NP)): Pose { p.fill(0); for (const s of [0, 1]) { swingArm(p, s, 0.02, 0.14, 0.2); setLeg(p, s, 0.105, 0, 0, { yaw: 0.13 }); } p[LOOK] = 1; return p; }
export const face = (p: Pose, o: { smile?: number; jaw?: number; pucker?: number; brow?: number; frown?: number; squint?: number }) => { p[FC] = o.smile ?? 0; p[FC + 1] = o.jaw ?? 0; p[FC + 2] = o.pucker ?? 0; p[FC + 3] = o.brow ?? 0; p[FC + 4] = o.frown ?? 0; p[FC + 5] = o.squint ?? 0; };
export const hips = (p: Pose, x: number, y: number, z: number, pitch = 0, yaw = 0, roll = 0) => { p[HP] = x; p[HP + 1] = y; p[HP + 2] = z; p[HR] = pitch; p[HR + 1] = yaw; p[HR + 2] = roll; };
export const spine = (p: Pose, pitch: number, yaw = 0, roll = 0) => { p[SPN] = pitch; p[SPN + 1] = yaw; p[SPN + 2] = roll; };
export const headR = (p: Pose, pitch: number, yaw = 0, roll = 0) => { p[HD] = pitch; p[HD + 1] = yaw; p[HD + 2] = roll; };
export const shrug = (p: Pose, l: number, r: number, pl = 0, pr = 0) => { p[SHR] = l; p[SHR + 1] = r; p[PRO] = pl; p[PRO + 1] = pr; };
export const bodyT = (p: Pose, x: number, y: number, z: number, pitch = 0, yaw = 0, roll = 0) => { p[BD] = x; p[BD + 1] = y; p[BD + 2] = z; p[BD + 3] = pitch; p[BD + 4] = yaw; p[BD + 5] = roll; };
// ---- solver
type Q = THREE.Quaternion; type V = THREE.Vector3; const Vn = (a: V3) => new THREE.Vector3(...a);
const e0 = new THREE.Euler(0, 0, 0, 'YXZ'); const eul = (q: Q, pitch: number, yaw: number, roll: number) => q.setFromEuler(e0.set(-pitch, yaw, -roll, 'YXZ'));
const mB = new THREE.Matrix4(), cX = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), t3 = new THREE.Vector3(), t4 = new THREE.Vector3(), t5 = new THREE.Vector3(), t6 = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), qB = new THREE.Quaternion(), qI = new THREE.Quaternion();
const basisQ = (q: Q, a: V, b: V) => { cX.crossVectors(a, b); return q.setFromRotationMatrix(mB.makeBasis(a, b, cX)); };
const orth = (b: V, a: V, fx = 0, fy = 0, fz = 1) => { b.addScaledVector(a, -b.dot(a)); if (b.lengthSq() < 1e-7) { b.set(fx, fy, fz).addScaledVector(a, -(fx * a.x + fy * a.y + fz * a.z)); } return b.normalize(); };
interface SideC { d: V; back: V; palm: V; iArm: Q; iHand: Q; ax: V; e: V; grip: Q; gripP: V; thAx: V; hand: { /** joint offsets from the parent joint, thumb first, three each */ off: V[]; /** hinge axes of the outer joints: thumb, then the fingers */ ax: V[]; /** direction of the thumb's metacarpal */ meta: V } }
/** how much more (+) or less (-) each finger closes in a loose hand */
const CASC = [-0.2, 0, 0.13, 0.2];
const handJoints = (m: number, d: V, e: V) => { const at = (p: readonly number[]) => d.clone().multiplyScalar(p[0]).addScaledVector(e, p[1]).add(new THREE.Vector3(0, 0, p[2])), J = [THUMB.p.slice(0, 3).map(at), ...FINGERS.map(f => [0, f.l[0], f.l[0] + f.l[1]].map(x => at([f.j[0] + x, f.j[1], f.j[2] + f.s * x])))]; const off = J.flatMap(c => c.map((p, i) => i ? p.clone().sub(c[i - 1]) : p.clone()));
  // a hinge is square to its finger; the thumb's is rolled with its nail
  const ax = J.map((c, i) => { const T = c[2].clone().sub(c[1]).normalize(), up = e.clone().addScaledVector(T, -e.dot(T)).normalize(), S = new THREE.Vector3(0, 0, 1).addScaledVector(T, -T.z).addScaledVector(up, -up.z).normalize(); if (i === 0) { const r = THUMB.roll; S.multiplyScalar(Math.cos(r)).addScaledVector(up, Math.sin(r)); } return S.multiplyScalar(-m); }); return { off, ax, meta: off[1].clone().normalize() }; };
const sideC = [0, 1].map(s => { const m = s ? 1 : -1; const d = new THREE.Vector3(ARM_D[0] * m, ARM_D[1], 0), e = new THREE.Vector3(ARM_E[0] * m, ARM_E[1], 0), palm = e.clone().negate(), back = new THREE.Vector3(0, 0, 1); const g = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, -1), d.clone().negate()), new THREE.Vector3(0, 0, -1), d.clone().negate())); return { d, back, palm, iArm: basisQ(new THREE.Quaternion(), d, back).invert(), iHand: basisQ(new THREE.Quaternion(), d, palm).invert(), ax: new THREE.Vector3().crossVectors(d, palm), e, grip: g, gripP: new THREE.Vector3(0, 0, 0), thAx: d.clone(), hand: handJoints(m, d, e) } as SideC; });
const iLeg = basisQ(new THREE.Quaternion(), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1)).invert();
export interface SolveExtra { breath: number; lookYaw: number; lookPitch: number; eyeYaw: number; eyePitch: number; hairP: number; hairR: number; headScale: number }
export const HEAD_REF = new THREE.Vector3(0, 1.57, 0.014); // authored head-space hand targets use this origin
export class Solver { /** how far the hips are lowered so that the legs reach, and the share of it kept from frame to frame */ drop = 0; relax = 0;
  q: Q[] = []; p: V[] = []; m = new Float32Array(NB * 16); hs = 1; /** size of the hand joints, and small per-person differences between the fingers (left 4, right 4) */ hand = 1; uneven = new Float32Array(8); hold: [Hold | null, Hold | null] = [null, null]; private bind: V[]; private off: V[] = []; chestS = new THREE.Vector3(1, 1, 1); wristErr = 0;
  constructor(public rig: Rig) { this.hand = handScale(rig.sex, rig.child); this.bind = rig.bind.map(Vn); for (let i = 0; i < NB; i++) { this.q.push(new THREE.Quaternion()); this.p.push(new THREE.Vector3()); } }
  private child(b: number, par: number, scale = 1) { this.p[b].copy(this.bind[b]).sub(this.bind[par]).multiplyScalar(scale).applyQuaternion(this.q[par]).add(this.p[par]); }
  solve(P: Pose, x: SolveExtra) {
    const { q, p, bind } = this; this.hs = x.headScale;
    for (const s of [0, 1]) { const h = this.hold[s], w = h ? weight(h, P[HOLD + s]) : 0, A = h?.arm, b = AL + s * AN; if (!A || w <= 0) continue; const v = [A.p.x, A.p.y, A.p.z, A.f.x, A.f.y, A.f.z, A.n.x, A.n.y, A.n.z]; for (let i = 0; i < 9; i++) P[b + i] = lerp(P[b + i], v[i], w); P[b + 12] *= 1 - w; if (A.root) { P[b + 16] *= 1 - w; P[b + 17] = lerp(P[b + 17], 1, w); } }
    eul(qB, P[BD + 3], P[BD + 4], P[BD + 5]); const pv = t6.set(0, 0.95, 0); const toBody = (v: V) => v.sub(pv).applyQuaternion(qB).add(pv).add(t5.set(P[BD], P[BD + 1], P[BD + 2]));
    // feet first: lower the hips until both legs can reach
    let hy = P[HP + 1]; eul(q[HIPS], P[HR], P[HR + 1], P[HR + 2]); for (let it = 0; it < 2; it++) for (const s of [0, 1]) { const b = LL + s * LN; t1.copy(bind[leg(s, 0)]).sub(bind[HIPS]).applyQuaternion(q[HIPS]); const jx = bind[HIPS].x + P[HP] + t1.x - P[b], jy = bind[HIPS].y + hy + t1.y - P[b + 1], jz = bind[HIPS].z + P[HP + 2] + t1.z - P[b + 2]; const mx = (L_THIGH + L_SHIN) * 0.9985, h2 = jx * jx + jz * jz; if (h2 < mx * mx) { const mxY = Math.sqrt(mx * mx - h2); if (jy > mxY) hy -= Math.min(jy - mxY, 0.2); } } this.drop = Math.max(P[HP + 1] - hy, this.drop * this.relax); hy = P[HP + 1] - this.drop; // comes back up gently
    p[HIPS].copy(bind[HIPS]); p[HIPS].x += P[HP]; p[HIPS].y += hy; p[HIPS].z += P[HP + 2]; toBody(p[HIPS]); q[HIPS].premultiply(qB);
    const sp = P[SPN] - x.breath * 0.012, sy = P[SPN + 1] + x.lookYaw * 0.16, sr = P[SPN + 2]; let par = HIPS; for (const [b, k] of [[SP1, 0.3], [SP2, 0.36], [CHEST, 0.34]] as const) { eul(qa, sp * k, sy * k, sr * k); q[b].copy(q[par]).multiply(qa); this.child(b, par); par = b; }
    eul(qa, P[HD] * 0.4 + x.lookPitch * 0.35 + x.breath * 0.006, P[HD + 1] * 0.42 + x.lookYaw * 0.36, P[HD + 2] * 0.45); q[NECK].copy(q[CHEST]).multiply(qa); this.child(NECK, CHEST); eul(qa, P[HD] * 0.6 + x.lookPitch * 0.65, P[HD + 1] * 0.58 + x.lookYaw * 0.48, P[HD + 2] * 0.55); q[HEAD].copy(q[NECK]).multiply(qa); this.child(HEAD, NECK);
    for (const b of [EYEL, EYER]) { eul(qa, x.eyePitch + P[EY], x.eyeYaw + P[EY + 1], 0); q[b].copy(q[HEAD]).multiply(qa); this.child(b, HEAD, x.headScale); } eul(qa, x.hairP, 0, x.hairR); q[HAIR].copy(q[HEAD]).multiply(qa); this.child(HAIR, HEAD, x.headScale);
    for (const s of [0, 1]) this.arm(P, s, x, toBody); for (const s of [0, 1]) this.leg(P, s, toBody);
    this.chestS.set(1 + x.breath * 0.006, 1, 1 + x.breath * 0.014); this.write();
  }
  private arm(P: Pose, s: number, x: SolveExtra, toBody: (v: V) => V) {
    const { q, p, bind } = this, C = sideC[s], b = AL + s * AN, m = s ? 1 : -1; const cl = arm(s, CLAV), up = arm(s, UP), up2 = arm(s, UP2), fo = arm(s, FORE), fo2 = arm(s, FORE2), ha = arm(s, HAND); const wH = P[b + 16], wR = P[b + 17], wC = Math.max(0, 1 - wH - wR);
    const dir = (o: V, i: number) => { t1.set(P[b + i], P[b + i + 1], P[b + i + 2]); o.set(0, 0, 0); if (wC > 0) o.addScaledVector(t2.copy(t1).applyQuaternion(q[CHEST]), wC); if (wH > 0) o.addScaledVector(t2.copy(t1).applyQuaternion(q[HEAD]), wH); if (wR > 0) o.addScaledVector(t2.copy(t1).applyQuaternion(qB), wR); return o; };
    // wrist target
    const sx = (this.rig.shX - 0.186) * m; const T = new THREE.Vector3(); t1.set(P[b] + sx * wC, P[b + 1], P[b + 2]); if (wC > 0) T.addScaledVector(t2.copy(t1).sub(bind[CHEST]).applyQuaternion(q[CHEST]).add(p[CHEST]), wC); if (wH > 0) T.addScaledVector(t2.copy(t1).sub(HEAD_REF).multiplyScalar(1).applyQuaternion(q[HEAD]).add(p[HEAD]), wH); if (wR > 0) T.addScaledVector(toBody(t2.copy(t1)), wR);
    // clavicle: authored + automatic share of the elevation
    this.child(cl, CHEST); t1.copy(bind[up]).sub(bind[CHEST]).applyQuaternion(q[CHEST]).add(p[CHEST]); t2.copy(T).sub(t1); const reach = t2.length(); t2.applyQuaternion(qI.copy(q[CHEST]).invert()); const el = Math.asin(clamp(t2.y / (reach + 1e-5), -1, 1)); const auto = clamp((el + 0.35) * 0.30, 0, 0.5) * clamp(reach / 0.4), pro = clamp(-t2.z / 0.55, -0.35, 1) * 0.22 * clamp(reach / 0.5); qa.setFromEuler(e0.set(0, m * (P[PRO + s] + pro), m * (P[SHR + s] + auto + x.breath * 0.012), 'YXZ')); q[cl].copy(q[CHEST]).multiply(qa); this.child(up, cl);
    // two-bone IK
    const S = p[up]; const A = t3.copy(T).sub(S); let d = A.length(); const mx = (L_UP + L_FORE) * 0.9985; this.wristErr = Math.max(0, d - mx); d = clamp(d, 0.09, mx); A.normalize(); const pole = dir(new THREE.Vector3(), 9); orth(pole, A, 0, -1, 0.3); const ca = clamp((L_UP * L_UP + d * d - L_FORE * L_FORE) / (2 * L_UP * d), -1, 1), a1 = Math.acos(ca); const U = new THREE.Vector3().copy(A).multiplyScalar(ca).addScaledVector(pole, Math.sin(a1)); p[fo].copy(S).addScaledVector(U, L_UP); p[ha].copy(S).addScaledVector(A, d); const F = new THREE.Vector3().copy(p[ha]).sub(p[fo]).normalize();
    const uo = orth(t1.copy(pole), U, 0, 0, 1); basisQ(q[up2], U, uo).multiply(C.iArm); qa.setFromUnitVectors(C.d, t2.copy(U).applyQuaternion(qI.copy(q[cl]).invert())); q[up].copy(q[cl]).multiply(qa).slerp(q[up2], 0.35); p[up2].copy(S).addScaledVector(U, L_UP * 0.5);
    const fout = orth(t1.copy(pole), F, 0, 0, 1); basisQ(q[fo], F, fout).multiply(C.iArm); p[fo2].copy(p[fo]).addScaledVector(F, L_FORE * 0.5);
    // hand
    const au = P[b + 12]; const f = dir(new THREE.Vector3(), 3), n = dir(new THREE.Vector3(), 6); if (au > 0) { t4.copy(C.palm).applyQuaternion(qa.copy(q[CHEST])); t2.set(-m * 0.85, 0, 0.45).applyQuaternion(q[CHEST]).addScaledVector(t4, 0.2); t2.lerp(n.lengthSq() > 0.01 ? n : t2, 1 - au); f.lerp(t4.copy(F).addScaledVector(t2, 0.10).normalize(), au); n.lerp(t2, au); }
    if (f.lengthSq() < 1e-6) f.copy(F); f.normalize(); const lim = f.dot(F); const least = this.hold[s]?.arm ? 0.05 - 0.25 * P[HOLD + s] : 0.05; if (lim < least) f.addScaledVector(F, least - lim + 0.1).normalize(); orth(n, f, -m, 0, 0); basisQ(q[ha], f, n).multiply(C.iHand);
    // forearm twist
    qb.copy(q[fo]).invert().multiply(q[ha]); const tw = qb.x * C.d.x + qb.y * C.d.y + qb.z * C.d.z; qc.set(C.d.x * tw, C.d.y * tw, C.d.z * tw, qb.w); if (qc.lengthSq() < 1e-6) qc.identity(); qc.normalize(); qa.identity().slerp(qc, 0.6); q[fo2].copy(q[fo]).multiply(qa); qa.identity().slerp(qc, 0.12); q[fo].multiply(qa);
    // fingers: a loose hand closes little by little from the index to the little finger, a fist closes them all; the last joint follows the middle one
    const cu = P[b + 13], th = P[b + 14], spr = P[b + 15], ix = P[b + 18], A21 = fa;
    for (let k = 0; k < 4; k++) { const loose = 4 * clamp(cu) * (1 - clamp(cu)), un = this.uneven[s * 4 + k]; const c = clamp(cu * (1 + loose * (CASC[k] + un)) * (k === 0 ? 1 - ix : 1), -0.12, 1.08); const sq = c * c, full = ss(0.88, 1, c), o = k * 4;
      A21[o] = (k - 1.4) * 0.13 * spr * (1 - c * 0.7) - (k - 1.2) * 0.075 * clamp(c * 1.6); A21[o + 1] = c * 1.42 + (k === 0 ? -0.05 * ix : 0); A21[o + 2] = c * 1.52 + 0.2 * sq + 0.06 * full; A21[o + 3] = c * 0.72 + 0.3 * sq + 0.05 * full; }
    // thumb: the saddle joint swings it in front of the palm and turns the pulp towards the fingers, then the two hinges close
    A21[16] = -th * (1.05 - 0.2 * ss(0.88, 1, cu)); A21[17] = 0.05 + th * th * 0.3; A21[18] = th * 0.55; A21[19] = 0.06 + th * 0.35 + th * th * 0.55; A21[20] = 0.05 + th * 0.45 + th * th * 0.55;
    const h = this.hold[s]; if (h) { const w = weight(h, P[HOLD + s]); if (w > 0) for (let i = 0; i < FA; i++) A21[i] = lerp(A21[i], h.a[i], w); }
    this.fingers(s, A21);
  }
  /** finger bones from joint angles (see FA), relative to the hand bone */
  fingers(s: number, A: Float32Array) {
    const { q, p } = this, C = sideC[s], H = C.hand, m = s ? 1 : -1, ha = arm(s, HAND), sc = this.hand; const chain = (b0: number, pr: number, k: number) => { t1.copy(H.off[k]).multiplyScalar(sc).applyQuaternion(q[pr]); p[b0].copy(p[pr]).add(t1); };
    for (let k = 0; k < 4; k++) { const a = fin(s, k + 1, 0), z = fin(s, k + 1, 1), y = fin(s, k + 1, 2), o = k * 4; qa.setFromAxisAngle(C.ax, A[o + 1]); qb.setFromAxisAngle(C.e, m * A[o]); q[a].copy(q[ha]).multiply(qb).multiply(qa); chain(a, ha, k * 3 + 3); qa.setFromAxisAngle(H.ax[k + 1], A[o + 2]); q[z].copy(q[a]).multiply(qa); chain(z, a, k * 3 + 4); qa.setFromAxisAngle(H.ax[k + 1], A[o + 3]); q[y].copy(q[z]).multiply(qa); chain(y, z, k * 3 + 5); }
    const h1 = fin(s, 0, 0), h2 = fin(s, 0, 1), h3 = fin(s, 0, 2); qa.setFromAxisAngle(C.d, m * A[16]); qb.setFromAxisAngle(C.e, m * A[17]); q[h1].copy(q[ha]).multiply(qa).multiply(qb).multiply(qa.setFromAxisAngle(H.meta, m * A[18])); chain(h1, ha, 0); qa.setFromAxisAngle(H.ax[0], A[19]); q[h2].copy(q[h1]).multiply(qa); chain(h2, h1, 1); qa.setFromAxisAngle(H.ax[0], A[20]); q[h3].copy(q[h2]).multiply(qa); chain(h3, h2, 2);
  }
  /** hand bone placed so that its grip frame is the origin */
  setGrip(s: number) { const C = sideC[s], h = arm(s, HAND); this.q[h].copy(C.grip).invert(); this.p[h].copy(C.d).multiplyScalar(-0.072).addScaledVector(C.palm, -0.026).applyQuaternion(this.q[h]); }
  /** poses only the hand bone (used to work out grips) */
  setHand(s: number, p: V, f: V, n: V) { const ha = arm(s, HAND); this.p[ha].copy(p); basisQ(this.q[ha], f, n).multiply(sideC[s].iHand); }
  private leg(P: Pose, s: number, toBody: (v: V) => V) {
    const { q, p, bind } = this, b = LL + s * LN; const th = leg(s, 0), sh = leg(s, 1), ft = leg(s, 2), to = leg(s, 3); this.child(th, HIPS); const hx = (this.rig.hipX - 0.09) * (s ? 1 : -1); const T = toBody(new THREE.Vector3(P[b] + hx * 0.5, P[b + 1], P[b + 2])); const H = p[th]; const A = t3.copy(T).sub(H); let d = clamp(A.length(), 0.18, (L_THIGH + L_SHIN) * 0.9992); A.normalize();
    // knee direction: between the pelvis heading and the foot heading
    const ky = P[HR + 1] * 0.45 + P[b + 4] * 0.55 + P[b + 5]; const pole = new THREE.Vector3(-Math.sin(ky), 0.12, -Math.cos(ky)).applyQuaternion(qB); orth(pole, A, 0, 0, -1); const ca = clamp((L_THIGH * L_THIGH + d * d - L_SHIN * L_SHIN) / (2 * L_THIGH * d), -1, 1); const U = new THREE.Vector3().copy(A).multiplyScalar(ca).addScaledVector(pole, Math.sqrt(1 - ca * ca)); p[sh].copy(H).addScaledVector(U, L_THIGH); p[ft].copy(H).addScaledVector(A, d); const F = new THREE.Vector3().copy(p[ft]).sub(p[sh]).normalize();
    basisQ(q[th], U, orth(t1.copy(pole), U, 0, 0, -1)).multiply(iLeg); basisQ(q[sh], F, orth(t1.copy(pole), F, 0, 0, -1)).multiply(iLeg); eul(qa, P[b + 3], P[b + 4], 0); q[ft].copy(qB).multiply(qa); eul(qa, P[b + 6], 0, 0); q[to].copy(q[ft]).multiply(qa); this.child(to, ft);
  }
  private write() { const { q, p, bind, m } = this; for (let i = 0; i < NB; i++) { const Q = q[i], b = bind[i], o = i * 16; const x = Q.x, y = Q.y, z = Q.z, w = Q.w, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2; let sx = 1, sy = 1, sz = 1; if (i === HEAD || i === HAIR || i === EYEL || i === EYER) sx = sy = sz = this.hs; else if (i === CHEST) { sx = this.chestS.x; sz = this.chestS.z; }
    m[o] = (1 - yy - zz) * sx; m[o + 1] = (xy + wz) * sx; m[o + 2] = (xz - wy) * sx; m[o + 3] = 0; m[o + 4] = (xy - wz) * sy; m[o + 5] = (1 - xx - zz) * sy; m[o + 6] = (yz + wx) * sy; m[o + 7] = 0; m[o + 8] = (xz + wy) * sz; m[o + 9] = (yz - wx) * sz; m[o + 10] = (1 - xx - yy) * sz; m[o + 11] = 0; for (let k = 0; k < 3; k++) m[o + 12 + k] = (k === 0 ? p[i].x : k === 1 ? p[i].y : p[i].z) - (m[o + k] * b.x + m[o + 4 + k] * b.y + m[o + 8 + k] * b.z); m[o + 15] = 1; } }
  /** grip frame: +Y towards the thumb side, -Z along the fingers, origin inside a closed fist */
  grip(side: number, pos: V, quat: Q) { const C = sideC[side], h = arm(side, HAND); pos.copy(C.d).multiplyScalar(0.072).addScaledVector(C.palm, 0.026).applyQuaternion(this.q[h]).add(this.p[h]); quat.copy(this.q[h]).multiply(C.grip); }
}
export { lerp, ss };
