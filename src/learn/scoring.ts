/** Photo critique. Pure and deterministic: the same PhotoMeta always gives the same score and words. All part scores are 0..100. */
import type { PhotoMeta, PhotoScore, ScorePart, StageId, SubjectHit } from '../core/types';
import { noiseAmount } from '../core/exposure';
import { cameraById } from '../data/cameras';
import { fmtShutter, FAST, anchor, backgroundBlurPx, depthOfField, isFlowing, isSilhouette, panSweep, thirdsDistance, type HitX, type MetaX } from './checks';

type Key = ScorePart['key'];
interface Genre { w: Record<Key, number>; /** ideal coverage of the main subject */ cov: [number, number]; /** how bad outside it is, 0..1 */ strict: number; /** moment score when nothing happens */ still: number; /** Dutch tilt accepted */ dutch: boolean; small: boolean; tip: string }
const W = (subject: number, focus: number, exposure: number, composition: number, moment: number, light: number, technique: number): Genre['w'] => ({ subject, focus, exposure, composition, moment, light, technique });
const G: Record<StageId, Genre> = {
  sports: { w: W(.19, .22, .11, .14, .22, .04, .08), cov: [.08, .5], strict: 1, still: 28, dutch: false, small: false, tip: 'Watch the hips and the ball, and press just before the peak.' },
  street: { w: W(.18, .15, .11, .22, .18, .11, .05), cov: [.03, .4], strict: .6, still: 48, dutch: true, small: true, tip: 'Find a stage with good light first, then wait for someone to walk into it.' },
  nature: { w: W(.16, .18, .15, .22, .03, .18, .08), cov: [.03, .85], strict: .4, still: 72, dutch: false, small: true, tip: 'Put something in the foreground to give the eye a way in.' },
  hipster: { w: W(.18, .18, .13, .19, .12, .13, .07), cov: [.07, .55], strict: .7, still: 58, dutch: true, small: true, tip: 'Look for window light and give the person something to do with their hands.' },
  wildlife: { w: W(.19, .23, .11, .16, .17, .07, .07), cov: [.05, .5], strict: .9, still: 46, dutch: false, small: true, tip: 'Get down to eye level and wait for the head to come up.' },
  reporter: { w: W(.21, .18, .11, .17, .2, .06, .07), cov: [.05, .45], strict: .7, still: 42, dutch: true, small: false, tip: 'Show who, where and what in one frame.' },
  food: { w: W(.18, .2, .14, .2, .05, .16, .07), cov: [.18, .85], strict: .8, still: 70, dutch: false, small: false, tip: 'Side light and one clear hero on the plate.' },
  event: { w: W(.18, .19, .12, .16, .2, .08, .07), cov: [.06, .5], strict: .8, still: 42, dutch: false, small: false, tip: 'Emotion beats perfection. Stay on the faces and be ready.' },
};
const LABEL: Record<Key, string> = { subject: 'Subject', focus: 'Focus', exposure: 'Exposure', composition: 'Composition', moment: 'Moment', light: 'Light', technique: 'Technique' };
const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const curve = (x: number, p: [number, number][]) => { if (x <= p[0][0]) return p[0][1]; for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const [a, u] = p[i - 1], [b, v] = p[i]; return u + (v - u) * (x - a) / (b - a); } return p[p.length - 1][1]; };
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return (h ^ h >>> 15) >>> 0; };
const DYNAMIC = /kick|header|dive|jump|leap|sprint|run|gallop|slide|skat|ollie|fly|flap|take|splash|attack|strike|pounce|shake|throw|toss|flip|cheer|celebrat|hose|dribbl|wok|pour|drum|hunt|land/i;
const living = (h: SubjectHit) => h.kind === 'person' || h.kind === 'animal';
const f1 = (n: number) => `f/${+n.toFixed(1)}`; const px = (n: number) => `${Math.max(1, Math.round(n))} px`; const has = (h: SubjectHit, ...t: string[]) => h.tags.some(x => t.includes(x));
const faster = (t: number, f: number) => { const L = [1 / 60, 1 / 125, 1 / 250, 1 / 500, 1 / 1000, 1 / 2000, 1 / 4000, 1 / 8000]; return fmtShutter(L.find(x => x <= t / f * 1.1) ?? 1 / 8000); };

