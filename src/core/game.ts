/** Orchestrates state, stage lifecycle, camera handling, shooting, progression. UI and audio only talk to this class + its events. */
import * as THREE from 'three';
import { Emitter, type GameState } from './events'; import { Input } from './input'; import { Player } from './player'; import { Colliders } from './colliders'; import { Rng } from './rng';
import { RenderPipeline, type OpticState } from './pipeline'; import { analysePixels, subjectHits } from './analyse';
import { APERTURES, ISOS, SHUTTERS, autoExpose, clampSettings, cropFactor, defaultSettings, fisheye, wbGains, WHITE_BALANCE, ev100, fmtShutter, noiseAmount, stepIn, widest } from './exposure';
import type { CameraBody, GearState, Lens, Mission, Photo, PhotoMeta, Quality, StageContext, StageDef, StageId, StageInstance, Subject, SubjectHit } from './types';
import { CAMERAS, cameraById } from '../data/cameras'; import { LENSES, lensById, lensFits } from '../data/lenses'; import { lookById, LOOKS } from '../data/looks';
import './patches'; import { scorePhoto } from '../learn/scoring'; import { STAGES } from '../stages'; import { Store } from './store'; import { createHero, type Hero } from '../kits/hero'; import type { AudioEngine } from '../audio/audio';

export const QUALITY: Record<Quality['level'], Quality> = {
  low: { level: 'low', pixelRatio: 0.75, shadowSize: 1024, ao: false, density: 0.45, captureSamples: 20, captureHeight: 720, realtimeDof: true },
  medium: { level: 'medium', pixelRatio: 1, shadowSize: 2048, ao: true, density: 0.75, captureSamples: 36, captureHeight: 1000, realtimeDof: true },
  high: { level: 'high', pixelRatio: Math.min(1.35, devicePixelRatio || 1), shadowSize: 3072, ao: true, density: 1, captureSamples: 56, captureHeight: 1200, realtimeDof: true },
  ultra: { level: 'ultra', pixelRatio: Math.min(2, devicePixelRatio || 1), shadowSize: 4096, ao: true, density: 1.35, captureSamples: 96, captureHeight: 1600, realtimeDof: true },
};
export const LEVELS = ['Tourist', 'Hobbyist', 'Enthusiast', 'Assistant', 'Freelancer', 'Staff photographer', 'Specialist', 'Editor’s pick', 'Award winner', 'Master'];
export const levelFor = (xp: number) => Math.min(LEVELS.length - 1, Math.floor(Math.sqrt(xp / 220)));

