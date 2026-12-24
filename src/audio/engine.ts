/** Mixer, voices, 3D positioning and schedulers. Works on a live AudioContext or an OfflineAudioContext (tests drive pump() themselves). */
import * as THREE from 'three'; import type { EnvSpec } from '../core/types'; import type { AudioEngine, SoundHandle } from './audio';
import { AMBIENCE, type Ambience, type Event, type Layer } from './ambience'; import { BANK, SHUTTER_VARIANTS, SPACES, STEP_VARIANTS, type Recipe } from './bank'; import { Library, type Sample } from './library'; import { MenuMusic } from './music'; import { SHUTTER_KINDS, SURFACES } from './mech';
const db = (d: number) => Math.pow(10, d / 20), rand = (a: number, b: number) => a + Math.random() * (b - a), pickR = (r: [number, number]) => rand(r[0], r[1]);
const AHEAD = 0.35, MAX_VOICES = 44, MAX_LOOPS = 18, MAX_HRTF = 6, UI_IDS = ['dial', 'raise', 'lower', 'focus', 'click', 'hover', 'back', 'success', 'level', 'error'] as const, UI_VAR = 4;
interface Opt { gain: number; rate?: number; when?: number; offset?: number; dur?: number; loop?: boolean; pan?: number; pos?: THREE.Vector3; ref?: number; wet?: number; bus: GainNode; fadeIn?: number; fadeOut?: number; id?: string }

class Voice {
  g: GainNode; src: AudioBufferSourceNode; pan: PannerNode | null = null; lp: BiquadFilterNode | null = null; send: GainNode | null = null; dead = false; hrtf = false; end = Infinity; private nodes: AudioNode[] = [];
  constructor(public e: Engine, s: Sample, public o: Opt) {
    const c = e.ctx!, t = Math.max(e.now, o.when ?? 0); const src = (this.src = c.createBufferSource()); src.buffer = s.b; src.playbackRate.value = o.rate ?? 1; const g = (this.g = c.createGain()); const fi = o.fadeIn ?? (o.offset ? 0.004 : 0); if (fi) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.gain, t + fi); } else g.gain.setValueAtTime(o.gain, t);
    src.connect(g); this.nodes.push(src, g); let out: AudioNode = g;
    if (o.pos) { const d = o.pos.distanceTo(e.ear), lp = (this.lp = c.createBiquadFilter()); lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = Voice.air(d, o.ref ?? 5); const p = (this.pan = c.createPanner()); this.hrtf = !o.loop && d < 14 && e.hrtf < MAX_HRTF; if (this.hrtf) e.hrtf++; p.panningModel = this.hrtf ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = o.ref ?? 5; p.rolloffFactor = 1; p.maxDistance = 10000; this.place(o.pos); g.connect(lp); lp.connect(p); out = p; this.nodes.push(lp, p); }
    else if (o.pan) { const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p); out = p; this.nodes.push(p); }
    out.connect(o.bus); const wet = o.wet ?? 0; if (wet > 0) { const s2 = (this.send = c.createGain()); s2.gain.value = wet * (o.pos ? Math.min(2.2, 0.55 + 0.45 * (o.pos.distanceTo(e.ear) / (o.ref ?? 5))) : 1); out.connect(s2); s2.connect(o.bus === e.world ? e.worldSend : e.dry); this.nodes.push(s2); }
    if (o.loop) { src.loop = true; src.start(t, (o.offset ?? 0) % s.b.duration); } else { const left = s.b.duration - (o.offset ?? 0), d = Math.min(left, o.dur ?? left); if (o.dur !== undefined && d < left) { const rt = d / (o.rate ?? 1), f = Math.min(o.fadeOut ?? 0.12, rt * 0.3); g.gain.setValueAtTime(o.gain, Math.max(t + fi, t + rt - f)); g.gain.linearRampToValueAtTime(0, t + rt); } src.start(t, o.offset ?? 0, d); this.end = t + d / (o.rate ?? 1); }
    src.onended = () => this.kill(); e.voices.add(this);
  }
  /** distance dulls treble: scattering + air */ static air(d: number, ref: number) { return Math.max(900, Math.min(20000, 21000 / (1 + Math.pow(d / Math.max(24, ref * 2.6), 1.25)))); }
  place(p: THREE.Vector3) { const n = this.pan; if (!n) return; if (n.positionX) { n.positionX.value = p.x; n.positionY.value = p.y; n.positionZ.value = p.z; } else (n as any).setPosition(p.x, p.y, p.z); }
  level(v: number, tc = 0.12) { this.g.gain.setTargetAtTime(v, this.e.now, tc); }
  stop(f = 0.08) { if (this.dead) return; const t = this.e.now, p = this.g.gain; if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); } p.setTargetAtTime(0, t, f / 4); try { this.src.stop(t + f * 1.6); } catch { /* already ended */ } this.end = Math.min(this.end, t + f * 1.6); }
  kill() { if (this.dead) return; this.dead = true; this.src.onended = null; if (this.hrtf) this.e.hrtf--; for (const n of this.nodes) n.disconnect(); this.e.voices.delete(this); }
}
/** a looping sound in the world; gets a real voice only while it is among the loudest */
interface Loop { id: string; r: Recipe; pos: THREE.Vector3 | null; vol: number; rate: number; key: string; v: Voice | null; stopped: boolean; dop: number; ld: number; lt: number; next: number; loud: number; asked: boolean; start?: number }
interface Bed { l: Layer; vs: Voice[]; base: number; ph: number; asked: boolean; on: boolean; t0: number }

