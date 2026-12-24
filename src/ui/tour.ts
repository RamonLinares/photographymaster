/** First-run tour: walk, raise, zoom, focus, shoot, settings, mission. It never touches the player's settings. Each step completes by doing it. Backspace skips. */
import type { UI } from './app'; import { h, fill, kbd, icon, btn } from './dom';
interface Step { title: string; text: string; touch?: string; keys: string[]; done: () => boolean; enter?: () => void }
export class Tour {
  el = h('section', { class: 'slip tour', 'aria-live': 'polite' }); active = false; private i = -1; private steps: Step[] = []; private hold = 0; private shots = 0; private d0 = 0; private y0 = 0; private f0 = 50; private t = 0;
  constructor(private ui: UI) {
    const g = ui.game; this.el.hidden = true; g.on('photo', () => { this.shots++; }); const p = g.player, s = () => g.gear.settings;
    this.steps = [
      { title: 'Take a walk', text: 'Walk a few metres. Look around with the mouse, a two-finger swipe on a trackpad, or the left and right arrow keys.', touch: 'Drag on the left to walk and on the right to look.', keys: ['W', 'A', 'S', 'D'], enter: () => { this.d0 = g.store.data.stats.distance; this.y0 = p.yaw; }, done: () => g.store.data.stats.distance - this.d0 > 4 || p.aiming || this.shots > 0 },
      { title: 'Raise the camera', text: 'Right click, or press F. Do it again to lower the camera.', touch: 'Tap the camera button.', keys: ['Right click', 'F'], done: () => p.aiming && p.aimBlend > 0.9 },
      { title: 'Zoom in', text: 'Scroll the mouse wheel, or hold + and \u2212. On a trackpad, two fingers zoom now and one finger aims.', touch: 'Pinch the picture to zoom.', keys: ['Scroll', '+', '\u2212'], enter: () => { this.f0 = s().focal; }, done: () => g.gear.lens.fMin === g.gear.lens.fMax || Math.abs(Math.log(s().focal / this.f0)) > 0.12 },
      { title: 'Lock the focus', text: 'Put the little square on a person or an animal and tap Shift: the focus follows them. Tap again to let go. For anything else, hold Shift while you frame.', touch: 'Tap a person in the picture. Focus then follows them. Green means sharp.', keys: ['Shift'], done: () => p.aiming && (g.view.half && g.view.focusOk || !!g.view.lock || ui.touch && g.view.focusOk) || this.shots > 0 },
      { title: 'Take the picture', text: 'Click. After every picture you see what it still needs for your mission.', touch: 'Press the shutter button.', keys: ['Click'], done: () => this.shots > 0 },
      { title: 'Change the settings', text: 'Press Tab to get buttons you can click: freeze the action, blur the background and more. Press Tab again to go back.', touch: 'Tap any number under the picture to change it.', keys: ['Tab'], done: () => ui.touch || !!(window as any).__hud?.panel.open },
      { title: 'Lower the camera', text: 'Press F or Esc, or right click, to go back to walking. This works at any time.', touch: 'Tap the camera button again.', keys: ['F', 'Esc'], done: () => !p.aiming && p.aimBlend < 0.2 },
      { title: 'That is all', text: 'Now your mission, just below. Press H for a hint, or J to see where to go and have the camera set for you.', touch: 'Now your mission, just below. The question mark gives a hint.', keys: ['H', 'J'], enter: () => { this.t = 0; }, done: () => this.t > 9 },
    ];
  }
  maybeStart() { if (!this.ui.local.tour) this.start(); }
  start() { this.active = true; this.shots = 0; this.i = -1; this.el.hidden = false; this.next(); }
  skip() { if (this.active) this.finish(); }
  private finish() { this.active = false; this.el.hidden = true; this.ui.local.tour = true; this.ui.game.store.data.seenIntro = true; this.ui.game.store.save(); this.ui.save(); }
  private next() { this.i++; const s = this.steps[this.i]; if (!s) { this.finish(); return; } s.enter?.(); this.hold = 0; const T = this.ui.touch; this.el.classList.remove('ok'); fill(this.el, h('div', { class: 'tour-p', role: 'img', 'aria-label': `Step ${this.i + 1} of ${this.steps.length}` }, this.steps.map((_, k) => h('i', { class: k < this.i ? 'd' : k === this.i ? 'c' : '' }))), h('h3', null, s.title), h('p', null, T ? s.touch ?? s.text : s.text), T ? btn('Skip the tour', () => this.skip(), { kind: 'quiet' }) : h('p', { class: 'slip-f' }, kbd(...s.keys), h('span', { class: 'tour-s' }, kbd('⌫'), ' Skip the tour')), h('span', { class: 'tour-ok' }, icon('check', 22))); }
  update(dt: number) { if (!this.active) return; this.t += dt; const s = this.steps[this.i]; if (this.hold) { this.hold -= dt; if (this.hold <= 0) this.next(); return; } if (s?.done()) { this.hold = 0.7; this.el.classList.add('ok'); if (this.i < this.steps.length - 1) this.ui.game.audio?.ui('success'); } }
}