export class Game extends Emitter {
  state: GameState = 'title'; input: Input; player = new Player(); pipeline: RenderPipeline; renderer: THREE.WebGLRenderer; quality: Quality; store = new Store(); audio: AudioEngine | null = null;
  gear: GearState; stageDef: StageDef | null = null; stage: StageInstance | null = null; scene: THREE.Scene | null = null; colliders = new Colliders(); subjects: Subject[] = []; hero: Hero | null = null; time = 0;
  /** live data for the viewfinder HUD */ view = { meter: 0, sceneEV: 12, focusOk: false, focusLabel: '', afX: 0.5, afY: 0.5, frame: 0.86, hits: [] as SubjectHit[], shotsLeft: 0, busy: false, breath: 1, tilt: 0, probe: 10, /** half-press (Shift while aiming): locks AF-S focus so the player can recompose */ half: false, /** id of the subject focus is locked on */ lock: '' };
  sessionPhotos: Photo[] = []; activeMission: Mission | null = null; hintLevel: Record<string, number> = {}; paused = false; /** when set, dt is multiplied (tests/slow-mo assist) */ timeScale = 1; private updaters: ((dt: number, t: number) => void)[] = []; private last = 0; private buffer = 0; private shotTimer = 0; private hitTimer = 0; private capturing = false; private eyeGain = 1; private raf = 0; private stamp = 0;
  optic: OpticState;
  constructor(public canvas: HTMLCanvasElement) {
    super(); this.quality = { ...QUALITY[this.store.data.settings.quality] }; const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false })); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.info.autoReset = false;
    this.pipeline = new RenderPipeline(r, this.quality); this.input = new Input(canvas); this.input.onLockLost = () => { if (this.state !== 'playing' || performance.now() - this.escAt < 350) return; if (this.player.aiming) this.lowerCamera(); else this.setState('paused'); };
    const s = this.store.data; const body = cameraById(s.bodyId) ?? CAMERAS[0]; const lens = lensById(s.lensId) ?? LENSES[0]; this.gear = { body, lens, settings: { ...defaultSettings(), ...s.camera } }; this.applyGear();
    this.optic = { active: false, focal: 50, fNumber: 2.8, sensorH: 24, focusDistance: 5, blades: 9, distortion: 0, vignette: 0.2, ca: 0, swirl: 0, sharp: 1, flare: 0.2, exposure: 1, noise: 0, look: LOOKS[0], peaking: false, zebra: false, frame: 0.86, aspect: 1.5 };
    this.player.onStep = () => this.audio?.step(this.stage?.surface?.(this.player.position.x, this.player.position.z) ?? 'asphalt', this.player.crouch ? 0.3 : this.player.speed > 3 ? 1 : 0.6); addEventListener('resize', () => this.resize()); this.resize();
  }
  start() { const loop = (t: number) => { this.raf = requestAnimationFrame(loop); const dt = Math.min(0.05, (t - this.last) / 1000 || 0.016); const raw = t - this.last; this.last = t; if (!(window as any).__manual) { this.tick(dt); this.autoResolution(raw); } }; this.raf = requestAnimationFrame(loop); }
  /** keeps play smooth: lowers the live render resolution (never the photo) when frames run long for ~1.5 s, and carefully raises it again after a calm spell */
  private slowMs = 0; private slowN = 0; resScale = 1; /** calm windows before sharpening again; doubles whenever that proves too much */ private patience = 4; private calm = 0; private raised = false;
  private autoResolution(ms: number) {
    if (this.state !== 'playing' || this.capturing || ms > 250 || ms <= 0) return; this.slowMs += ms; if (++this.slowN < 80 && !(this.slowN >= 24 && this.slowMs / this.slowN > 25)) return; const avg = this.slowMs / this.slowN; this.slowMs = this.slowN = 0;
    if (avg > 21.5) { this.calm = 0; if (this.raised) { this.patience = Math.min(48, this.patience * 2); this.raised = false; } if (this.resScale > 0.56) { this.resScale = Math.max(0.55, this.resScale * (avg > 32 ? 0.78 : 0.88)); this.applyResScale(); } }
    else if (avg < 17.6 && this.resScale < 1) { if (++this.calm >= this.patience) { this.calm = 0; this.raised = true; this.resScale = Math.min(1, this.resScale / 0.88); this.applyResScale(); } } else { this.calm = 0; if (avg < 17.6) this.raised = false; }
  }
  private applyResScale() { this.quality.pixelRatio = QUALITY[this.quality.level].pixelRatio * this.resScale; this.resize(); }
  resize() { this.pipeline.setSize(innerWidth, innerHeight); }
  setQuality(l: Quality['level']) { Object.assign(this.quality, QUALITY[l]); this.resScale = 1; this.store.data.settings.quality = l; this.store.save(); this.resize(); this.emit('settings', undefined); }
  setState(to: GameState) { const from = this.state; if (from === to) return; this.state = to; this.input.enabled = to === 'playing'; if (to !== 'playing') { this.input.clear(); this.input.unlock(); this.toggleAim = this.rWas = false; this.setAim(false); } this.audio?.setPaused(!!this.stage && to !== 'playing' && to !== 'loading' && to !== 'stages' && to !== 'title'); this.emit('state', { from, to }); }
  resume() { if (this.stage) { this.setState('playing'); this.input.lock(); } }
  // ---------- gear ----------
  setBody(b: CameraBody) { this.gear.body = b; if (b.fixedLens) this.gear.lens = lensById(b.fixedLens) ?? this.gear.lens; else if (!lensFits(this.gear.lens, b)) this.gear.lens = LENSES.find(l => lensFits(l, b) && l.cls === 'standard') ?? LENSES.find(l => lensFits(l, b))!; this.applyGear(); }
  setLens(l: Lens) { if (!lensFits(l, this.gear.body)) return false; this.gear.lens = l; this.gear.settings.focal = Math.sqrt(l.fMin * l.fMax); this.applyGear(); return true; }
  applyGear() { clampSettings(this.gear); const g = this.gear; this.player.weight = g.body.weight + g.lens.weight; this.buffer = g.body.buffer; const d = this.store?.data; if (d) { d.bodyId = g.body.id; d.lensId = g.lens.id; d.camera = { ...g.settings }; this.store.save(); } this.emit('gear', undefined); }
  setSetting<K extends keyof GearState['settings']>(k: K, v: GearState['settings'][K]) { this.gear.settings[k] = v; clampSettings(this.gear); this.emit('gear', undefined); }
  adjust(what: 'aperture' | 'shutter' | 'iso' | 'ev' | 'focal' | 'focus', d: number) {
    const { body: b, lens: l, settings: s } = this.gear;
    if (what === 'aperture') { if (s.mode === 'S' || s.mode === 'AUTO' || s.mode === 'P') s.mode = b.modes.includes('A') ? 'A' : s.mode; s.aperture = stepIn(APERTURES, s.aperture, d, widest(l, s.focal), l.apMin); }
    if (what === 'shutter') { if (s.mode === 'A' || s.mode === 'AUTO' || s.mode === 'P') s.mode = b.modes.includes('S') ? 'S' : s.mode; s.shutter = stepIn(SHUTTERS, s.shutter, d, b.shutterMax, b.shutterMin); }
    if (what === 'iso') { if (b.film) { this.emit('toast', { msg: 'Film speed is fixed until you change the roll', kind: 'warn' }); return; } s.autoIso = false; s.iso = stepIn(ISOS, s.iso, d, b.isoMin, b.isoMax); }
    if (what === 'ev') s.ev = Math.max(-5, Math.min(5, Math.round((s.ev + d / 3) * 3) / 3)); if (what === 'focal') s.focal *= Math.pow(1.06, d); if (what === 'focus') { s.focusMode = 'MF'; s.focusDistance = Math.min(500, s.focusDistance * Math.pow(1.06, d)); }
    clampSettings(this.gear); this.audio?.ui('dial'); this.emit('gear', undefined);
  }
  cycleWb() { if (this.gear.body.film) { this.emit('toast', { msg: 'Film has its colour balance built in', kind: 'warn' }); return; } const k = this.gear.settings.wb ?? 5500, n = WHITE_BALANCE[(WHITE_BALANCE.findIndex(w => w.k === k) + 1) % WHITE_BALANCE.length]; this.setSetting('wb', n.k); this.audio?.ui('dial'); this.emit('toast', { msg: `White balance: ${n.name}, ${n.k} K` }); }
  // ---------- stage ----------
  async loadStage(id: StageId) {
    const entry = STAGES.find(s => s.id === id)!; this.setState('loading'); this.unloadStage(); this.resScale = 1; this.applyResScale(); this.emit('loading', { p: 0.02, label: 'Packing the bag' }); const def = await entry.load(); this.stageDef = def;
    const scene = new THREE.Scene(); this.scene = scene; this.colliders = new Colliders(); this.subjects = []; this.updaters = []; this.time = 0; const loops: { stop(): void }[] = []; this.stageLoops = loops;
    const ctx: StageContext = { scene, renderer: this.renderer, camera: this.pipeline.camera, rng: new Rng(id), colliders: this.colliders, quality: this.quality, addSubject: s => this.subjects.push(s), onUpdate: f => this.updaters.push(f), player: this.player,
      progress: async (p, label) => { this.emit('loading', { p: 0.05 + p * 0.85, label }); await new Promise(r => setTimeout(r, 0)); }, sound: (sid, pos, o) => { const h = this.audio?.play(sid, pos, o) ?? { stop() {}, move() {} }; if (o?.loop) loops.push(h); return h; }, toast: msg => this.emit('toast', { msg }) };
    this.stage = await def.build(ctx); this.hero = createHero(this.gear); scene.add(this.hero.root); const sp = this.stage.spawn; this.player.teleport(sp.x, sp.z, sp.yaw, 0, this.stage); this.player.crouch = false;
    this.emit('loading', { p: 0.93, label: 'Compiling light' }); await new Promise(r => setTimeout(r, 0)); this.stage.update(0.016, 0); this.pipeline.setScene(scene); try { await this.renderer.compileAsync(scene, this.pipeline.camera); } catch { /* compiled lazily */ } this.warm(scene); for (let i = 0; i < 3; i++) this.step(0.016); this.calibrate();
    const done = this.store.data.missions; this.activeMission = def.missions.find(m => !done[m.id]) ?? def.missions[0] ?? null; this.audio?.setAmbience(this.stage.env.ambience, this.stage.env); this.emit('loading', { p: 1, label: 'Ready' }); this.setState('playing'); return this.stage;
  }
  private stageLoops: { stop(): void }[] = [];
  /** times a few frames from the spawn point and starts at a resolution this computer can hold */
  private calibrate() {
    const gl = this.renderer.getContext(), px = new Uint8Array(4), t: number[] = [], sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); this.slowMs = this.slowN = this.calm = 0; this.raised = false; this.patience = 10; sync();
    for (let i = 0; i < 7; i++) { this.step(0.008); const a = performance.now(); sync(); t.push(performance.now() - a); } const ms = t.sort((a, b) => a - b)[3]; if (ms > 19) { this.resScale = Math.max(0.6, Math.min(1, Math.sqrt(11 / (ms - 7)))); this.applyResScale(); this.step(0.008); }
  }
  /** draws everything once behind the loading screen, so that nothing has to be uploaded or measured the first time the player turns towards it */
  private warm(scene: THREE.Scene) {
    const shown: THREE.Object3D[] = [], culled: THREE.Object3D[] = []; const lit = (o: THREE.Object3D) => { let l = false; o.traverse(x => { if ((x as THREE.Light).isLight) l = true; }); return l; };
    const walk = (o: any) => { const v = o.geometry?.attributes?.position; if (v?.count && Number.isNaN(v.getX(0))) return; /* an effect with no shape yet */ if (!o.visible) { if (lit(o)) return; o.visible = true; shown.push(o); } if (o.isMesh || o.isPoints || o.isLine) { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); if (o.boundingSphere === null && o.computeBoundingSphere) o.computeBoundingSphere(); else if (o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); } } for (const c of o.children) walk(c); };
    walk(scene); const r = this.renderer, rt = new THREE.WebGLRenderTarget(32, 18, { type: THREE.HalfFloatType }), keep = r.getRenderTarget(); try { r.setRenderTarget(rt); r.render(scene, this.pipeline.camera); } finally { r.setRenderTarget(keep); rt.dispose(); for (const o of shown) o.visible = false; for (const o of culled) o.frustumCulled = true; }
  }
  unloadStage() { this.stageLoops.forEach(l => l.stop()); this.stageLoops = []; this.stage?.dispose?.(); this.audio?.setAmbience(null); if (this.scene) { this.pipeline.setScene(null); this.scene.traverse((o: any) => { o.geometry?.dispose?.(); o.skeleton?.dispose?.(); o.shadow?.dispose?.(); if (o.isInstancedMesh || o.isBatchedMesh && o._matricesTexture) o.dispose(); /* bone, shadow and instance textures */ const m = o.material; for (const x of Array.isArray(m) ? m : m ? [m] : []) { if (x.userData?.shared) continue; for (const k in x) if (x[k]?.isTexture && !x[k].userData?.shared) x[k].dispose(); x.dispose(); } }); } this.scene = null; this.stage = null; this.hero = null; this.subjects = []; this.updaters = []; }
  leaveStage() { this.unloadStage(); this.setState('stages'); }
  /** advances the world only (used by the exposure) */
  worldStep(dt: number) { this.time += dt; this.stage?.update(dt, this.time); for (const f of this.updaters) f(dt, this.time); }
  setAim(on: boolean) { if (this.player.aiming === on) return; this.player.aiming = on; this.audio?.ui(on ? 'raise' : 'lower'); this.emit('aim', on); }
  // ---------- frame ----------
  tick(dt: number) {
    if (!this.stage || !this.scene || this.capturing) return; const live = this.state === 'playing';
    if (live) { this.controls(dt); this.step(dt * this.timeScale); } else if (this.state === 'paused' || this.state === 'review' || this.state === 'settings' || this.state === 'academy') { return; }
    this.input.endFrame();
  }
  step(dt: number) {
    if (!this.stage) return; const p = this.player, g = this.gear, s = g.settings; const [sw, sh] = this.sensor(); const vf = this.fovV(s.focal, sh); const fovView = 2 * Math.atan(Math.tan(vf / 2) * fisheye(g.lens.cls, s.focal, sw, sh).wide / this.view.frame) * 57.29578;
    this.worldStep(dt); this.followLock(dt); p.update(dt, this.input, this.stage, this.colliders, this.pipeline.camera, fovView, 62); this.hero?.update(dt, p, g);
    this.renderer.info.reset(); const real = p.aimBlend > 0.6 && p.aiming; const view = this.view; view.sceneEV = this.meter(); view.tilt = p.tilt; view.breath = p.breath; view.probe = this.pipeline.probeDistance;
    if (real) { autoExpose(g, view.sceneEV, view.hits.some(h => (h.kind === 'person' || h.kind === 'animal') && h.coverage > 0.004 && h.occlusion < 0.6)); this.autofocus(dt); } view.meter = -(ev100(s.aperture, s.shutter, s.iso) - view.sceneEV);
    const o = this.optic; this.fillOptic(o, sh, sw / sh); o.active = real; const wysiwyg = g.body.finder === 'evf' || g.body.finder === 'screen'; const settle = Math.pow(2, this.stage.env.ev100 - view.sceneEV); this.eyeGain += (Math.pow(settle, 0.55) - this.eyeGain) * Math.min(1, dt * 2.2); const camGain = Math.pow(2, this.stage.env.ev100 - ev100(s.aperture, s.shutter, s.iso)); o.exposure = real ? (wysiwyg ? camGain : settle) : this.eyeGain; if (!wysiwyg) o.noise = 0; if (!real) { o.look = LOOKS[0]; o.noise = 0; }
    let ak = 1; if (o.fish) { const A = sw / sh, r1 = Math.max(1e-4, Math.hypot((view.afX - 0.5) * 2 * A, (view.afY - 0.5) * 2) / Math.hypot(A, 1)); ak = Math.tan(r1 * o.fish) / (r1 * Math.tan(o.fish)); } this.pipeline.setProbe(0.5 + (view.afX - 0.5) * ak * view.frame * (sw / sh) / this.pipeline.camera.aspect, 0.5 - (view.afY - 0.5) * ak * view.frame); this.pipeline.render(o, dt); this.emit('frame', undefined);
    if (real && (this.hitTimer -= dt) <= 0) { this.hitTimer = 0.12; view.hits = this.hits(false); } else if (!real) view.hits = []; this.audio?.listener(this.pipeline.camera, dt); this.store.data.stats.distance += p.speed * dt;
  }
  /** sensor dims for the current orientation */ sensor(): [number, number] { const b = this.gear.body; return this.gear.settings.orientation === 'portrait' ? [b.sensorH, b.sensorW] : [b.sensorW, b.sensorH]; }
  fovV(f: number, h: number) { return 2 * Math.atan(h / 2 / f); }
  private meter() { const L = this.pipeline.meterLuma / 0.18; return this.stage!.env.ev100 + Math.max(-4, Math.min(4, Math.log2(Math.max(L, 1e-4)) * 0.62)); }
  private fillOptic(o: OpticState, sensorH: number, aspect: number) { const { body: b, lens: l, settings: s } = this.gear; o.focal = s.focal; o.fNumber = s.aperture; o.sensorH = sensorH; o.focusDistance = s.focusDistance; o.blades = s.aperture <= widest(l, s.focal) * 1.12 ? 0 : l.blades; o.distortion = l.distortion; o.vignette = l.vignette * Math.max(0.25, 1 - Math.log2(s.aperture / widest(l, s.focal)) * 0.4); o.ca = l.ca; o.swirl = l.swirl; o.sharp = l.sharp; o.flare = l.flare; o.noise = noiseAmount(b, s.iso); o.look = lookById(s.look); o.peaking = s.peaking && s.focusMode === 'MF'; o.zebra = false; const fe = fisheye(l.cls, s.focal, sensorH * aspect, sensorH); o.fish = fe.theta; o.wb = wbGains(s.wb); o.wide = fe.wide; o.frame = this.view.frame; o.aspect = aspect; }
  private halfAt = -1e9; private lostT = 0; private fol = { id: '', yaw: 0, pitch: 0, vy: 0, vp: 0 }; private fp = new THREE.Vector3(); private mfAt = -1e9;
  releaseLock() { this.view.lock = ''; this.fol.id = ''; }
  /** locks on the person or animal nearest the focus point; focus (and, with help on, the view) then follows them */
  lockFocus(): boolean {
    const v = this.view, s = this.gear.settings; if (s.focusMode === 'MF') { if (this.gear.body.af !== 'none') this.setSetting('focusMode', 'AF-C'); if (s.focusMode === 'MF') { const n = performance.now(); if (n - this.mfAt > 8000) { this.mfAt = n; this.emit('toast', { msg: 'This camera or lens focuses by hand. Hold R and scroll, or press G for one with autofocus.' }); } return false; } }
    v.hits = this.hits(false); let best: SubjectHit | null = null, bd = 0.26; const asp = this.sensor()[0] / this.sensor()[1];
    for (const h of v.hits) { if (h.occlusion > 0.6 || h.kind === 'landmark') continue; const live = (h.kind === 'person' || h.kind === 'animal') && h.lookX !== undefined; const dx = Math.max(0, h.x - v.afX, v.afX - h.x - h.w), dy = Math.max(0, h.y - v.afY, v.afY - h.y - h.h) / asp, d = Math.hypot(dx, dy); if (!live && d > 0) continue; const k = d + Math.hypot(h.x + h.w / 2 - v.afX, (h.y + h.h / 2 - v.afY) / asp) * 0.12 + (live ? 0 : 0.2); if (k < bd) { bd = k; best = h; } }
    if (!best) return false; v.lock = best.id; v.focusLabel = best.label; v.focusOk = false; this.lostT = 0; this.fol.id = ''; this.audio?.ui('focus'); return true;
  }
  private lockPoint() { const t = this.view.lock ? this.subjects.find(q => q.id === this.view.lock) : undefined; if (!t || t.visible?.() === false) return null; return t.focus(this.fp); }
  /** turns the view with the locked subject, so the player only has to frame */
  private followLock(dt: number) {
    const f = this.fol, p = this.player, v = this.view; if (!v.lock) return; const q = p.aiming ? this.lockPoint() : null; if (!q) { this.releaseLock(); return; } if (this.store.data.settings.assist === 'off' || dt <= 0) return;
    const dx = q.x - p.position.x, dz = q.z - p.position.z, dy = q.y - p.position.y - p.eye, yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz)); if (f.id !== v.lock) { f.id = v.lock; f.vy = f.vp = 0; f.yaw = yaw; f.pitch = pitch; return; }
    const wy = Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) / dt, wp = (pitch - f.pitch) / dt; f.yaw = yaw; f.pitch = pitch; const lim = (x: number) => Math.max(-3, Math.min(3, x)); f.vy += (lim(wy) - f.vy) * (1 - Math.exp(-dt * 9)); f.vp += (lim(wp) - f.vp) * (1 - Math.exp(-dt * 5)); p.yaw += f.vy * dt; p.pitch = Math.max(-1.45, Math.min(1.45, p.pitch + f.vp * dt));
  }
  private autofocus(dt: number) {
    const { body: b, lens: l, settings: s } = this.gear, v = this.view;
    if (v.lock && s.focusMode === 'MF') this.releaseLock();
    if (v.lock) {
      const q = this.lockPoint(), hit = v.hits.find(h => h.id === v.lock); if (hit && hit.occlusion < 0.75) this.lostT = 0; else this.lostT += dt;
      if (!q || this.lostT > 2.5) { const n = v.focusLabel; this.releaseLock(); if (n) this.emit('toast', { msg: `Lost ${n}. Press Shift to lock again.` }); }
      else { const c = this.pipeline.camera, want = Math.max(l.minFocus, q.clone().sub(c.position).dot(c.getWorldDirection(new THREE.Vector3()))), k = 1 - Math.exp(-dt * (6 + b.afSpeed * 26)); s.focusDistance = 1 / (1 / s.focusDistance + (1 / want - 1 / s.focusDistance) * k); v.focusOk = Math.abs(1 - s.focusDistance / want) < 0.04; if (hit) v.focusLabel = hit.label; return; }
    } if (s.focusMode === 'MF') { v.focusOk = Math.abs(1 - s.focusDistance / v.probe) < 0.04; v.focusLabel = 'MF'; return; } const half = v.half; if (s.focusMode === 'AF-S' && half && v.focusOk) return;
    let want = v.probe; v.focusLabel = ''; let best: SubjectHit | null = null, bd = 1e9; const tracks = b.af === 'eye-tracking';
    for (const h of v.hits) { if (h.occlusion > 0.5 || h.kind === 'landmark') continue; const eye = tracks && (h.kind === 'person' || h.kind === 'animal') && h.lookX !== undefined; /* flocks and crowds have no face to track */ if (!eye && Math.abs(h.distance - v.probe) > Math.max(0.6, h.distance * 0.12)) continue; const reach = eye ? 0.22 : 0.07; const dx = Math.max(0, Math.abs(h.focusX - v.afX) - (eye ? h.w * 0.5 : 0)), dy = Math.max(0, Math.abs(h.focusY - v.afY) - (eye ? h.h * 0.5 : 0)); const d = Math.hypot(dx, dy); const inside = v.afX > h.x && v.afX < h.x + h.w && v.afY > h.y && v.afY < h.y + h.h; if ((d < reach || inside) && (eye || inside)) { const k = d + h.distance * 0.002 - h.coverage * 0.2 - (eye ? 0.25 : 0); if (k < bd) { bd = k; best = h; } } }
    if (best && (tracks || Math.abs(best.distance - v.probe) < Math.max(1, best.distance * 0.12))) { want = best.distance; v.focusLabel = best.label; }
    want = Math.max(l.minFocus, Math.min(600, want)); const k = 1 - Math.exp(-dt * (3 + b.afSpeed * 26)); s.focusDistance = 1 / (1 / s.focusDistance + (1 / want - 1 / s.focusDistance) * k); const ok = Math.abs(1 - s.focusDistance / want) < 0.03; if (ok && !v.focusOk) { this.emit('focus', { ok, distance: want, x: best?.focusX ?? v.afX, y: best?.focusY ?? v.afY }); if (half) this.audio?.ui('focus'); } v.focusOk = ok;
  }
  private hits(photo: boolean) { const { settings: s } = this.gear; const [sw, sh] = this.sensor(); const c = new THREE.PerspectiveCamera(this.fovV(s.focal, sh) * 57.29578, sw / sh, 0.05, 3000); c.position.copy(this.pipeline.camera.position); c.quaternion.copy(this.pipeline.camera.quaternion); c.updateProjectionMatrix(); return subjectHits(this.subjects, c, this.colliders, { focal: s.focal, fNumber: s.aperture, sensorH: sh, focusDistance: s.focusDistance, shutter: s.shutter, panVel: this.player.panVel, fish: fisheye(this.gear.lens.cls, s.focal, sw, sh).theta }); }
  private controls(dt: number) {
    const i = this.input, s = this.gear.settings, v = this.view; if (i.pressed('KeyF')) { if (this.player.aiming) this.lowerCamera(); else this.toggleAim = true; }
    /* right button: hold to look, tap to keep the camera up, press again to lower it */ if (i.mouseR && !this.rWas) { this.rWas = true; this.rAt = performance.now(); if (this.toggleAim) this.lowerCamera(); } else if (!i.mouseR && this.rWas) { this.rWas = false; if (!this.rSkip && performance.now() - this.rAt < 260) this.toggleAim = true; this.rSkip = false; }
    if (i.pressed('Escape') && (this.player.aiming || performance.now() - this.escAt < 350)) { if (this.player.aiming) this.lowerCamera(); i.eat('Escape'); } const want = (i.mouseR && !this.rSkip) || this.toggleAim; this.setAim(want); const w = i.takeWheel(); if (i.pressed('KeyV')) this.player.firstPerson = !this.player.firstPerson;
    if (this.player.aiming) { const hp = i.down('ShiftLeft') || i.down('ShiftRight') || i.pressed('ShiftLeft') || i.pressed('ShiftRight') /* a tap can start and end between two frames */; if (hp && !v.half) { this.halfAt = performance.now(); if (v.lock) { this.releaseLock(); this.halfAt = -1e9; } else if (!this.lockFocus() && v.focusOk) this.audio?.ui('focus'); } else if (!hp && v.half && v.lock && performance.now() - this.halfAt > 320) this.releaseLock(); /* tap keeps the lock, hold releases it */ v.half = hp;
      if (w) { if (s.focusMode === 'MF' && !i.down('AltLeft') && (this.gear.lens.fMin === this.gear.lens.fMax || i.down('KeyR'))) this.adjust('focus', -w); else if (i.down('KeyR')) this.adjust('focus', -w); else this.zoom(-w * 1.5); }
      const z = i.axis('Minus', 'Equal', 'NumpadSubtract', 'NumpadAdd'); if (z) this.zoom(z * dt * 16);
      const st = (k: string, a: Parameters<Game['adjust']>[0], d: number) => { if (i.pressed(k)) this.adjust(a, d); }; st('KeyQ', 'aperture', -1); st('KeyE', 'aperture', 1); st('KeyZ', 'shutter', -1); st('KeyX', 'shutter', 1); st('KeyT', 'iso', -1); st('KeyY', 'iso', 1); st('Comma', 'ev', -1); st('Period', 'ev', 1);
      if (i.pressed('KeyM')) { const m = this.gear.body.modes; this.setSetting('mode', m[(m.indexOf(s.mode) + 1) % m.length]); } if (i.pressed('KeyN') && this.gear.body.af !== 'none') { const m = ['AF-S', 'AF-C', 'MF'] as const; this.setSetting('focusMode', m[(m.indexOf(s.focusMode) + 1) % 3]); } if (i.pressed('KeyO')) this.setSetting('orientation', s.orientation === 'landscape' ? 'portrait' : 'landscape'); if (i.pressed('KeyB')) this.setSetting('burst', !s.burst); if (i.pressed('KeyL')) this.setSetting('flash', !s.flash); if (i.pressed('KeyI')) { this.setSetting('autoIso', !s.autoIso); }
      if (i.pressed('KeyU')) this.cycleWb();
      if (i.pressed('KeyK') && !this.gear.body.film) { const k = LOOKS.findIndex(l => l.id === s.look); this.setSetting('look', LOOKS[(k + 1) % LOOKS.length].id); this.emit('toast', { msg: LOOKS[(k + 1) % LOOKS.length].name }); }
      const af = 0.6 * dt; if (i.down('Numpad4')) v.afX = Math.max(0.1, v.afX - af); if (i.down('Numpad6')) v.afX = Math.min(0.9, v.afX + af); if (i.down('Numpad8')) v.afY = Math.max(0.1, v.afY - af); if (i.down('Numpad2')) v.afY = Math.min(0.9, v.afY + af); if (i.down('Numpad5')) v.afX = v.afY = 0.5;
      this.shotTimer -= dt; this.buffer = Math.min(this.gear.body.buffer, this.buffer + dt * 1.5); v.shotsLeft = Math.floor(this.buffer); const trig = i.clicked() || i.pressed('Enter'); if ((trig || s.burst && i.mouseL) && this.shotTimer <= 0) { if (this.buffer < 1) { if (trig) this.emit('toast', { msg: 'Buffer full. Give the camera a second.', kind: 'warn' }); } else { this.shotTimer = 1 / this.gear.body.fps; this.buffer--; void this.shoot(); } }
    } else if (i.clicked()) { this.toggleAim = true; }
    if (i.pressed('KeyH') || i.pressed('Slash')) this.requestHelp(); for (const k of ['Tab', 'KeyG', 'KeyP', 'KeyJ', 'Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6']) if (i.pressed(k)) this.emit('key', k);
  }
  private primeAt = -1e9;
  /** turns the zoom ring; a prime lens explains itself */
  private zoom(d: number) { const l = this.gear.lens; if (l.fMin !== l.fMax) { this.adjust('focal', d); return; } const n = performance.now(); if (n - this.primeAt > 6000) { this.primeAt = n; this.emit('toast', { msg: `This lens is always ${l.fMin} mm. Walk closer or further, or press G for a zoom lens.` }); } }
  toggleAim = false; private rWas = false; private rSkip = false; private rAt = 0; private escAt = -1e9;
  /** back to walking, however the camera was raised */
  lowerCamera() { this.toggleAim = false; this.rSkip = this.input.mouseR; this.escAt = performance.now(); this.setAim(false); }
  /** progressive help for the active mission */
  requestHelp() { const m = this.activeMission; if (!m) { this.emit('help', {}); return; } const n = this.hintLevel[m.id] ?? 0; this.hintLevel[m.id] = Math.min(3, n + 1); this.store.data.stats.hints++; this.emit('hint', { mission: m, level: Math.min(n, 2) + 1, text: m.hints[Math.min(n, 2)] }); }
  // ---------- shooting ----------
  async shoot(): Promise<Photo | null> {
    if (this.capturing || !this.stage) return null; this.capturing = true; this.view.busy = true; try {
      const { body: b, lens: l, settings: s } = this.gear, p = this.player; const [sw, sh] = this.sensor(); const burst = s.burst && this.input.mouseL; this.emit('shutter', { shutter: s.shutter, burst }); this.audio?.shutter(b.shutterSound, s.shutter); await new Promise<void>(r => { const t = setTimeout(r, 60); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); r(); }, 0)); }); // lets the UI paint the shutter blackout; the world is frozen meanwhile
      const q = this.quality; const H0 = burst ? Math.min(720, q.captureHeight) : Math.round(q.captureHeight * (l.cls === 'fisheye' ? 1.35 : 1)) /* the bend magnifies the centre, so start with more pixels */; const long = H0 * 1.5; const asp = sw / sh; const W = Math.round(asp >= 1 ? Math.min(long, H0 * Math.max(asp, 1)) : H0 * asp), H = Math.round(W / asp); const N = burst ? Math.max(10, q.captureSamples >> 2) : Math.round(q.captureSamples * (s.shutter > 0.1 ? 1.5 : 1));
      const o: OpticState = { ...this.optic }; this.fillOptic(o, sh, asp); o.active = true; const flashEV = s.flash ? 0.9 : 0; o.exposure = Math.pow(2, this.stage.env.ev100 - ev100(s.aperture, s.shutter, s.iso)); const err = -(ev100(s.aperture, s.shutter, s.iso) - this.view.sceneEV); const hits = this.hits(true);
      const stops = Math.min(6.5, Math.max(b.ibis, l.stabil) + (b.ibis && l.stabil ? 1 : 0)); const shakeW = 0.045 * Math.pow(2, -stops) * (p.crouch ? 0.6 : 1) * (1 - p.steady * 0.75) * (1 + p.speed); const seed = ++this.stamp * 12.9898; const pv = p.panVel.clone(); const cam = this.pipeline.camera; const q0 = cam.quaternion.clone(), e = new THREE.Euler(); const cp = cam.position.clone(), cv = p.vel.clone();
      if (this.hero) this.hero.root.visible = false; const flash = s.flash ? this.addFlash() : null;
      const res = await this.pipeline.capture({ width: W, height: H, samples: N, optic: o, shutter: s.shutter, yieldEvery: burst ? 0 : 0, step: dt => this.worldStep(dt), pose: (u, c) => { const t = u * s.shutter; e.setFromQuaternion(q0, 'YXZ'); const lim = 0.02; e.y += pv.x * t + Math.max(-lim, Math.min(lim, shakeW * t * Math.sin(seed))) + Math.sin(t * 9 + seed) * shakeW * 0.12 * Math.min(1, t * 8); e.x += pv.y * t + Math.max(-lim, Math.min(lim, shakeW * t * Math.cos(seed * 1.7))) + Math.sin(t * 7 + seed * 2) * shakeW * 0.12 * Math.min(1, t * 8); c.quaternion.setFromEuler(e); c.position.copy(cp).addScaledVector(cv, t); } });
      flash?.(); if (this.hero) this.hero.root.visible = true; const a = analysePixels(res.pixels); const shakePx = Math.min(200, shakeW * s.shutter * (1000 / (2 * Math.tan(this.fovV(s.focal, sh) / 2))));
      const meta: PhotoMeta = { id: `${Date.now().toString(36)}${(this.stamp & 1023).toString(36)}`, stage: this.stageDef!.id, takenAt: Date.now(), bodyId: b.id, lensId: l.id, bodyName: b.name, lensName: l.name, focal: s.focal, focalEq: s.focal * cropFactor(b), aperture: s.aperture, shutter: s.shutter, iso: s.iso, ev: s.ev, mode: s.mode, look: s.look, wb: s.wb ?? 5500, w: W, h: H, focusDistance: s.focusDistance, exposureError: err - s.ev + flashEV * 0.3, clippedHigh: a.clippedHigh, clippedLow: a.clippedLow, meanLuma: a.meanLuma, contrast: a.contrast, tilt: p.tilt, shakePx, panPx: pv.length() * s.shutter * 1000 / (2 * Math.tan(this.fovV(s.focal, sh) / 2)), hits };
      const score = scorePhoto(meta); const passed: { m: Mission; why: string }[] = []; for (const m of this.stageDef!.missions) { if (this.store.data.missions[m.id]) continue; let r = { ok: false, why: '' }; try { r = m.check(meta, score); } catch (e) { console.error(e); } if (r.ok) { passed.push({ m, why: r.why }); score.missions.push(m.id); } }
      const blob = await new Promise<Blob>(r => res.canvas.toBlob(x => r(x!), 'image/jpeg', 0.92)); const tc = document.createElement('canvas'); const tk = 360 / Math.max(W, H); tc.width = Math.round(W * tk); tc.height = Math.round(H * tk); tc.getContext('2d')!.drawImage(res.canvas, 0, 0, tc.width, tc.height); const photo: Photo = { meta, score, blob, thumb: tc.toDataURL('image/jpeg', 0.8) };
      this.sessionPhotos.unshift(photo); void this.store.addPhoto(photo); const st = this.store.data.stats; st.photos++; st.best = Math.max(st.best, score.total); this.emit('photo', photo);
      let gain = Math.round(score.total / 10 * (burst ? 0.3 : 1)); for (const { m, why } of passed) { this.store.data.missions[m.id] = { at: Date.now(), photo: meta.id, score: score.total }; gain += Math.round(m.xp * Math.max(0.6, 1 - 0.1 * (this.hintLevel[m.id] ?? 0))); this.emit('mission', { mission: m, photo, why }); } if (passed.some(x => x.m === this.activeMission)) this.activeMission = this.stageDef!.missions.find(m => !this.store.data.missions[m.id]) ?? null; this.addXp(gain); return photo;
    } finally { this.capturing = false; this.view.busy = false; this.last = performance.now(); }
  }
  private addFlash() { const L = new THREE.SpotLight(0xf4f7ff, 260 * Math.pow(2, (this.stage!.env.ev100 - 9) * 0.35), 22, 0.8, 0.6, 2); const c = this.pipeline.camera; L.position.copy(c.position).add(new THREE.Vector3(0, 0.12, 0)); L.target.position.copy(c.position).add(c.getWorldDirection(new THREE.Vector3())); this.scene!.add(L, L.target); return () => { this.scene?.remove(L, L.target); L.dispose(); }; }
  addXp(n: number) { const d = this.store.data; const a = levelFor(d.xp); d.xp += n; const b = levelFor(d.xp); this.store.save(); this.emit('xp', { gained: n, total: d.xp }); if (b > a) this.emit('level', { level: b, title: LEVELS[b] }); }
  async takeMeThere(m: Mission) { const t = this.stage && m.target?.(this.stage); if (!t) return false; return t; }
}
export { fmtShutter };
