/** Football-specific body poses layered over the human kit clips through Human.poseHook. */
import { AL, AN, BD, FC, HD, HP, HR, LL, LN, LOOK, NP, PRO, SHR, SPN, face, headR, hips, neutral, setArm, setLeg, spine, swingArm, type Pose } from '../../kits/human/pose';
import { camHold } from '../../kits/human/clips';
export type { Pose }; export { NP };
export type PoseFn = (p: Pose, t: number) => void;
const L = 0, R = 1, sin = Math.sin;
const tA = new Float32Array(AN), tL = new Float32Array(LN);
/** left-right mirror of a finished pose (goalkeeper diving to his left) */
export function mirror(p: Pose) {
  p[HP] *= -1; p[HR + 1] *= -1; p[HR + 2] *= -1; p[SPN + 1] *= -1; p[SPN + 2] *= -1; p[HD + 1] *= -1; p[HD + 2] *= -1; p[BD] *= -1; p[BD + 4] *= -1; p[BD + 5] *= -1;
  let a = p[SHR]; p[SHR] = p[SHR + 1]; p[SHR + 1] = a; a = p[PRO]; p[PRO] = p[PRO + 1]; p[PRO + 1] = a;
  tA.set(p.subarray(AL, AL + AN)); p.copyWithin(AL, AL + AN, AL + AN * 2); p.set(tA, AL + AN); for (const s of [0, 1]) for (const i of [0, 3, 6, 9]) p[AL + s * AN + i] *= -1;
  tL.set(p.subarray(LL, LL + LN)); p.copyWithin(LL, LL + LN, LL + LN * 2); p.set(tL, LL + LN); for (const s of [0, 1]) for (const i of [0, 4, 5]) p[LL + s * LN + i] *= -1;
}
/** sliding on both knees, chest out, arms thrown wide */
export const kneeSlide: PoseFn = (p, t) => {
  neutral(p); const b = 0.03 * sin(t * 9), rise = Math.min(1, t / 0.9); hips(p, 0, -0.475, 0.06, -0.24 + 0.1 * rise); spine(p, -0.26 + b, 0.05 * sin(t * 3)); headR(p, -0.22 + 0.08 * sin(t * 4), 0.12 * sin(t * 2.3));
  setLeg(p, L, 0.17, 0.035, 0.44, { pitch: 1.5, toe: 0, yaw: 0.1 }); setLeg(p, R, 0.17, 0.035, 0.44, { pitch: 1.5, toe: 0, yaw: 0.1 });
  const up = 1.42 + 0.2 * rise; setArm(p, L, 0.60, up + b, -0.16, { f: [0.9, 0.35, -0.25], n: [0, 0.25, -1], pole: [0, -1, 0.3], curl: 0.12, spread: 0.9 }); setArm(p, R, 0.58, up + 0.06 - b, -0.18, { f: [0.8, 0.5, -0.25], n: [0, 0.25, -1], pole: [0, -1, 0.3], curl: 0.95 }); face(p, { jaw: 0.95, smile: 0.45, squint: 0.8, frown: 0.3 }); p[LOOK] = 0.35;
};
/** arms aeroplane-wide while running away after scoring; keeps the legs of the gait */
export const wheelAway: PoseFn = (p, t) => { const s = 0.12 * sin(t * 5); setArm(p, L, 0.62, 1.42 + s, -0.02, { f: [1, 0.1, 0], n: [0, -0.3, -1], pole: [0, -1, 0.4], curl: 0.15, spread: 0.8 }); setArm(p, R, 0.62, 1.42 - s, -0.02, { f: [1, 0.1, 0], n: [0, -0.3, -1], pole: [0, -1, 0.4], curl: 0.15, spread: 0.8 }); p[SPN + 2] += s * 0.6; face(p, { jaw: 0.85, smile: 0.7, squint: 0.6 }); };
/** keeper holding the ball against the chest */
export const holdBall: PoseFn = p => { for (const s of [L, R]) setArm(p, s, 0.10, 1.13, -0.30, { f: [-0.45, 0.25, -0.85], n: [-0.85, 0, 0.3], pole: [0.9, -0.7, 0.4], curl: 0.35, spread: 0.6 }); };
export const throwIn: PoseFn = (p, t) => { const a = Math.max(0, Math.min(1, t / 0.7)), k = a < 0.62 ? a / 0.62 : 1 - (a - 0.62) / 0.38 * 2.2; hips(p, 0, -0.04, 0, -0.18 * k); spine(p, -0.35 * k + 0.1); headR(p, 0.05); setLeg(p, L, 0.12, 0, -0.18); setLeg(p, R, 0.12, 0.02, 0.24, { pitch: 0.6, toe: -0.6 }); for (const s of [L, R]) setArm(p, s, 0.11, 1.83 - 0.08 * (1 - k), 0.20 * k - 0.22 * (1 - k), { f: [-0.1, 0.8, 0.5 * k - 0.5], n: [-1, 0, 0], pole: [0.7, 0.2, -0.8], curl: 0.3, spread: 0.6 }); face(p, { frown: 0.4, squint: 0.4 }); };
/** hands to the head: a chance has gone */
export const despair: PoseFn = (p, t) => { const b = 0.02 * sin(t * 2); hips(p, 0, -0.05, 0.02, 0.06); spine(p, 0.16 + b); headR(p, 0.12, 0.08 * sin(t * 0.9)); for (const s of [L, R]) setArm(p, s, 0.13, 1.76, 0.0, { f: [-0.75, 0.55, 0.2], n: [-0.6, -0.6, 0], pole: [1, 0.1, -0.35], curl: 0.3, spread: 0.4, head: 1 }); face(p, { frown: 0.9, brow: 0.6, jaw: 0.4, squint: 0.35 }); };
/** a scarf stretched overhead between both fists */
export const scarfUp: PoseFn = (p, t) => { const s = 0.05 * sin(t * 2.6); hips(p, s * 0.6, -0.01, 0); spine(p, -0.05, 0, s); headR(p, -0.12); for (const k of [L, R]) setArm(p, k, 0.40, 1.92, -0.10, { f: [-0.1, 1, 0], n: [0, 0, -1], pole: [1, -0.4, 0.1], curl: 1 }); face(p, { jaw: 0.35 + 0.35 * Math.max(0, sin(t * 5)), smile: 0.4 }); };
/** linesman's flag held straight up / down by the leg */
export const flagUp: PoseFn = p => { setArm(p, R, 0.2, 1.98, -0.05, { f: [0, 1, 0], n: [-1, 0, 0], pole: [1, -0.4, 0], curl: 1 }); };
/** half-turned shout with a hand cupped next to the mouth */
export const coachShout: PoseFn = (p, t) => { const j = Math.max(0, sin(t * 7)); spine(p, 0.16, 0.12); hips(p, 0, -0.03, 0, 0.05); headR(p, -0.05, -0.06); setArm(p, R, 0.12, 1.55, -0.18, { f: [-0.2, 0.8, -0.4], n: [-0.9, 0, 0.3], pole: [0.9, -0.8, 0], curl: 0.25, head: 1 }); swingArm(p, L, 0.75 + 0.15 * j, 0.35, 0.5, { curl: 0.1, spread: 0.8 }); face(p, { jaw: 0.45 + 0.5 * j, frown: 0.7, squint: 0.35 }); p[LOOK] = 0.7; };
/** a photographer working from the stool */
export const seatedShoot: PoseFn = p => { camHold(p, 1); p[HD] += 0.06; p[FC + 5] = 0.4; p[LOOK] = 0.4; };
