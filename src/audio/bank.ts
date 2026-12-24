/** Every sound in the game: how to render it, how loud it is and how it carries. Pure data + DSP (runs in the worker). */
import { type Buf, Rnd, buf, db, fade, filt, gain, loudness, peak, pink, smooth, white } from './dsp.ts';
import * as M from './mech.ts'; import * as V from './voice.ts'; import * as N from './nature.ts'; import * as T from './tunes.ts';

export interface Recipe {
  /** loop: stationary texture or tune, seamless. shot: event; when played with loop it repeats with random gaps and variants */ kind: 'loop' | 'shot';
  /** target level, K-weighted dB (loops: whole file; shots: loudest 400 ms, or 100 ms when `click`) at the reference distance */ db: number; click?: boolean;
  sr?: number; variants?: number; /** metres at which the sound has its nominal level */ ref?: number; /** beyond this it is not started */ far?: number; /** simultaneous voices */ cap?: number; /** seconds between repeats when looped */ gap?: [number, number]; /** loop played as a one-shot: seconds */ len?: number; /** reverb send multiplier */ wet?: number;
  /** tunes sharing a tag are never layered by the ambience */ tune?: string;
  make(r: Rnd, sr: number, v: number): Buf;
}
const R = 32000, LO = 24000;
export const BANK: Record<string, Recipe> = {
  // sports
  'crowd-roar': { kind: 'shot', db: -17, sr: R, variants: 2, ref: 35, cap: 3, gap: [9, 22], make: V.roar },
  'crowd-ooh': { kind: 'shot', db: -19, sr: R, variants: 2, ref: 35, cap: 3, gap: [8, 20], make: V.ooh },
  whistle: { kind: 'shot', db: -20, variants: 4, ref: 14, cap: 3, gap: [8, 25], wet: 1.3, make: N.whistle },
  'ball-kick': { kind: 'shot', db: -21, click: true, variants: 5, ref: 6, cap: 6, gap: [1.2, 3.5], make: M.ballKick },
  net: { kind: 'shot', db: -24, variants: 3, ref: 6, cap: 3, gap: [6, 14], make: M.net },
  clap: { kind: 'loop', db: -23, sr: R, ref: 10, len: 3.5, cap: 4, make: (r, sr) => M.applause(r, sr, 7, 34) },
  cheer: { kind: 'shot', db: -20, sr: R, variants: 3, ref: 12, cap: 4, gap: [6, 16], make: V.cheer },
  // street
  'car-pass': { kind: 'shot', db: -23, sr: R, variants: 4, ref: 6, cap: 4, gap: [2, 7], make: (r, sr, v) => N.carPass(r, sr, v % 2 ? 0.7 : 0.25) },
  'car-loop': { kind: 'loop', db: -26, sr: R, variants: 3, ref: 5, cap: 6, make: (r, sr) => { const o = N.carPass(r, sr, 0.45, 5); return blendEnds(o, sr); } },
  horn: { kind: 'shot', db: -21, sr: R, variants: 4, ref: 10, cap: 3, gap: [7, 26], wet: 1.4, make: N.carHorn },
  siren: { kind: 'loop', db: -22, sr: R, ref: 16, len: 8.4, cap: 2, wet: 1.4, make: N.siren },
  'bus-hiss': { kind: 'shot', db: -24, variants: 3, ref: 6, cap: 3, gap: [7, 18], make: N.busHiss },
  'bell-bike': { kind: 'shot', db: -25, variants: 3, ref: 5, cap: 3, gap: [6, 18], make: M.bikeBell },
  crossing: { kind: 'shot', db: -30, sr: R, ref: 6, cap: 2, gap: [7, 12], make: (r, sr) => N.crossing(sr, r) },
  train: { kind: 'shot', db: -21, sr: R, variants: 2, ref: 14, cap: 2, gap: [18, 45], make: N.train },
  skateboard: { kind: 'loop', db: -25, sr: R, ref: 5, len: 4, cap: 4, make: (r, sr) => M.skateboard(r, sr, 8, 1) },
  'guitar-busker': { kind: 'loop', db: -24, sr: R, ref: 5, len: 31, cap: 2, tune: 'guitar', make: T.busker },
  // cafe
  door: { kind: 'shot', db: -24, variants: 3, ref: 5, cap: 3, gap: [8, 25], make: M.door },
  espresso: { kind: 'shot', db: -25, sr: 44100, variants: 2, ref: 4, cap: 2, gap: [7, 22], make: N.espresso },
  steam: { kind: 'shot', db: -28, variants: 3, ref: 4, cap: 4, gap: [2, 9], make: (r, sr) => N.steam(r, sr, r.range(1.4, 2.6)) },
  vinyl: { kind: 'loop', db: -26, sr: R, ref: 4, len: 24, cap: 2, tune: 'lofi', make: T.lofi },
  'glass-clink': { kind: 'shot', db: -27, click: true, variants: 5, ref: 4, cap: 4, gap: [3, 11], make: M.clink },
  laugh: { kind: 'shot', db: -25, sr: R, variants: 6, ref: 5, cap: 4, gap: [6, 18], make: V.laugh },
  // food
  wok: { kind: 'loop', db: -25, sr: 44100, ref: 4, len: 6, cap: 3, make: (r, sr) => N.wok(r, sr, 11, 0.8) },
  sizzle: { kind: 'loop', db: -27, sr: 44100, ref: 4, len: 5, cap: 4, make: (r, sr) => N.sizzle(r, sr, 7, 0.8) },
  'knife-chop': { kind: 'loop', db: -25, sr: R, ref: 4, len: 4, cap: 3, make: (r, sr) => M.knife(r, sr, 9) },
  flute: { kind: 'loop', db: -28, sr: LO, ref: 6, len: 33, cap: 1, tune: 'flute', wet: 1.4, make: T.fluteTune },
  // reporter
  megaphone: { kind: 'loop', db: -21, sr: LO, ref: 9, len: 6, cap: 2, wet: 1.3, make: (r, sr) => V.megaphone(r, sr, 19) },
  'camera-clicks': { kind: 'loop', db: -26, sr: 44100, ref: 5, len: 3.5, cap: 3, make: (r, sr) => blendEnds(M.clicks(r, sr, 9, 0.6), sr) },
  helicopter: { kind: 'loop', db: -20, sr: LO, ref: 45, len: 10, cap: 2, wet: 0.6, make: N.helicopter },
  fire: { kind: 'loop', db: -24, sr: 44100, ref: 5, len: 6, cap: 4, make: (r, sr) => N.fire(r, sr, 9, 1) },
  'water-hose': { kind: 'loop', db: -24, sr: R, ref: 6, len: 5, cap: 3, make: (r, sr) => N.hose(r, sr, 6, 1) },
  protest: { kind: 'loop', db: -22, sr: LO, ref: 14, len: 9.6, cap: 2, tune: 'protest', make: V.protest },
  // wild
  'lion-roar': { kind: 'shot', db: -17, sr: R, variants: 2, ref: 16, cap: 2, gap: [20, 50], make: N.lionRoar },
  'elephant-trumpet': { kind: 'shot', db: -18, sr: R, variants: 3, ref: 16, cap: 3, gap: [14, 40], make: N.elephant },
  'zebra-bark': { kind: 'shot', db: -22, sr: R, variants: 3, ref: 10, cap: 3, gap: [10, 28], make: N.zebra },
  hooves: { kind: 'loop', db: -23, sr: R, variants: 2, ref: 8, len: 4, cap: 5, make: (r, sr) => M.hooves(r, sr, 9, 4) },
  wings: { kind: 'shot', db: -25, sr: R, variants: 4, ref: 5, cap: 4, gap: [6, 20], make: N.wings },
  'bird-song': { kind: 'shot', db: -27, sr: R, variants: 9, ref: 8, cap: 5, gap: [2.5, 9], make: (r, sr, v) => N.bird(v, r, sr) },
  'eagle-cry': { kind: 'shot', db: -23, sr: R, variants: 3, ref: 18, cap: 2, gap: [12, 35], wet: 1.5, make: N.eagle },
  splash: { kind: 'shot', db: -22, variants: 3, ref: 6, cap: 4, gap: [6, 18], make: N.splash },
  waterfall: { kind: 'loop', db: -21, sr: R, ref: 10, len: 6, cap: 3, wet: 0.5, make: (r, sr) => N.waterfall(r, sr, 8, 1.2) },
  stream: { kind: 'loop', db: -26, sr: R, ref: 5, len: 6, cap: 5, wet: 0.5, make: (r, sr) => N.stream(r, sr, 9, 1) },
  thunder: { kind: 'shot', db: -19, sr: LO, variants: 3, ref: 60, cap: 2, gap: [25, 60], make: N.thunder },
  // event
  band: { kind: 'loop', db: -21, sr: R, ref: 10, len: 34, cap: 1, tune: 'party', make: T.band },
  dj: { kind: 'loop', db: -20, sr: R, ref: 11, len: 31, cap: 1, tune: 'party', make: T.house },
  waltz: { kind: 'loop', db: -23, sr: R, ref: 8, len: 40, cap: 1, tune: 'party', make: T.strings },
  strings: { kind: 'loop', db: -23, sr: R, ref: 8, len: 40, cap: 1, tune: 'party', make: T.strings },
  speech: { kind: 'loop', db: -23, sr: LO, ref: 7, len: 6, cap: 2, make: (r, sr) => V.speech(r, sr, 21) },
  fireworks: { kind: 'shot', db: -17, sr: R, variants: 5, ref: 50, cap: 5, gap: [0.7, 3.2], make: N.fireworks },
  confetti: { kind: 'shot', db: -22, variants: 2, ref: 6, cap: 4, gap: [6, 14], make: M.confetti },
  // ambience beds (not positional)
  'bed:crowd': { kind: 'loop', db: -28, sr: LO, make: (r, sr) => V.crowdBed(r, sr, 15, 2, 0.6) },
  'bed:chant': { kind: 'loop', db: -28, sr: LO, make: V.terrace },
  'bed:wind': { kind: 'loop', db: -32, sr: LO, make: (r, sr) => N.wind(r, sr, 21, 3, 0.25) },
  'bed:leaves': { kind: 'loop', db: -32, sr: LO, make: (r, sr) => N.wind(r, sr, 19, 3, 1) },
  'bed:rain': { kind: 'loop', db: -31, sr: R, make: (r, sr) => N.rain(r, sr, 11, 1.5) },
  'bed:city': { kind: 'loop', db: -31, sr: LO, make: (r, sr) => N.city(r, sr, 23, 3, 0.7) },
  'bed:murmur': { kind: 'loop', db: -32, sr: LO, make: (r, sr) => V.murmur(r, sr, 17, 15) },
  'bed:market': { kind: 'loop', db: -31, sr: LO, make: (r, sr) => V.murmur(r, sr, 19, 24) },
  'bed:crickets': { kind: 'loop', db: -35, sr: R, make: (r, sr) => N.crickets(r, sr, 12, 9) },
  'bed:insects': { kind: 'loop', db: -37, sr: R, make: (r, sr) => { const a = N.crickets(r, sr, 10, 5, false), b = N.cicadas(r, sr, 10, 1); for (let i = 0; i < a.length; i++) a[i] = a[i] * 0.25 + b[i] * 0.8; return a; } },
  'bed:room': { kind: 'loop', db: -42, sr: LO, make: (r, sr) => { const n = 8 * sr, x = filt(filt(pink(n + sr, r), 'lp', 420, 0.6, sr), 'hp', 50, 0.7, sr), o = x.slice(0, n); for (let i = 0; i < sr; i++) { const u = (i / sr) * Math.PI * 0.5; o[i] = x[i] * Math.sin(u) + x[n + i] * Math.cos(u); } return o; } },
};
/** short fades so tunes and event reels loop without a step */
function blendEnds(o: Buf, sr: number): Buf { const xf = Math.round(0.6 * sr), n = o.length - xf, y = o.slice(0, n); for (let i = 0; i < xf; i++) { const u = (i / xf) * Math.PI * 0.5; y[i] = o[i] * Math.sin(u) + o[n + i] * Math.cos(u); } return y; }