export class Engine implements AudioEngine {
  ctx: BaseAudioContext | null = null; lib: Library; voices = new Set<Voice>(); hrtf = 0; ear = new THREE.Vector3(); now = 0;
  world!: GainNode; worldSend!: GainNode; dry!: GainNode; sfx!: GainNode; uiBus!: GainNode; musicBus!: GainNode; private duck!: GainNode; private master!: GainNode; private conv: { c: ConvolverNode; g: GainNode } | null = null; private space = ''; private musicFx!: GainNode;
  private loops = new Set<Loop>(); private beds: Bed[] = []; private evs: { e: Event; t: number }[] = []; private amb: Ambience | null = null; private ambId: string | null = null; private env: EnvSpec | null = null; private energy = 0; private prog: { i: number; until: number; v: Voice | null; asked: boolean } | null = null; private vol = [0.8, 0.5]; private menu: MenuMusic | null = null; private wantMenu = false; private menuTrack = false; private menuVoices = new Set<Voice>(); private shots = 0; private wind: Voice | null = null; private foot = 0; private lastVar = new Map<string, number>(); /** when each tune began: it starts at its beginning, and runs on while nobody hears it */ private began = new Map<string, number>(); private lastHear = 0; private quiet = false; private timer = 0; private lastUi = new Map<string, number>(); private updT = 0; private fwd = new THREE.Vector3(); private upv = new THREE.Vector3(); private live: boolean;
  constructor(o: { ctx?: BaseAudioContext; sync?: boolean } = {}) {
    this.lib = new Library(o.sync); this.live = !o.ctx; if (o.ctx) { this.ctx = o.ctx; this.graph(); return; }
    const go = () => { this.unlock(); if (this.ctx && this.ctx.state === 'running') for (const n of ['pointerdown', 'keydown', 'touchend']) removeEventListener(n, go, true); }; for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, go, true);
    document.addEventListener('visibilitychange', () => { const c = this.ctx as AudioContext | null; if (!c) return; if (document.hidden) void c.suspend(); else if (!this.paused) void c.resume(); });
    for (const id of UI_IDS) for (let v = 0; v < UI_VAR; v++) this.lib.request(`ui:${id}#${v}`, 6); for (const k of SHUTTER_KINDS) for (let v = 0; v < SHUTTER_VARIANTS; v++) this.lib.request(`shutter:${k}#${v}`, 5); for (const s of SURFACES) for (let v = 0; v < STEP_VARIANTS; v++) this.lib.request(`step:${s}#${v}`, 3);
  }
  // ---------- graph ----------
  unlock() {
    if (!this.ctx) { const C = (window.AudioContext ?? (window as any).webkitAudioContext) as typeof AudioContext | undefined; if (!C) return; try { this.ctx = new C({ latencyHint: 'interactive' }); } catch { return; } this.graph(); if (this.wantMenu) this.music('menu'); this.timer = window.setInterval(() => { if (this.ctx!.state === 'running') this.pump(this.ctx!.currentTime); }, 80); }
    const c = this.ctx as AudioContext; if (c.state !== 'running' && !document.hidden && !this.paused) void c.resume?.();
  }
  private paused = false; private side: AudioContext | null = null;
  /** the whole context stops, so voices, loops and reverb tails carry on exactly where they were */
  setPaused(on: boolean) {
    if (on === this.paused) return; this.paused = on; const c = this.ctx as AudioContext | null; if (!c || !this.live) return; this.tick();
    if (on) { const g = this.master.gain; g.cancelScheduledValues(this.now); g.setTargetAtTime(0, this.now, 0.012); setTimeout(() => { if (this.paused) void c.suspend(); }, 70); return; }
    /* the place was left while paused: nothing of it may ring on */ if (this.ambId === null) for (const v of [...this.voices]) if (v.o.bus === this.world || v.o.bus === this.sfx) { try { v.src.stop(); } catch { /* not started */ } v.kill(); }
    this.lastHear = performance.now(); const go = () => { this.tick(); this.master.gain.cancelScheduledValues(this.now); this.setVolume(this.vol[0], this.vol[1]); }; if (document.hidden) go(); else void c.resume().then(go);
  }
  /** menu clicks while the world is frozen */
  private sideClick(key: string, gain: number, rate: number) { const s = this.lib.get(key); if (!s) return; try { const c = (this.side ??= new AudioContext()), g = c.createGain(), n = c.createBufferSource(); if (c.state !== 'running') void c.resume(); n.buffer = s.b; n.playbackRate.value = rate; g.gain.value = gain * Math.pow(this.vol[0] / 0.8, 2); n.connect(g); g.connect(c.destination); n.start(); } catch { /* sound is optional */ } }
  private graph() {
    const c = this.ctx!, G = (to: AudioNode | null, v = 1) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }; this.now = c.currentTime;
    // master -> glue/limiter (its built-in make-up gain undone) -> soft ceiling just under full scale
    const clip = c.createWaveShaper(), N = 4097, cv = new Float32Array(N); for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * 2 - 1, a = Math.abs(x); cv[i] = a < 0.8 ? x : Math.sign(x) * (0.8 + 0.16 * Math.tanh((a - 0.8) / 0.16)); } clip.curve = cv; clip.connect(c.destination);
    const lim = c.createDynamicsCompressor(), T = -5, R = 12; lim.threshold.value = T; lim.knee.value = 5; lim.ratio.value = R; lim.attack.value = 0.003; lim.release.value = 0.18; const mk = G(clip, Math.pow(db(T - T / R), 0.6)); lim.connect(mk); this.master = G(lim); this.duck = G(this.master); this.world = G(this.duck); this.sfx = G(this.master); this.uiBus = G(this.master); this.musicBus = G(this.master); this.dry = G(null); this.worldSend = G(null); this.musicFx = G(null, 0.5); this.setSpace(this.ambId ?? 'studio'); this.setVolume(this.vol[0], this.vol[1]);
  }
  /** swap the convolution reverb with a cross-fade */
  private setSpace(id: string, amount = 1) {
    if (!SPACES[id]) id = 'studio'; this.space = id; if (!this.ctx) return; this.lib.request(`ir:${id}:${this.ctx.sampleRate}`, 8, s => { if (!s || this.space !== id || !this.ctx) return; const c = this.ctx, t = this.now, old = this.conv, v = c.createConvolver(); v.normalize = false; v.buffer = s.b; const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(SPACES[id].wet * amount, t + 0.4); v.connect(g); g.connect(this.duck); this.worldSend.connect(v); this.dry.connect(v); this.musicFx.connect(v); this.conv = { c: v, g }; if (old) { old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0, t, 0.15); if (this.live) setTimeout(() => { this.worldSend.disconnect(old.c); this.dry.disconnect(old.c); this.musicFx.disconnect(old.c); old.c.disconnect(); old.g.disconnect(); }, 1200); } });
  }
  setVolume(master: number, music: number) { this.vol = [master, music]; if (!this.ctx) return; const t = this.now; this.master.gain.setTargetAtTime(Math.pow(Math.max(0, master) / 0.8, 2), t, 0.03); this.musicBus.gain.setTargetAtTime(Math.pow(Math.max(0, music) / 0.5, 1.4) * 0.8, t, 0.05); }
  // ---------- one-shots ----------
  private variant(id: string, n: number) { if (n < 2) return 0; const last = this.lastVar.get(id) ?? -1; let v = Math.floor(Math.random() * (last < 0 ? n : n - 1)); if (last >= 0 && v >= last) v++; this.lastVar.set(id, v); return v; }
  private tight(key: string, bus: GainNode, gain: number, o: { rate?: number; pan?: number; wet?: number } = {}) { if (!this.ctx) return; this.tick(); const s = this.lib.get(key); if (!s) { this.lib.request(key, 9); return; } new Voice(this, s, { bus, gain, ...o }); }
  private tick() { if (this.live && this.ctx) this.now = this.ctx.currentTime; }
  ui(id: (typeof UI_IDS)[number]) { this.tick(); if (!UI_IDS.includes(id)) return; if (this.paused) { if (id !== 'raise' && id !== 'lower') this.sideClick(`ui:${id}#${this.variant(id, UI_VAR)}`, id === 'hover' ? 0.7 : 0.9, 1); return; } const l = this.lastUi.get(id) ?? -1; if (this.now - l < (id === 'hover' ? 0.045 : 0.018)) return; this.lastUi.set(id, this.now); const still = id === 'focus' || id === 'success' || id === 'level' || id === 'error'; this.tight(`ui:${id}#${this.variant(id, UI_VAR)}`, this.uiBus, still ? 1 : db(rand(-1.5, 0.5)), { rate: still ? 1 : rand(0.97, 1.03) }); }
  shutter(kind: string, t: number) {
    if (!this.ctx) return; this.tick(); if (!(SHUTTER_KINDS as string[]).includes(kind)) kind = 'mirrorless'; const s = this.lib.get(`shutter:${kind}#${this.variant(kind, SHUTTER_VARIANTS)}`); if (!s?.cuts) { this.lib.request(`shutter:${kind}#0`, 9); return; }
    const [oe, ce, lag, gap] = s.cuts, n0 = this.now + 0.002, shut = n0 + lag + Math.min(Math.max(t, 0.0035), 60), rate = rand(0.985, 1.015), gain = db(rand(-0.9, 0.5)), base = { bus: this.sfx, rate, wet: 0.16 }; new Voice(this, s, { ...base, gain, when: n0, dur: oe }); new Voice(this, s, { ...base, gain, when: shut, offset: oe, dur: ce - oe, fadeIn: 0.0002 });
    this.wind?.stop(0.03); this.wind = null; if (s.b.duration - ce > 0.05) this.wind = new Voice(this, s, { ...base, gain: gain * 0.9, when: shut + gap + 0.1, offset: ce, fadeIn: 0.001 });
    const d = this.duck.gain; if (!this.quiet) { d.cancelScheduledValues(n0); d.setTargetAtTime(0.74, n0, 0.008); d.setTargetAtTime(1, n0 + 0.16, 0.12); }
  }
  step(surface: string, gain: number) { if (!(SURFACES as string[]).includes(surface)) surface = 'asphalt'; this.foot = 1 - this.foot; this.tight(`step:${surface}#${this.variant(surface, STEP_VARIANTS)}`, this.sfx, gain * db(rand(-2.5, 1)), { rate: rand(0.94, 1.06) * (gain > 0.9 ? 1.04 : 1), pan: this.foot ? 0.07 : -0.07, wet: 0.22 }); }
  // ---------- world sounds ----------
  play(id: string, pos?: THREE.Vector3, o: { volume?: number; loop?: boolean; rate?: number; start?: number } = {}): SoundHandle {
    const r = BANK[id]; if (!r) return { stop() {}, move() {} }; const vol = o.volume ?? 1, rate = o.rate ?? 1; if (!this.live || this.ctx) this.tick(); if (id === 'crowd-roar') this.energy = Math.max(this.energy, 1); else if (id === 'crowd-ooh') this.energy = Math.max(this.energy, 0.6);
    if (o.loop) { const l: Loop = { id, r, pos: pos ? pos.clone() : null, vol, rate, key: `${id}#${Math.floor(Math.random() * (r.variants ?? 1))}`, v: null, stopped: false, dop: 1, ld: -1, lt: 0, next: this.now + (r.kind === 'shot' ? rand(0.3, r.gap?.[0] ?? 2) : 0), loud: 0, asked: false }; this.loops.add(l); if (o.start !== undefined) { this.began.delete(l.key); l.start = o.start; } return { time: () => { const s = l.v && !l.v.dead && this.lib.recorded(l.key) ? l.v.src.buffer : null; if (!s) return null; this.tick(); return this.tuneAt(l.key, this.now) % s.duration; }, stop: () => { if (l.stopped) return; l.stopped = true; this.loops.delete(l); l.v?.stop(0.3); l.v = null; }, move: p => { if (l.pos) l.pos.copy(p); else l.pos = p.clone(); if (r.kind === 'loop') l.v?.place(p); } }; }
    let v: Voice | null = null, off = false; const at = pos?.clone(), t0 = this.now; if (this.ctx) this.fire(id, r, at, vol, rate, x => { if (off || (this.live && this.now - t0 > 0.3)) return false; v = x(); return true; }); return { stop: () => { off = true; v?.stop(0.12); }, move: p => { at?.copy(p); v?.place(p); } };
  }
  private fire(id: string, r: Recipe, pos: THREE.Vector3 | undefined, vol: number, rate: number, go: (make: () => Voice | null) => boolean, vs?: number[], when?: number, bus = this.world) {
    if (pos && pos.distanceTo(this.ear) > (r.far ?? Math.max(60, (r.ref ?? 5) * 25))) return; const n = r.variants ?? 1; let same = 0, first: Voice | null = null; for (const v of this.voices) if (v.o.id === id && !v.o.loop) { same++; first ??= v; } if (same >= (r.cap ?? 6)) first?.stop(0.05); if (this.voices.size > MAX_VOICES) return;
    let v = vs ? vs[Math.floor(Math.random() * vs.length)] : this.variant(id, n); if (!vs && this.lib.get(`${id}#${v}`) === undefined) { for (let k = 0; k < n; k++) if (this.lib.get(`${id}#${k}`)) { this.lib.request(`${id}#${v}`, 1); v = k; break; } } // prefer a variant that is ready
    this.lib.request(`${id}#${v}`, 7, s => { if (!s || !this.ctx) return; this.tick(); go(() => { const seg = r.kind === 'loop', len = r.len ?? 5, music = !!r.tune; return new Voice(this, s, { id, bus, gain: vol, rate: rate * (music ? 1 : rand(0.98, 1.02)), pos, ref: r.ref, wet: (r.wet ?? 1) * 0.5, when, offset: seg && !music ? rand(0, Math.max(0, s.b.duration - len - 0.1)) : 0, dur: seg ? len : undefined, fadeIn: seg ? 0.25 : 0, fadeOut: 1.2 }); }); });
  }
  // ---------- ambience ----------
  setAmbience(id: string | null, env?: EnvSpec) {
    this.tick(); for (const b of this.beds) b.vs.forEach(v => v.stop(0.8)); this.beds = []; this.evs = []; this.prog?.v?.stop(0.8); this.prog = null; this.amb = null; this.began.clear(); this.energy = 0; this.wind?.stop(0.05); this.wind = null;
    if (id === null) { this.ambId = null; for (const v of this.voices) if (v.o.bus === this.world && v.end > this.now + 0.4) v.stop(0.5); this.lib.forget(3); if (this.wantMenu) this.setSpace('studio'); return; }
    const a = AMBIENCE[id]; this.ambId = id; this.env = env ?? null; if (!a) { this.setSpace('street', 0.5); return; } this.amb = a; this.setSpace(id, 0.7 + 0.6 * Math.max(0, Math.min(1, env?.reverb ?? 0.5)));
    this.beds = a.layers.map(l => ({ l, vs: [], base: 0, ph: Math.random() * 99, asked: false, on: false, t0: this.now })); this.evs = a.events.map(e => ({ e, t: this.now + rand(1.5, 1.5 + e.every[1] * 0.7) })); if (a.programme) this.prog = { i: 0, until: Infinity, v: null, asked: false };
    a.preload.forEach((p, i) => { for (let v = 0; v < Math.min(3, BANK[p]?.variants ?? 1); v++) this.lib.request(`${p}#${v}`, 3 - (i * 0.1 + v)); });
  }
  private noise(x: number) { return Math.sin(x * 0.21) * 0.5 + Math.sin(x * 0.093 + 1.3) * 0.35 + Math.sin(x * 0.47 + 4) * 0.15; }
  private tuneBusy(tag?: string) { if (!tag) return false; for (const l of this.loops) if (l.r.tune === tag) return true; return false; }
  private pumpAmbience(t: number) {
    const a = this.amb; if (!a) return; const w = Math.max(0, Math.min(1, this.env?.wind ?? 0.3)), wet = Math.max(0, Math.min(1, this.env?.wetness ?? 0)); this.energy *= Math.exp(-0.2 / 3.2);
    for (const b of this.beds) {
      const l = b.l; let d = l.db + (l.sway ?? 0) * this.noise(t + b.ph) + (l.swell ?? 0) * this.energy, m = 1; if (l.by === 'wind') d += -7 + 11 * w; if (l.by === 'wetness') m = wet < 0.05 ? 0 : 0.45 + 0.65 * wet; if (this.tuneBusy(l.tune)) m = 0; if (l.cycle) { const [on, off, first] = l.cycle, u = t - b.t0 - first; m *= u < 0 ? 0 : (() => { const p = u % (on + off); return Math.max(0, Math.min(1, p / 5, (on - p) / 6)); })(); }
      const target = m * db(d); if (target <= 0.0005) { if (b.vs.length) { b.vs.forEach(v => v.stop(1.2)); b.vs = []; } continue; }
      if (!b.vs.length) { const s = this.lib.get(`${l.id}#0`); if (s === undefined) { if (!b.asked) { b.asked = true; this.lib.request(`${l.id}#0`, 7.5); } continue; } if (!s) continue; const D = s.b.duration, music = !!l.tune || !!l.cycle, o = music ? 0 : rand(0, D), mk = (off: number, pan: number, rate: number) => new Voice(this, s, { bus: this.world, gain: target * (l.wide ? 0.72 : 1), loop: true, offset: off, pan, rate, fadeIn: 1.6, wet: (l.wet ?? 0.25) }); b.vs = l.wide ? [mk(o, -0.85, l.rate ?? 1), mk(o + D * 0.47, 0.85, (l.rate ?? 1) * 0.991)] : [mk(o, l.pan ?? 0, l.rate ?? 1)]; b.base = t + 1.7; }
      else if (t > b.base) for (const v of b.vs) v.level(target * (l.wide ? 0.72 : 1), 0.5);
    }
    for (const x of this.evs) if (t + AHEAD >= x.t) {
      const e = x.e, r = BANK[e.id]; x.t = t + pickR(e.every); if (!r || (e.by === 'wetness' && Math.random() > wet) || this.tuneBusy(e.tune)) continue; if (e.kick) this.energy = Math.max(this.energy, e.kick); const az = rand(0, Math.PI * 2), d = pickR(e.dist), p = new THREE.Vector3(this.ear.x + Math.cos(az) * d, this.ear.y + (e.up ? pickR(e.up) - 1.6 : -0.6), this.ear.z + Math.sin(az) * d), n = e.burst ? Math.round(pickR(e.burst)) : 1, vs = [e.variants ? e.variants[Math.floor(Math.random() * e.variants.length)] : Math.floor(Math.random() * (r.variants ?? 1))], rate = e.rate ? pickR(e.rate) : 1, vol = db(pickR(e.db)); for (let i = 0; i < n; i++) this.fire(e.id, r, p, vol * (1 - i * 0.12), rate, mk => { if (this.amb === a) mk(); return true; }, vs, t + AHEAD * 0.5 + i * rand(3, 4.2));
    }
    const P = this.prog; if (P && a.programme) { const it = a.programme[P.i]; if (this.tuneBusy('party')) { P.v?.stop(2.5); P.v = null; P.until = Infinity; } else if (!P.v) { const s = this.lib.get(`${it.id}#0`); if (s === undefined) { if (!P.asked) { P.asked = true; this.lib.request(`${it.id}#0`, 7); } } else if (s) { P.v = new Voice(this, s, { bus: this.world, gain: db(it.db), loop: true, pan: 0.2, wet: 0.7, fadeIn: P.i ? 2.5 : 1.5 }); P.until = t + it.hold; P.asked = false; this.lib.request(`${a.programme[(P.i + 1) % a.programme.length].id}#0`, 1); } } else if (t > P.until) { P.v.stop(5); P.v = null; for (const b of it.bridge ?? []) { const p = this.ear.clone().add(new THREE.Vector3(rand(-12, 12), 0, -14)); this.fire(b, BANK[b], p, 0.7, 1, mk => { mk(); return true; }, [0]); } P.i = (P.i + 1) % a.programme.length; } }
  }
  private tuneAt(key: string, t: number, start = 0) { if (!this.began.has(key)) this.began.set(key, t - start); return t - this.began.get(key)!; }
  private pumpLoops(t: number) {
    const dt = t - this.updT; const live: Loop[] = []; for (const l of this.loops) {
      const d = l.pos ? l.pos.distanceTo(this.ear) : 0, ref = l.r.ref ?? 5; l.loud = l.r.db + 20 * Math.log10(Math.max(1e-4, l.vol) * (l.pos ? ref / Math.max(ref, d) : 1)); if (l.r.kind === 'shot') { if (t + AHEAD >= l.next) { l.next = t + pickR(l.r.gap ?? [4, 12]); if (l.loud > -66) this.fire(l.id, l.r, l.pos?.clone(), l.vol, l.rate, mk => { if (!l.stopped) l.v = mk(); return true; }); } continue; }
      if (l.pos && l.ld >= 0 && dt > 0.05) { let vr = (d - l.ld) / dt; if (Math.abs(vr) > 60) vr = 0; l.dop += (343 / (343 + vr) - l.dop) * 0.45; } l.ld = d; if (l.loud > -64) live.push(l); else if (l.v) { l.v.stop(0.4); l.v = null; }
    }
    live.sort((a, b) => b.loud + (b.v ? 3 : 0) - a.loud - (a.v ? 3 : 0)); const per = new Map<string, number>(); let n = 0; for (const l of live) {
      const k = per.get(l.id) ?? 0, ok = n < MAX_LOOPS && k < (l.r.cap ?? 4); if (!ok) { if (l.v) { l.v.stop(0.4); l.v = null; } continue; } n++; per.set(l.id, k + 1);
      if (!l.v) { const s = this.lib.get(l.key); if (s === undefined) { if (!l.asked) { l.asked = true; this.lib.request(l.key, 6.5); } continue; } if (!s) continue; l.v = new Voice(this, s, { id: l.id, bus: this.world, gain: l.vol, loop: true, rate: l.rate, pos: l.pos ?? undefined, ref: l.r.ref, wet: (l.r.wet ?? 1) * 0.45, offset: l.r.tune ? this.tuneAt(l.key, t, l.start) % s.b.duration : rand(0, s.b.duration), fadeIn: 0.5 }); }
      else if (l.pos) { const v = l.v; v.lp?.frequency.setTargetAtTime(Voice.air(l.ld, l.r.ref ?? 5), t, 0.15); v.send?.gain.setTargetAtTime((l.r.wet ?? 1) * 0.45 * Math.min(2.2, 0.55 + (0.45 * l.ld) / (l.r.ref ?? 5)), t, 0.2); if (!l.r.tune) v.src.playbackRate.setTargetAtTime(l.rate * l.dop, t, 0.12); }
    }
  }
  /** advance schedulers to time t (live: 80 ms timer) */
  pump(t: number) {
    this.now = t; if (!this.ctx) return; if (this.menu) this.menu.pump(t + 1.2); if (t - this.updT < 0.19) return; this.pumpLoops(t); this.pumpAmbience(t); this.updT = t; for (const v of this.voices) if (v.end < t - 1.5) { if (this.live) v.kill(); else { v.dead = true; if (v.hrtf) this.hrtf--; this.voices.delete(v); } }
    if (this.live) { const q = (this.ambId !== null || this.loops.size > 0) && performance.now() - this.lastHear > 1500; if (q !== this.quiet) { this.quiet = q; this.duck.gain.cancelScheduledValues(t); this.duck.gain.setTargetAtTime(q ? 0.22 : 1, t, q ? 0.35 : 0.15); } } // paused, reviewing: the world steps back
  }
  // ---------- music ----------
  music(id: 'menu' | null) {
    if (this.lib.recorded('menu#0')) return this.menuSong(id === 'menu');
    this.wantMenu = id === 'menu'; this.tick(); if (!this.ctx) { if (this.wantMenu) for (const k of MenuMusic.keys) this.lib.request(k, 4); return; } if (!this.wantMenu) { this.menu = null; for (const v of this.menuVoices) v.stop(1.6); this.menuVoices.clear(); return; } if (this.menu) return; if (!this.ambId) this.setSpace('studio');
    let left = MenuMusic.keys.length; const ready = () => { if (--left > 0 || !this.wantMenu || this.menu) return; this.tick(); this.menu = new MenuMusic(this.now + 0.25, (key, when, o) => { const s = this.lib.get(key); if (!s) { this.lib.request(key, 4); return; } const v = new Voice(this, s, { bus: this.musicBus, gain: o.gain, when, pan: o.pan, rate: o.rate, dur: o.dur && o.dur * (o.rate ?? 1) < s.b.duration ? o.dur * (o.rate ?? 1) : undefined, loop: false }); const f = this.musicFx; v.g.connect(f); this.menuVoices.add(v); for (const x of this.menuVoices) if (x.dead) this.menuVoices.delete(x); }); }; for (const k of MenuMusic.keys) this.lib.request(k, 4, ready);
  }
  private menuSong(on: boolean) {
    this.wantMenu = on; this.tick(); if (!on) { this.menuTrack = false; for (const v of this.menuVoices) v.stop(1.6); this.menuVoices.clear(); return; } if (this.menuTrack) return;
    this.menuTrack = !!this.ctx; this.lib.request('menu#0', 6, s => { if (!s) { this.menuTrack = false; if (this.wantMenu) this.music('menu'); /* unreadable: the generated piece */ return; } if (!this.ctx || !this.wantMenu || this.menuVoices.size) return; this.menuTrack = true; this.tick(); this.menuVoices.add(new Voice(this, s, { bus: this.musicBus, gain: 1, loop: true, fadeIn: 0.8 })); });
  }
  // ---------- listener ----------
  listener(cam: THREE.Camera, _dt: number) {
    if (!this.ctx) return; this.lastHear = this.live ? performance.now() : 0; const e = cam.matrixWorld.elements; this.ear.set(e[12], e[13], e[14]); const f = this.fwd.set(-e[8], -e[9], -e[10]).normalize(), u = this.upv.set(e[4], e[5], e[6]).normalize(), l = this.ctx.listener;
    if (l.positionX) { l.positionX.value = e[12]; l.positionY.value = e[13]; l.positionZ.value = e[14]; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z; } else { (l as any).setPosition(e[12], e[13], e[14]); (l as any).setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }
  /** numbers for tests and the debug overlay */ stats() { return { voices: this.voices.size, hrtf: this.hrtf, loops: this.loops.size, beds: this.beds.length, menu: this.menuVoices.size, cacheMB: +(this.lib.size / 1e6).toFixed(1), rendered: this.lib.rendered, state: (this.ctx as AudioContext | null)?.state ?? 'none' }; }
  dispose() { clearInterval(this.timer); for (const v of [...this.voices]) v.kill(); if (this.live) void (this.ctx as AudioContext | null)?.close(); }
}
