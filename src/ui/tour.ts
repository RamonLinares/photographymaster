/** First-run tour: walk, raise, zoom, focus, shoot, settings, mission. It never touches the player's settings. Each step completes by doing it. Backspace skips. */
import type { UI } from './app'; import { h, fill, kbd, icon, btn } from './dom';
interface Step { title: string; text: string; touch?: string; keys: string[]; done: () => boolean; enter?: () => void }
export class Tour {
  el = h('section', { class: 'slip tour', 'aria-live': 'polite' }); active = false; private i = -1; private steps: Step[] = []; private hold = 0; private shots = 0; private d0 = 0; private y0 = 0; private f0 = 50; private set0 = ''; private t = 0;
  constructor(private ui: UI) {
    const g = ui.game; this.el.hidden = true; g.on('photo', () => { this.shots++; }); const p = g.player, s = () => g.gear.settings, own = () => { /* only what the player sets: the automatic values move all the time */ const q = s(), m = q.mode; return [m, m === 'A' || m === 'M' ? q.aperture : '', m === 'S' || m === 'M' ? q.shutter : '', q.autoIso ? '' : q.iso, q.ev].join(); };
    this.steps = [
      { title: 'Take a walk', text: 'Walk a few steps. Move the mouse to look around. On a trackpad, swipe with two fingers.', touch: 'Drag on the left to walk and on the right to look.', keys: ['W', 'A', 'S', 'D'], enter: () => { this.d0 = g.store.data.stats.distance; this.y0 = p.yaw; }, done: () => g.store.data.stats.distance - this.d0 > 4 || p.aiming || this.shots > 0 },
      { title: 'Raise the camera', text: 'Right click, or press F. Do the same to lower it again.', touch: 'Tap the camera button.', keys: ['Right click', 'F'], done: () => p.aiming && p.aimBlend > 0.9 },
      { title: 'Zoom in', text: 'Turn the mouse wheel, or hold + and \u2212. On a trackpad, slide two fingers up or down.', touch: 'Pinch the picture to zoom.', keys: ['Scroll', '+', '\u2212'], enter: () => { this.f0 = s().focal; }, done: () => g.gear.lens.fMin === g.gear.lens.fMax || Math.abs(Math.log(s().focal / this.f0)) > 0.12 },
      { title: 'Lock the focus', text: 'Put the small square on a person and tap Shift. The focus now follows them. Tap Shift again to let go.', touch: 'Tap a person in the picture. Focus then follows them. Green means sharp.', keys: ['Shift'], done: () => p.aiming && (g.view.half && g.view.focusOk || !!g.view.lock || ui.touch && g.view.focusOk) || this.shots > 0 },
      { title: 'Take the picture', text: 'Click. This also works while you walk: the camera comes up by itself. Hold the click to aim first, and let go to shoot.', touch: 'Press the shutter button.', keys: ['Click'], done: () => this.shots > 0 },
      { title: 'Change the settings', text: 'Your camera is on the right. The two keys beside each number change it: try Q and E. Not sure what to pick? Press Tab, choose what you want, and the camera sets itself.', touch: 'Tap any number under the picture to change it.', keys: ['Q', 'E', 'Tab'], enter: () => { this.set0 = own(); }, done: () => ui.touch || !!(window as any).__hud?.panel.open || own() !== this.set0 },
      { title: 'Lower the camera', text: 'Press F or Esc to go back to walking. This works at any time.', touch: 'Tap the camera button again.', keys: ['F', 'Esc'], done: () => !p.aiming && p.aimBlend < 0.2 },
      { title: 'That is all', text: 'Now do your mission, below. Press H for a hint, J to see all missions, or G for another camera or lens.', touch: 'Now your mission, just below. The question mark gives a hint.', keys: ['H', 'J'], enter: () => { this.t = 0; }, done: () => this.t > 9 },
    ];
  }
  maybeStart() { if (!this.ui.local.tour) this.start(); }
  start() { this.active = true; this.shots = 0; this.i = -1; this.el.hidden = false; this.next(); }
  skip() { if (this.active) this.finish(); }
  private finish() { this.active = false; this.el.hidden = true; this.ui.local.tour = true; this.ui.game.store.data.seenIntro = true; this.ui.game.store.save(); this.ui.save(); }
  private next() { this.i++; const s = this.steps[this.i]; if (!s) { this.finish(); return; } s.enter?.(); this.hold = 0; const T = this.ui.touch; this.el.classList.remove('ok'); fill(this.el, h('div', { class: 'tour-p', role: 'img', 'aria-label': `Step ${this.i + 1} of ${this.steps.length}` }, this.steps.map((_, k) => h('i', { class: k < this.i ? 'd' : k === this.i ? 'c' : '' }))), h('h3', null, s.title), T ? null : h('p', { class: 'tour-k' }, kbd(...s.keys)), h('p', null, T ? s.touch ?? s.text : s.text), T ? btn('Skip the tour', () => this.skip(), { kind: 'quiet' }) : h('p', { class: 'slip-f' }, h('span', { class: 'tour-s' }, kbd('⌫'), 'Skip the tour')), h('span', { class: 'tour-ok' }, icon('check', 22))); }
  update(dt: number) { if (!this.active) return; this.t += dt; const s = this.steps[this.i]; if (this.hold) { this.hold -= dt; if (this.hold <= 0) this.next(); return; } if (s?.done()) { this.hold = 0.7; this.el.classList.add('ok'); if (this.i < this.steps.length - 1) this.ui.game.audio?.ui('success'); } }
}
