/** Camera settings you can click: opened with Tab while the camera is raised. The picture stays live beside it. */
import type { UI } from './app'; import { h, icon, kbd, niceF, niceIso, niceT, fmtDist } from './dom'; import { ev100, widest } from '../core/exposure'; import type { Game } from '../core/game';
const MODES: Record<string, string> = { AUTO: 'Auto: the camera sets everything.', P: 'Program: the camera sets everything, you can nudge it.', A: 'You set the aperture, the camera sets the shutter.', S: 'You set the shutter, the camera sets the aperture.', M: 'Manual: you set both.' };
type Want = { id: string; label: string; note: string; go: (g: Game) => string | void };
const pick = (g: Game, m: 'A' | 'S') => { const ok = g.gear.body.modes.includes(m); if (ok) g.setSetting('mode', m); else if (g.gear.body.modes.includes('M')) g.setSetting('mode', 'M'); return ok || g.gear.body.modes.includes('M'); };
const NO = 'This camera sets that by itself. Press G for another camera.';
export const WANTS: Want[] = [
  { id: 'auto', label: 'Let the camera decide', note: 'Just frame and shoot', go: g => { const m = (['AUTO', 'P', 'A'] as const).find(x => g.gear.body.modes.includes(x)); if (!m) return 'This camera has no automatic mode'; g.setSetting('mode', m); g.setSetting('ev', 0); if (!g.gear.body.film) g.setSetting('autoIso', true); } },
  { id: 'freeze', label: 'Freeze the action', note: 'Fast shutter, for sport and animals', go: g => { if (!pick(g, 'S')) return NO; g.setSetting('shutter', 1 / 1000); if (!g.gear.body.film) g.setSetting('autoIso', true); } },
  { id: 'blur', label: 'Blur the background', note: 'Wide aperture, for people', go: g => { if (!pick(g, 'A')) return NO; g.setSetting('aperture', widest(g.gear.lens, g.gear.settings.focal)); if (!g.gear.body.film) g.setSetting('autoIso', true); } },
  { id: 'deep', label: 'Everything sharp', note: 'Small aperture, for landscapes', go: g => { if (!pick(g, 'A')) return NO; g.setSetting('aperture', 11); if (!g.gear.body.film) g.setSetting('autoIso', true); } },
  { id: 'motion', label: 'Show movement', note: 'Slow shutter, follow your subject', go: g => { if (!pick(g, 'S')) return NO; g.setSetting('shutter', 1 / 30); } },
  { id: 'silk', label: 'Smooth water', note: 'Tripod, one second, dark filter if needed', go: g => { if (!pick(g, 'S')) return NO; const s = g.gear.settings, max = ev100(g.gear.lens.apMin * 0.75, 1, g.gear.body.film ? s.iso : g.gear.body.isoNative); if (!g.gear.body.film) g.setSetting('autoIso', true); g.setSetting('shutter', 1); g.setSetting('nd', [0, 3, 6, 10].find(n => g.view.rawEV - n - (s.polar ? 1.3 : 0) <= max) ?? 10); g.setSetting('tripod', true); } },
];
export class CamPanel {
  el = h('section', { class: 'cam-p', 'aria-label': 'Camera settings' }); open = false; private rows: { v: HTMLElement; tag: HTMLElement; val: () => string; auto: () => boolean; el: HTMLElement; on: () => boolean }[] = []; private mode = h('p', { class: 'cp-m' }); private msg = h('p', { class: 'cp-x', 'aria-live': 'polite' }); private wants: HTMLElement[] = []; private chips: [HTMLElement, () => boolean][] = []; private last = ''; private at = 0;
  constructor(private ui: UI) {
    const g = ui.game, s = () => g.gear.settings; this.el.hidden = true; this.el.addEventListener('mousedown', e => e.preventDefault()); // keep keyboard focus on the game
    const b = (label: string, ic: string, f: () => void) => h('button', { type: 'button', class: 'cp-b', tabindex: '-1', 'aria-label': label, onclick: f }, icon(ic, 20));
    const row = (label: string, note: string, cls: string, k: Parameters<Game['adjust']>[0], sign: number, val: () => string, auto: () => boolean, on = () => true, step = 1) => { const v = h('b'), tag = h('small'); const el = h('div', { class: `cp-r ${cls}` }, h('span', { class: 'cp-l' }, h('strong', null, label), h('small', null, note)), b(`${label} down`, 'minus', () => g.adjust(k, -sign * step)), h('span', { class: 'cp-v' }, v, tag), b(`${label} up`, 'plus', () => g.adjust(k, sign * step))); this.rows.push({ v, tag, val, auto, el, on }); return el; };
    const chip = (label: string, key: string, on: () => boolean, f: () => void) => { const e = h('button', { type: 'button', tabindex: '-1', 'aria-pressed': 'false', onclick: f }, label, key ? kbd(key) : null); this.chips.push([e, on]); return e; };
    const m = () => s().mode, film = () => !!g.gear.body.film;
    this.el.append(h('header', null, h('h2', null, 'Camera settings'), h('button', { type: 'button', class: 'cp-c', tabindex: '-1', onclick: () => this.toggle(false) }, kbd('Tab'), 'Close')),
      h('div', { class: 'cp-w' }, WANTS.map(w => { const e = h('button', { type: 'button', tabindex: '-1', onclick: () => { const r = w.go(g); this.last = r ? '' : w.id; this.say(r || ''); g.audio?.ui('dial'); } }, h('strong', null, w.label), h('small', null, w.note)); this.wants.push(e); return e; })), this.mode,
      row('Aperture', 'Lower blurs the background and lets in light', 'ap', 'aperture', 1, () => niceF(s().aperture), () => m() !== 'A' && m() !== 'M'), row('Shutter', 'Faster freezes movement but is darker', 'ss', 'shutter', 1, () => niceT(s().shutter), () => m() !== 'S' && m() !== 'M'),
      row('ISO', 'Higher is brighter but grainier', 'iso', 'iso', 1, () => niceIso(s().iso), () => s().autoIso && !film(), () => !film()), row('Brightness', 'Make the whole picture lighter or darker', '', 'ev', 1, () => `${s().ev > 0 ? '+' : s().ev < 0 ? '\u2212' : ''}${Math.abs(s().ev).toFixed(1)}`, () => false),
      row('Zoom', 'Higher brings the subject closer', '', 'focal', 1, () => `${Math.round(s().focal)} mm`, () => false, () => g.gear.lens.fMin !== g.gear.lens.fMax, 3), row('Focus distance', 'This camera focuses by hand', '', 'focus', 1, () => fmtDist(s().focusDistance), () => false, () => s().focusMode === 'MF', 2),
      h('div', { class: 'cp-k' }, chip('Tripod', '7', () => !!s().tripod, () => g.setTripod(!s().tripod)), chip('Polarizer', '9', () => !!s().polar, () => g.setPolar(!s().polar)), chip('Flash', 'L', () => s().flash, () => g.setSetting('flash', !s().flash))),
      h('div', { class: 'cp-k' }, h('span', { class: 'cp-n' }, 'ND filter, stops ', kbd('8')), ...[0, 3, 6, 10].map(n => chip(n ? String(n) : 'Off', '', () => (s().nd ?? 0) === n, () => g.setNd(n)))), this.msg);
    addEventListener('keydown', e => { if (!this.open || (e.code !== 'Tab' && e.code !== 'Escape')) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.toggle(false); }, true);
    g.on('gear', () => { if (performance.now() - this.at > 60) this.last = ''; });
  }
  private say(t: string) { this.at = performance.now(); this.msg.textContent = t; }
  toggle(on = !this.open) { const g = this.ui.game; if (on === this.open) return; this.open = on; this.el.hidden = !on; this.say(''); if (on) { g.toggleAim = true; g.input.unlock(); g.input.clear(); } else if (g.state === 'playing' && !this.ui.touch) g.input.lock(); g.audio?.ui('click'); }
  update(aim: boolean) {
    if (!this.open) return; const g = this.ui.game; if (!g.player.aiming || g.state !== 'playing' || (g.input.locked && aim)) { this.open = false; this.el.hidden = true; return; }
    for (const r of this.rows) { const on = r.on(); r.el.hidden = !on; if (!on) continue; const t = r.val(), a = r.auto(); if (r.v.textContent !== t) r.v.textContent = t; const n = a ? 'auto' : ''; if (r.tag.textContent !== n) r.tag.textContent = n; r.el.classList.toggle('auto', a); }
    for (const [e, on] of this.chips) { const v = on(); e.classList.toggle('on', v); e.setAttribute('aria-pressed', String(v)); }
    const m = MODES[g.gear.settings.mode] ?? ''; if (this.mode.textContent !== m) this.mode.textContent = m; this.wants.forEach((e, i) => e.classList.toggle('on', WANTS[i].id === this.last));
  }
}