/** The subject the picture is about: interesting, large, visible, near the middle, and preferably the one in focus. */
export function mainSubject(m: PhotoMeta): SubjectHit | undefined {
  let b: SubjectHit | undefined, bs = 0; for (const h of m.hits) { if (h.occlusion > 0.85 || h.coverage < 0.0002 || h.inFrame < 0.15) continue; const [x, y] = anchor(h); const mid = 1 - 0.45 * Math.min(1, Math.hypot(x - 0.5, y - 0.5) * 1.3); const s = (0.15 + h.interest) * Math.pow(Math.min(0.4, h.coverage), 0.4) * (1 - h.occlusion * 0.8) * (0.4 + 0.6 * h.inFrame) * mid * (0.45 + 0.55 / (1 + h.cocPx / 7)) * (1 + 0.5 * h.actionIntensity); if (s > bs) { bs = s; b = h; } }
  // a sharp prop must not hide a missed face: someone nearer, bigger and turned to us was the real subject
  if (b && !living(b)) { const c = b; const f = m.hits.find(x => living(x) && x.facing > 0.1 && x.occlusion < 0.4 && x.inFrame > 0.5 && x.coverage > c.coverage && x.interest > c.interest && x.distance < c.distance); if (f) return f; } return b;
}

export function scorePhoto(m: PhotoMeta): PhotoScore {
  const g = G[m.stage] ?? G.street, h = mainSubject(m) as HitX | undefined, n = h?.label.toLowerCase() ?? 'subject', badges: string[] = [];
  const pick = (key: string, v: string[]) => v[hash(m.id + key) % v.length]; const parts: ScorePart[] = [];
  const add = (key: Key, score: number, comment: string, tip?: string) => parts.push({ key, label: LABEL[key], score: Math.round(clamp(score)), weight: g.w[key], comment, ...(tip ? { tip } : {}) });
  const long = m.shutter >= 0.25, sweep = panSweep(m, h), pan = sweep >= 14, flowing = m.hits.filter(x => isFlowing(x) && x.occlusion < 0.8), silk = long && m.shakePx < 6 && flowing.length > 0, sil = !!h && isSilhouette(m);
  const bg = backgroundBlurPx(m), dof = depthOfField(m), body = cameraById(m.bodyId), noise = body ? noiseAmount(body, m.iso) : 0.16 * Math.pow(m.iso / 1600, 0.62);

  /** head-and-shoulders portrait: face well inside the frame, turned to us, body cropped on purpose below the chest */
  const portrait = !!h && h.kind === 'person' && h.facing > 0.15 && h.coverage > 0.09 && h.h > 1.15 && h.focusX > 0.12 && h.focusX < 0.88 && h.focusY > 0.12 && h.focusY < 0.68 && h.y > -0.12;

  // ---- subject
  if (!h) add('subject', 8, pick('s0', ['I looked for what this picture is about and could not find it.', 'There is no clear subject here, so the eye wanders and leaves.', 'Nice test of the shutter. Now point it at something you care about.']), g.tip);
  else {
    const c = h.coverage, [lo, hi] = g.cov; let s = c < lo ? 100 - g.strict * curve(lo / c, [[1, 0], [2, 22], [4, 48], [10, 80], [40, 100]]) * (g.small ? 0.8 : 1) : c > hi ? 100 - g.strict * curve(c / hi, [[1, 0], [1.5, 18], [2.5, 40]]) : 100;
    s = s * (0.62 + 0.38 * Math.min(1, h.interest * 1.15)) - h.occlusion * 90 - (portrait ? 0 : Math.max(0, 0.75 - h.inFrame) * 50); if (h.kind === 'person' && h.facing > 0 && (h.focusX < 0 || h.focusX > 1 || h.focusY < 0 || h.focusY > 1)) s -= 32; if (living(h) && h.facing < -0.45) s -= m.stage === 'street' ? 10 : 32;
    if (h.occlusion > 0.3) add('subject', s, pick('s1', [`Something covers part of the ${n}. One step sideways would have cleared it.`, `The ${n} is partly hidden. Viewpoint is free: move your feet before you press.`]), 'Check the edges of your subject for things in front of it.');
    else if (c < lo * 0.6) add('subject', s, pick('s2', [`The ${n} covers only ${(c * 100).toFixed(1)}% of the frame and gets lost.`, `At ${Math.round(h.distance)} m and ${Math.round(m.focalEq)}mm, the ${n} is a detail, not a subject.`, `I had to look for the ${n}. Make it easier for the viewer.`]), h.distance > 15 ? `Try around ${Math.round(Math.min(600, m.focalEq * Math.sqrt(lo * 1.6 / c)) / 10) * 10}mm, or walk closer.` : 'Walk in. Two big steps often do more than a zoom.');
    else if (living(h) && h.facing < -0.45) add('subject', s, pick('s3', [`We only see the back of the ${n}, so there is nobody to connect with.`, `The ${n} is turned away. Faces carry pictures.`]), 'Work your way round to the front, or wait for the head to turn.');
    else if (c > hi * 1.25) add('subject', s, pick('s4', [`The ${n} is squeezed into the frame. A little air would help.`, `You are very tight on the ${n}; the place disappears.`]), 'Go a touch wider, or step back once.');
    else add('subject', s, pick('s5', [`It is clear at once that this is about the ${n}.`, `The ${n} owns the frame. No explanation needed.`, `Good subject, good size: the ${n} reads even as a thumbnail.`, `You knew what you wanted: the ${n}, and nothing else.`]));
  }

  // ---- focus
  if (!h) add('focus', m.shakePx > 6 ? 15 : 40, 'Without a subject there is nothing for sharpness to serve.', 'Pick one thing, put the focus point on it, then press.');
  else {
    const coc = Math.max(0, h.cocPx - 0.8), flow = long && isFlowing(h), mo = flow ? 0 : h.motionPx, sh = m.shakePx, tol = clamp(0.75 + h.h * 0.7, 0.8, 1.35); const peak = h.actionIntensity > 0.6 && mo < 7 ? 0.65 : 1;
    const blur = Math.hypot(coc, mo * peak * (pan ? 0.6 : 1), sh * (long ? 0.85 : 1)) / tol; let s = curve(blur, [[0, 100], [1.2, 98], [2.5, 86], [4.5, 62], [8, 36], [14, 18], [28, 8], [60, 0]]); if (sil && coc < 6) s = Math.max(s, 80);
    const other = m.hits.find(x => x.id !== h.id && x.cocPx < 1.5 && x.occlusion < 0.5 && x.coverage > 0.004);
    if (s >= 85) add('focus', s, flow ? pick('f0', [`${fmtShutter(m.shutter)} let the ${n} flow while everything still stayed crisp.`, `The softness in the ${n} is time, not a mistake. Well held.`]) : pan ? pick('f1', [`You swung with the ${n} at ${fmtShutter(m.shutter)} and kept it sharp while the world streaked past.`, `Sharp ${n}, smeared background: that is a pan, and a good one.`]) : living(h) ? pick('f2', [`Focus sits exactly on the ${n}. The eyes hold.`, `Tack sharp where it matters, at ${f1(m.aperture)} and ${fmtShutter(m.shutter)}.`, `Critical focus nailed on the ${n}.`]) : pick('f3', [`The ${n} is crisp, right where I look first.`, `Precise focus at ${h.distance.toFixed(1)} m. Nothing to add.`]));
    else if (coc >= mo && coc >= sh) add('focus', s, other ? pick('f4', [`Focus landed on the ${other.label.toLowerCase()} instead of the ${n}.`, `The ${other.label.toLowerCase()} is sharp; the ${n} you wanted is not.`]) : pick('f5', [`Focus was set at ${m.focusDistance.toFixed(1)} m but the ${n} is at ${h.distance.toFixed(1)} m.`, `The ${n} sits just outside the sharp zone (${dof.near.toFixed(1)} to ${dof.far === Infinity ? '∞' : dof.far.toFixed(1)} m).`]), bg > 35 ? `Stopping down from ${f1(m.aperture)} would forgive a small miss.` : 'Keep the focus point on the eyes and refocus when either of you moves.');
    else if (mo >= sh) add('focus', s, pick('f6', [`At ${fmtShutter(m.shutter)} the ${n} moved ${px(mo)}.`, `The ${n} was quicker than ${fmtShutter(m.shutter)}: ${px(mo)} of smear.`]), `Try ${faster(m.shutter, mo / 2)}${m.shutter > 1 / 250 ? ', or follow the movement and pan' : ''}.`);
    else add('focus', s, pick('f7', [`That softness is your hands: ${fmtShutter(m.shutter)} at ${Math.round(m.focalEq)}mm is hard to hold.`, `Camera shake of about ${px(sh)} blurred the whole frame.`]), long ? 'Crouch, hold your breath and stay still until the shutter closes, or shorten the exposure.' : `Hold your breath, crouch, or go to ${faster(m.shutter, sh / 1.5)}.`);
  }

  // ---- exposure
  {
    const e = m.exposureError, film = !!body?.film, a = e > 0 && film ? e * 0.6 : Math.abs(e); let s = curve(a, [[0, 100], [0.35, 97], [0.7, 87], [1, 74], [1.5, 54], [2, 36], [3, 14], [4, 3]]);
    const high = e > 0.2 && e < 1.7 && m.meanLuma > 0.58 && m.clippedHigh < 0.1 && m.contrast < 0.24, low = e < -0.2 && e > -1.8 && m.meanLuma < 0.32 && m.clippedLow < 0.45 && m.contrast > 0.11 && m.hits.some(x => has(x, 'spotlight', 'neon', 'night', 'lamp', 'window-light', 'candle', 'stage-light', 'rim'));
    if (sil && e > -3.6) s = Math.max(s, 92); else if (high || low) s = Math.max(s, 88); const hiClip = Math.max(0, m.clippedHigh - (long || film ? 0.05 : 0.025)); s -= Math.min(35, hiClip * 180); if (!sil) s -= Math.min(22, Math.max(0, m.clippedLow - (low ? 0.4 : 0.22)) * 60);
    if (sil && s > 75) add('exposure', s, pick('e0', [`You exposed for the bright background and let the ${n} go black. Deliberate, and it works.`, 'A brave exposure: shape over detail, and the shape is strong.']));
    else if (high && s > 75) add('exposure', s, 'Bright and airy without losing the highlights. That high key is a choice, not an accident.');
    else if (low && s > 75) add('exposure', s, 'You kept the darkness dark. The mood survives because you did not trust the meter blindly.');
    else if (e > 0.7) add('exposure', s, pick('e1', [`About ${e.toFixed(1)} stops too bright; the light tones wash out.`, `Overexposed by ${e.toFixed(1)} stops${m.clippedHigh > 0.03 ? `, with ${Math.round(m.clippedHigh * 100)}% of the frame gone to pure white` : ''}.`]), m.iso > 400 && !film ? `Drop ISO from ${Math.round(m.iso)} first; it costs you nothing.` : `Try ${fmtShutter(m.shutter / Math.pow(2, Math.round(e)))} at the same aperture.`);
    else if (e < -0.7) add('exposure', s, pick('e2', [`About ${(-e).toFixed(1)} stops too dark, and the shadows swallow the story.`, `Underexposed by ${(-e).toFixed(1)} stops. The ${n} deserved more light.`]), film ? 'Film hates underexposure. Open up or slow down.' : 'Open the aperture, slow the shutter, or accept a higher ISO: noise is kinder than mud.');
    else if (hiClip > 0.03) add('exposure', s, `Overall exposure is right, yet ${Math.round(m.clippedHigh * 100)}% of the frame burned to white.`, 'Dial in -2/3 of compensation and lift the shadows later.');
    else if (s < 85) add('exposure', s, `Close, but the darkest ${Math.round(m.clippedLow * 100)}% of the frame holds no detail.`, 'Check the left edge of the histogram.');
    else add('exposure', s, pick('e3', ['Exposure is spot on: detail in the highlights and in the shadows.', `${f1(m.aperture)}, ${fmtShutter(m.shutter)}, ISO ${Math.round(m.iso)}: the numbers add up.`, 'Clean, balanced exposure. The histogram would make you smile.']));
  }

  // ---- composition
  /** a speck is not a composition: nothing that small can carry thirds, symmetry or negative space */ const speck = !!h && h.coverage < Math.max(0.0045, g.cov[0] * 0.12);
  const deg = Math.abs(m.tilt) * 57.3; let lookX = 0, onThird = false, lead = false;
  if (!h) add('composition', 25, 'Lines and balance need something to lead to.', 'Find the subject first, then arrange the rest around it.');
  else {
    const [ax, ay] = anchor(h), dt = thirdsDistance(h), dc = Math.abs(ax - 0.5), fill = h.coverage > 0.38 && h.inFrame > 0.5; onThird = dt < 0.07; const sym = dc < 0.045; const issues: { p: number; c: string; t: string }[] = [], praise: string[] = [];
    let s = fill ? 86 : onThird ? 92 : sym ? (h.kind === 'landmark' || h.kind === 'food' || living(h) && h.facing > 0.7 ? 88 : 72) : 78 - Math.min(18, Math.min(dt, dc) * 130); if (ax < 0.12 || ax > 0.88 || ay > 0.92 || ay < 0.04) s -= 16;
    if (onThird && !fill) praise.push(`The ${n} sits on a third, which leaves room for the rest of the story.`, `Off-centre placement gives the ${n} energy.`); if (sym && s > 80) praise.push('Dead centre, and symmetrical enough to carry it.', 'You centred it on purpose and it feels solid.'); if (fill) praise.push(`You filled the frame with the ${n}. Nothing competes.`);
    // where it looks / moves: explicit from core, else from where the head sits in a sideways body
    lookX = h.lookX ?? (h.kind === 'animal' && h.w * (m.w / m.h) > h.h * 0.9 && Math.abs(h.facing) < 0.7 ? clamp((h.focusX - (h.x + h.w / 2)) / Math.max(0.02, h.w * 0.5), -1, 1) : 0); if (h.lookX == null && Math.abs(lookX) < 0.55) lookX = 0;
    if (Math.abs(lookX) > 0.35 && !fill) { const room = lookX > 0 ? 1 - ax : ax; if (room > 0.55) { s += 7; lead = true; praise.push(`There is space in front of the ${n} to look or move into.`); } else if (room < 0.38) issues.push({ p: 13, c: pick('c1', [`The ${n} is heading straight for the edge of the frame.`, `The ${n} stares at the frame edge, a few centimetres away.`]), t: 'Leave more space in front of it than behind.' }); }
    if (living(h) && h.h > h.w * (m.w / m.h) * 1.1 && h.inFrame > 0.2) {
      const over = (h.y + h.h - 1) / h.h; if (h.focusY < 0.02 || h.y < -0.02 && h.coverage < 0.25) issues.push({ p: 14, c: `The top of the ${n}'s head is chopped off.`, t: 'Tilt up a little; leave a sliver of air above the head.' });
      else if (h.y > 0.42 && !g.small) issues.push({ p: 10, c: `There is a lot of empty space above the ${n}.`, t: 'Lower the camera so the eyes land on the upper third.' });
      if (h.kind === 'person' && h.y > -0.03) { if (over > 0.02 && over < 0.14) issues.push({ p: 12, c: pick('c2', ['The feet are cut at the ankles, which looks like an accident.', 'You trimmed the feet. Include them or crop much higher.']), t: 'Crop mid-thigh, at the waist or at the chest, never at a joint.' }); else if (over > 0.23 && over < 0.31) issues.push({ p: 9, c: 'The frame cuts right through the knees.', t: 'Move the crop to mid-thigh or show the whole figure.' }); }
    }
    const side = Math.max(-h.x, h.x + h.w - 1) / h.w; if (side > (portrait ? 0.3 : 0.1) && !fill && !(h.kind === 'landmark' || h.kind === 'plant')) issues.push({ p: 8 + side * 25, c: `Part of the ${n} is sliced off at the side.`, t: 'Decide: all of it, or a confident close-up.' });
    if (deg > 1.5) { if (deg < 7) issues.push({ p: 7 + deg * 3, c: `The horizon leans by ${deg.toFixed(0)}°. Enough to look like a slip.`, t: 'Switch on the level in the viewfinder.' }); else if (!g.dutch) issues.push({ p: 14, c: `A ${deg.toFixed(0)}° tilt distracts in this kind of picture.`, t: 'Keep the camera level unless the tilt says something.' }); else if (deg > 16) issues.push({ p: 8, c: `A ${deg.toFixed(0)}° tilt is a lot of drama.`, t: 'If you tilt, let a strong diagonal earn it.' }); }
    const co = m.hits.filter(x => x.id !== h.id && x.occlusion < 0.45 && x.inFrame > 0.7 && x.cocPx < 7 && x.coverage > h.coverage * 0.18 && x.interest >= 0.35 && living(x)); if (co.length && living(h)) { const span = co.some(x => (anchor(x)[0] - 0.5) * (ax - 0.5) < 0); if (co.length > 5 && h.coverage < 0.05) issues.push({ p: 9, c: `${co.length + 1} figures of the same size compete for attention.`, t: 'Wait for one to separate, or blur the others with a wider aperture.' }); else if (span) { s += 6; praise.push(`The ${n} and the ${co[0].label.toLowerCase()} balance each other across the frame.`); } }
    if (!fill && h.coverage < 0.06 && !issues.length && g.small && dt < 0.12) { s += 4; praise.push(`The empty space around the ${n} makes the picture quiet and strong.`); }
    issues.sort((a, b) => b.p - a.p); for (const i of issues) s -= i.p; const top = issues[0]; if (speck) s = Math.min(s, 38);
    if (speck) add('composition', s, pick('c6', [`The ${n} is a speck, so the frame has nothing to arrange itself around.`, `With the ${n} this small, the eye never finds a place to land.`]), 'Choose a subject first and let it take real space. Then place it on a grid line.'); else if (top) add('composition', s, top.c, top.t); else if (praise.length && s >= 74) add('composition', s, pick('c4', praise)); else add('composition', s, pick('c5', [`The ${n} floats between the centre and the third, so the balance feels undecided.`, 'The arrangement is fine, only a little accidental.']), 'Commit: either dead centre, or on a grid line.');
  }

  // ---- moment
  {
    const real = (x: SubjectHit) => !!x.action && !/idle|stand|rest|none/i.test(x.action); const a = h && h.actionIntensity > 0 && real(h) ? h : m.hits.find(x => real(x) && x.actionIntensity > 0.5 && x.occlusion < 0.5 && x.coverage > 0.01), i = a?.actionIntensity ?? 0; const eye = !!h && living(h) && h.facing > 0.85 && h.h > 0.12; let s = a ? curve(i, [[0, Math.max(25, g.still - 8)], [0.3, Math.max(45, g.still)], [0.6, 74], [0.85, 94], [1, 100]]) : g.still; if (eye) s = Math.max(s, Math.min(88, s + 22)); if (silk || pan) s = Math.max(s, 82); if (!h) s = 15; if (h && (m.stage === 'nature' || m.stage === 'food') && !a) s = 74;
    const an = a?.action?.replace(/[_-]/g, ' ').replace(/\s*\d+$/, '').replace(/^gk /, 'goalkeeper’s '); if (s >= 85 && a && i > 0.6) add('moment', s, pick('m0', [`You pressed at the height of the ${an}. A tenth later it was gone.`, `The ${an} at its peak: timing you cannot fake afterwards.`, `That is the instant the ${an} becomes a picture.`]));
    else if (eye && s >= 65) add('moment', s, pick('m1', [`The ${n} looks straight at us. Instant connection.`, 'Eye contact. The viewer cannot walk past this one.'])); else if (s >= 72) add('moment', s, silk ? 'You let time itself be the moment.' : pick('m2', ['A quiet moment, well observed.', 'Unhurried and true. The moment holds.']));
    else if (a) add('moment', s, pick('m3', [`You caught the ${an}, but not its peak.`, `A beat ${i < 0.3 ? 'too far from' : 'away from'} the best part of the ${an}.`]), 'Learn the rhythm, then press slightly before you see it. A short burst helps.'); else add('moment', s, pick('m4', ['Nothing is quite happening yet.', 'The scene is waiting for its moment, and so should you.']), g.tip);
  }

  // ---- light
  {
    const c = m.contrast; let s = curve(c, [[0.02, 22], [0.07, 46], [0.12, 64], [0.17, 76], [0.25, 80], [0.32, 70], [0.42, 48]]); const lum = m.meanLuma; if (lum < 0.1) s -= 18; else if (lum > 0.78) s -= 14;
    const T: [string[], string][] = [[['golden', 'golden-hour', 'sunset', 'sunrise'], 'golden light'], [['backlit', 'backlight', 'rim', 'rim-light'], 'backlight'], [['neon'], 'neon glow'], [['blue-hour', 'bluehour'], 'blue-hour light'], [['window-light', 'side-light', 'sidelit'], 'soft side light'], [['spotlight', 'stage-light', 'candle', 'god-rays', 'light-shaft'], 'pool of light'], [['reflection'], 'reflection']]; const t = T.find(([k]) => h && has(h, ...k)) ?? T.find(([k]) => m.hits.some(x => x.coverage > 0.01 && x.occlusion < 0.6 && has(x, ...k))); if (t) s += 16; if (sil) s = Math.max(s, 88); if (!h) s = Math.min(s, 55);
    if (t && s >= 70) add('light', s, pick('l0', [`You used the ${t[1]} well; it gives the picture its mood.`, `That ${t[1]} does half the storytelling.`, `The ${t[1]} is the reason to look twice.`])); else if (c < 0.09) add('light', s, 'The light is flat, so shapes do not separate.', 'Look for light from the side, or move until your subject stands against a different tone.'); else if (c > 0.34) add('light', s, 'Harsh contrast: the brightest and darkest parts fight each other.', 'Step into open shade or put the sun behind your subject.'); else if (s >= 75) add('light', s, pick('l1', ['The light models the shapes nicely, with good depth between tones.', 'Good tonal range: bright, dark and plenty in between.'])); else add('light', s, 'Serviceable light, though it does not add much yet.', 'Walk around your subject once and watch how the light changes.');
  }

  // ---- technique
  {
    const eq = m.focalEq, is: { p: number; c: string; t: string }[] = []; if (noise > 0.45) is.push({ p: clamp((noise - 0.45) * 75, 4, 45), c: `ISO ${Math.round(m.iso)} is hard work for this sensor; noise eats fine detail.`, t: m.shutter < 1 / 500 && h && h.motionPx < 0.5 ? `You had room to spare at ${fmtShutter(m.shutter)}. Slow down and lower the ISO.` : 'Open the aperture first, or bring a brighter lens.' });
    if (m.iso > 1600 && m.shutter < 1 / 1000 && h && !FAST.test(h.action ?? '') && h.actionIntensity < 0.3 && m.stage !== 'sports') is.push({ p: 12, c: `${fmtShutter(m.shutter)} was faster than this calm subject needed, and ISO ${Math.round(m.iso)} paid for it.`, t: `${fmtShutter(1 / Math.max(125, eq))} would be plenty.` });
    if (m.aperture >= 18 && !long && (body ? body.sensorH < 30 : true)) is.push({ p: 10, c: `At ${f1(m.aperture)}, diffraction softens the whole frame.`, t: 'f/8 to f/11 is usually the sweet spot for depth.' }); if (m.shakePx > 2.5) is.push({ p: Math.min(30, m.shakePx * 3), c: `${fmtShutter(m.shutter)} is slow for a handheld ${Math.round(eq)}mm.`, t: `Aim for ${fmtShutter(1 / Math.max(60, eq))} or faster, or crouch and hold your breath.` });
    if ((m.stage === 'sports') && m.shutter > 1 / 400 && !pan && h && !(m.shutter > 1 / 125 && sweep)) is.push({ p: 18, c: `${fmtShutter(m.shutter)} is a gamble with athletes.`, t: 'Start at 1/1000 s for action, or go to 1/40 s and pan on purpose.' }); if ((m.stage === 'nature') && m.aperture < 3.5 && h?.kind === 'landmark') is.push({ p: 10, c: `${f1(m.aperture)} throws away depth this landscape could use.`, t: `Try f/8 and focus about ${dof.hyperfocal > 60 ? 'a third of the way in' : `${Math.max(1, Math.round(dof.hyperfocal * m.aperture / 8))} m away`}.` });
    if (h?.kind === 'person' && h.coverage > 0.25 && eq < 30 && h.distance < 1.3) is.push({ p: 10, c: `${Math.round(eq)}mm from ${h.distance.toFixed(1)} m stretches the face.`, t: 'For portraits, step back and use 50 to 135mm.' }); is.sort((a, b) => b.p - a.p); let s = 90; for (const i of is) s -= i.p; if (!is.length && (pan || silk || m.shutter <= 1 / 800 && h && h.actionIntensity > 0.6 || bg > 16 && h && living(h) || m.mode === 'M' && Math.abs(m.exposureError) < 0.5)) s = 98; if (!h) s = Math.min(s, 55);
    if (is[0]) add('technique', s, is[0].c, is[0].t); else add('technique', s, pan ? `${fmtShutter(m.shutter)} was the right speed for this pan.` : silk ? `${fmtShutter(m.shutter)} and steady hands. Patient work.` : pick('t0', [`${Math.round(eq)}mm at ${f1(m.aperture)} and ${fmtShutter(m.shutter)}: settings that serve the picture.`, 'Sensible settings, nothing wasted.', `Good choice of ${f1(m.aperture)} for this distance.`]));
  }

  // ---- total: weighted mean, spread out, then limited by fatal flaws (one ruined pillar ruins a photo)
  const P = Object.fromEntries(parts.map(p => [p.key, p.score])) as Record<Key, number>; const mean = parts.reduce((a, p) => a + p.score * p.weight, 0) / parts.reduce((a, p) => a + p.weight, 0);
  let total = curve(mean, [[0, 0], [30, 10], [50, 26], [62, 38], [72, 52], [80, 64], [86, 75], [91, 84], [95, 91], [98, 97], [100, 100]]); const limit = (v: number, ref: number, floor: number, at = ref + 10) => { total = Math.min(total, curve(v, [[0, floor], [ref, at], [ref + 22, 100]])); }; if (!h) total = Math.min(total, 24); else { if (speck) total = Math.min(total, 40); limit(P.focus, 75, 12, 76); limit(P.exposure, 55, 14); limit(P.subject, 65, 16); limit(P.composition, 50, 34); limit(P.technique, 60, 52, 82); if (g.w.moment > 0.15) limit(P.moment, 45, 40, 74); } total = Math.round(clamp(total));
  const stars = total >= 88 ? 5 : total >= 75 ? 4 : total >= 58 ? 3 : total >= 42 ? 2 : total >= 22 ? 1 : 0;

  // ---- badges (earned, not handed out: the picture itself has to work)
  if (h && P.focus >= 70 && total >= 50) {
    if (h.actionIntensity >= 0.6 && DYNAMIC.test(h.action ?? '') && m.shutter <= 1 / 500 && h.motionPx < 4) badges.push('Frozen action'); if (pan) badges.push('Perfect pan'); if (bg > 38 && h.cocPx < 2.5 && h.coverage > 0.05) badges.push('Creamy bokeh'); if (silk && flowing.some(x => has(x, 'water', 'waterfall', 'river', 'stream', 'sea', 'fountain'))) badges.push('Silk water'); if (silk && flowing.some(x => has(x, 'traffic', 'light-trail', 'headlights', 'train', 'tram'))) badges.push('Light trails');
    if (h.actionIntensity >= 0.85) badges.push('Decisive moment'); if (lead) badges.push('Leading room'); if (living(h) && h.facing > 0.88 && h.h > 0.15 && !sil) badges.push('Eye contact'); if (onThird && P.composition >= 80) badges.push('Rule of thirds'); if (m.iso >= 3200 && noise < 0.5 && P.exposure >= 75) badges.push('Clean high ISO');
    if (body?.af === 'none' && !body.fixedLens && m.aperture >= 5.6 && m.focalEq <= 52 && living(h) && dof.far - dof.near > 1.5) badges.push('Zone focus'); if (dof.far === Infinity && dof.near < 1.5 && m.stage === 'nature') badges.push('Front to back'); if (m.focusDistance < 0.45 && h.coverage > 0.12) badges.push('Small world'); if (!speck && h.coverage < 0.05 && P.composition >= 84) badges.push('Negative space');
  } if (sil && P.exposure > 75) badges.push('Silhouette');
  if (m.mode === 'M' && total >= 75) badges.push('Full manual');

  const sorted = [...parts].sort((a, b) => b.score * (0.5 + b.weight) - a.score * (0.5 + a.weight)); const bestP = sorted[0]; const bad = (p: ScorePart) => (100 - p.score) * p.weight * (p.score < 55 && /focus|exposure|subject/.test(p.key) ? 2.2 : 1); const worst = [...parts].sort((a, b) => bad(b) - bad(a))[0]; const N = h?.label ?? 'subject';
  const headline = !h ? pick('h0', ['Where should I look?', 'A frame in search of a subject', 'Warming up']) : total >= 92 ? pick('h1', ['Portfolio material', 'Print this one large', 'This is why you carry a camera']) : total >= 84 ? pick('h2', ['An editor would stop here', 'Seriously good', 'You saw it and you got it']) : total >= 75 ? pick('h3', ['Strong picture', 'That is a keeper', 'Confident work']) : total >= 58 ? pick('h4', ['Good bones', 'Nearly there', 'A solid frame with room to grow']) : total >= 42 ? pick('h5', ['The idea is there', 'Halfway to a picture', 'Worth another try']) : worst.key === 'focus' ? pick('h6', ['It slipped out of focus', 'Sharpness got away']) : worst.key === 'exposure' ? (m.exposureError > 0 ? 'Too much light' : 'Lost in the dark') : pick('h7', ['A quick snapshot', 'Slow down and look again', `The ${N.toLowerCase()} deserves another go`]);
  const critique = worst.score < 82 && worst.key !== bestP.key ? `${bestP.score >= 60 ? bestP.comment + ' ' : ''}${bestP.score >= 60 && worst.score < 55 ? 'What holds it back: ' : ''}${worst.comment}${worst.tip ? ' ' + worst.tip : ''}` : `${bestP.comment} ${sorted[1].comment}${total >= 88 ? pick('k', [' I would not change a thing.', ' Now do it again, on purpose.', ' Keep this one.']) : ''}`;
  return { total, stars, parts, headline, critique, badges, missions: [] };
}