const SHUTTER_DB: Record<M.ShutterKind, number> = { mirrorless: -21.5, dslr: -19, leaf: -30, 'film-slr': -18.5, phone: -25, instant: -20.5, rangefinder: -25.5, medium: -16.5 };
const STEP_DB: Record<M.Surface, number> = { asphalt: -33, grass: -35, wood: -31.5, gravel: -31, water: -30, snow: -32.5, sand: -36, tile: -32 };
const UI_DB: Record<M.UiId, number> = { dial: -30, raise: -34, lower: -34, focus: -34, click: -31, hover: -39, back: -32, success: -27, level: -24, error: -29 };
/** instrument samples for the live menu music */ export const EP_NOTES = [41, 45, 49, 53, 57, 61, 65, 69, 73, 77, 81, 85], BASS_NOTES = [28, 33, 38, 43, 48];
export const SHUTTER_VARIANTS = 6, STEP_VARIANTS = 7;

export interface Rendered { ch: Buf[]; sr: number; loop: boolean; /** shutters: [openEnd, closeEnd, lag, gap] */ cuts?: number[] }
/** gain to the target loudness, then round off peaks that would exceed full scale */
function level(x: Buf, sr: number, target: number, window: number): Buf { const g = db(target - loudness([x], sr, window)); gain(x, g); if (peak(x) > 0.72) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > 0.6) x[i] = Math.sign(x[i]) * (0.6 + 0.34 * Math.tanh((a - 0.6) / 0.34)); } return x; }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** key: '<id>#<variant>' with id from BANK, or 'shutter:<kind>', 'step:<surface>', 'ui:<id>', 'ep:<note>:<vel>', 'bass:<note>', 'brush', 'swirl', 'ride', 'ir:<stage>:<rate>' (a convolver needs the context's own rate) */
export function render(key: string): Rendered | null {
  const [id, vs] = key.split('#'), v = +(vs ?? 0), r = new Rnd(hash(id) ^ Math.imul(v + 1, 0x9e3779b1)), [p, a, b] = id.split(':'), H = 44100;
  if (p === 'shutter') { const s = M.shutter(a as M.ShutterKind, r, H); return { ch: [level(s.x, H, SHUTTER_DB[a as M.ShutterKind], 0.1)], sr: H, loop: false, cuts: [...s.cuts, s.lag, s.gap] }; }
  if (p === 'step') return { ch: [level(M.step(a as M.Surface, r, H), H, STEP_DB[a as M.Surface], 0.1)], sr: H, loop: false };
  if (p === 'ui') return { ch: [level(M.uiSound(a as M.UiId, r, H), H, UI_DB[a as M.UiId], 0.1)], sr: H, loop: false };
  if (p === 'ep') { const x = T.epiano(+a, +b, 4.2, r, R); return { ch: [level(x, R, -24, 0.4)], sr: R, loop: false }; }
  if (p === 'bass') return { ch: [level(T.upright(+a, 2, 0.75, r, R), R, -24, 0.4)], sr: R, loop: false };
  if (p === 'brush') return { ch: [level(T.brushTap(r, H), H, -26, 0.1)], sr: H, loop: false };
  if (p === 'ride') return { ch: [level(T.ride(r, H), H, -26, 0.4)], sr: H, loop: false };
  if (p === 'swirl') return { ch: [level(T.swirl(r, H, 72), H, -30, 0)], sr: H, loop: true };
  if (p === 'ir') { const sr = +b || H; return { ch: impulse(a, r, sr), sr, loop: false }; };
  const c = BANK[id]; if (!c) return null; const sr = c.sr ?? H; const x = c.make(r, sr, v); return { ch: [level(x, sr, c.db, c.kind === 'loop' ? 0 : c.click ? 0.1 : 0.4)], sr, loop: c.kind === 'loop' };
}

/** spaces: t60 low/high bands, early reflections (seconds, gain), density of the tail */
export const SPACES: Record<string, { t: [number, number]; pre: number; er: [number, number][]; wet: number; tail: number }> = {
  sports: { t: [2.6, 1.3], pre: 0.035, er: [[0.06, 0.5], [0.11, 0.42], [0.19, 0.4], [0.28, 0.3]], wet: 0.5, tail: 1 }, street: { t: [1.5, 0.75], pre: 0.012, er: [[0.021, 0.7], [0.037, 0.55], [0.062, 0.45], [0.118, 0.3], [0.17, 0.16]], wet: 0.42, tail: 0.8 },
  nature: { t: [1.3, 0.6], pre: 0.03, er: [[0.045, 0.25], [0.083, 0.22], [0.14, 0.2], [0.23, 0.14]], wet: 0.24, tail: 0.6 }, hipster: { t: [0.5, 0.36], pre: 0.003, er: [[0.007, 0.8], [0.011, 0.7], [0.017, 0.6], [0.024, 0.45], [0.033, 0.3]], wet: 0.4, tail: 1 },
  wildlife: { t: [0.9, 0.35], pre: 0.05, er: [[0.16, 0.12], [0.31, 0.08]], wet: 0.12, tail: 0.4 }, reporter: { t: [1.9, 0.85], pre: 0.02, er: [[0.034, 0.55], [0.071, 0.5], [0.13, 0.4], [0.22, 0.28]], wet: 0.42, tail: 0.8 },
  food: { t: [0.8, 0.45], pre: 0.006, er: [[0.011, 0.8], [0.019, 0.6], [0.031, 0.5], [0.052, 0.3]], wet: 0.36, tail: 0.9 }, event: { t: [1.2, 0.6], pre: 0.018, er: [[0.028, 0.4], [0.061, 0.32], [0.1, 0.22]], wet: 0.3, tail: 0.7 },
  studio: { t: [1.9, 1.1], pre: 0.018, er: [[0.013, 0.5], [0.022, 0.42], [0.035, 0.34]], wet: 0.4, tail: 1 },
};
function impulse(space: string, r: Rnd, sr: number): Buf[] {
  const s = SPACES[space] ?? SPACES.street, T = s.t[0] * 0.95 + s.pre; return [0, 1].map(() => {
    const n = Math.round(T * sr), lo = filt(white(n, r), 'lp', 1400, 0.6, sr), hi = filt(filt(white(n, r), 'hp', 1400, 0.6, sr), 'lp', 9000, 0.6, sr), o = buf(sr, T); const kl = -6.9 / s.t[0], kh = -6.9 / s.t[1]; for (let i = 0; i < n; i++) { const t = i / sr - s.pre; if (t < 0) continue; const on = 0.25 + 0.75 * smooth(0, 0.045, t); o[i] = (lo[i] * 1.4 * Math.exp(kl * t) + hi[i] * 0.75 * Math.exp(kh * t)) * s.tail * on; }
    let e = 0; for (let i = 0; i < o.length; i++) e += o[i] * o[i]; const g = 0.75 / Math.sqrt(e); for (let i = 0; i < o.length; i++) o[i] *= g; for (const [t, a] of s.er) { const k = Math.round(t * r.jit(0.09) * sr), sgn = r.chance(0.5) ? 1 : -1; for (let j = 0; j < 24; j++) o[k + j] += a * sgn * Math.exp(-j / 5) * (r.next() * 0.6 + 0.4) * 0.5; } filt(o, 'hp', 120, 0.7, sr); return fade(o, 0, 0.1, sr);
  });
}
