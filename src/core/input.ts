export class Input {
  private keys = new Set<string>(); private hit = new Set<string>(); private lx = 0; private ly = 0; wheel = 0; moveX = 0; moveZ = 0; mouseL = false; mouseR = false; private hitL = false; enabled = false; locked = false; private drag = false; onLockLost: (() => void) | null = null;
  constructor(public el: HTMLElement) {
    addEventListener('keydown', e => { if (!this.enabled || (e.target as HTMLElement)?.tagName === 'INPUT') return; if (!e.repeat) this.hit.add(e.code); this.keys.add(e.code); if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'Slash'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.mouseL = this.mouseR = false; });
    el.addEventListener('mousedown', e => { if (!this.enabled) return; if (!this.locked) { this.lock(); this.drag = true; if (e.button === 0) return; } if (e.button === 0) { this.mouseL = true; this.hitL = true; } if (e.button === 2) this.mouseR = true; });
    addEventListener('mouseup', e => { if (e.button === 0) this.mouseL = false; if (e.button === 2) this.mouseR = false; this.drag = false; }); el.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('mousemove', e => { if (this.enabled && (this.locked || this.drag)) { this.lx += Math.max(-150, Math.min(150, e.movementX)); this.ly += Math.max(-150, Math.min(150, e.movementY)); } });
    el.addEventListener('wheel', e => { if (!this.enabled) return; e.preventDefault(); const d = Math.abs(e.deltaY) * (e.deltaMode === 1 ? 33 : 1); /* a wheel jumps in notches, a trackpad sends many small moves; pinching arrives as ctrl + wheel */ this.wheel += Math.sign(e.deltaY) * (e.ctrlKey ? Math.min(1.5, d / 8) : d >= 40 ? Math.min(3, d / 40 + 0.4) : d / 45); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === el; if (this.locked && !l && this.enabled) this.onLockLost?.(); this.locked = l; });
  }
  lock() { try { const p: any = this.el.requestPointerLock(); p?.catch?.(() => {}); } catch { /* unsupported */ } }
  unlock() { this.locked = false; if (document.pointerLockElement) document.exitPointerLock(); }
  /** virtual input (touch / gamepad / tests) */ look(x: number, y: number) { this.lx += x; this.ly += y; } press(code: string) { this.hit.add(code); } hold(code: string, on: boolean) { if (on) this.keys.add(code); else this.keys.delete(code); } click() { this.hitL = true; }
  down(c: string) { return this.keys.has(c); } pressed(c: string) { return this.hit.has(c); } clicked() { return this.hitL; }
  axis(n: string, p: string, n2 = '', p2 = '') { return (this.down(p) || this.down(p2) ? 1 : 0) - (this.down(n) || this.down(n2) ? 1 : 0); }
  takeLook() { const r = { x: this.lx, y: this.ly }; this.lx = this.ly = 0; return r; } takeWheel() { const w = this.wheel; this.wheel = 0; return w; } /** marks a key press as used */ eat(k: string) { this.hit.delete(k); } endFrame() { this.hit.clear(); this.hitL = false; } clear() { this.keys.clear(); this.hit.clear(); this.hitL = this.mouseL = this.mouseR = false; this.lx = this.ly = this.wheel = 0; }
}
