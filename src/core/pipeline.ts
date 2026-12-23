/** HDR render pipeline: scene+AO -> (lens DOF) -> bloom -> camera response. Also the multi-sample physical photo capture. */
import * as THREE from 'three';
// @ts-ignore untyped
import { N8AOPass } from 'n8ao';
import type { Quality } from './types';
import { DOF_FRAG, DOWN_FRAG, UP_FRAG, FINAL_FRAG, FS_VERT, PROBE_FRAG, METER_FRAG, ADD_FRAG } from './shaders';
import type { Look } from '../data/looks';

export interface OpticState {
  /** real optics on? (viewfinder) */ active: boolean;
  focal: number; fNumber: number; sensorH: number; focusDistance: number; blades: number;
  distortion: number; vignette: number; ca: number; swirl: number; sharp: number; flare: number;
  /** linear multiplier on scene-referred colour */ exposure: number;
  /** 0..1.5 noise strength */ noise: number;
  look: Look; peaking: boolean; zebra: boolean;
  /** crop ratio: frame height as fraction of the viewport height (viewport shows a surround) */ frame: number; aspect: number;
}
export interface CaptureOptions {
  width: number; height: number; samples: number; optic: OpticState; shutter: number;
  /** advance the world; called with shutter/samples */ step: (dt: number) => void;
  /** camera pose for sample i, u in 0..1 through the exposure (pan + shake) */ pose: (u: number, cam: THREE.PerspectiveCamera) => void;
  flash?: number; onProgress?: (u: number) => void; /** yield to the browser every n samples (0 = never) */ yieldEvery?: number;
}
export interface CaptureResult { canvas: HTMLCanvasElement; pixels: Uint8ClampedArray; width: number; height: number }

const hdr = (w: number, h: number, o: any = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });

export class RenderPipeline {
  scene: THREE.Scene | null = null; camera: THREE.PerspectiveCamera;
  bloomStrength = 0.06; time = 0;
  /** async readbacks */ probeDistance = 10; meterLuma = 0.18; private probeUv = new THREE.Vector2(0.5, 0.5); private probing = false; private frame = 0;
  private quad: THREE.Mesh; private fsScene = new THREE.Scene(); private fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private ao: any = null; private rtMain!: THREE.WebGLRenderTarget; private rtDof!: THREE.WebGLRenderTarget; private mips: THREE.WebGLRenderTarget[] = [];
  private rtProbe = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false }); private rtMeter = new THREE.WebGLRenderTarget(16, 16, { type: THREE.FloatType, depthBuffer: false });
  private m: Record<string, THREE.ShaderMaterial>; private w = 1; private h = 1;
  constructor(public renderer: THREE.WebGLRenderer, public quality: Quality) {
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.08, 3000);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.fsScene.add(this.quad);
    const mk = (f: string, u: any, extra: any = {}) => new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: f, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    const U = (v: any = null) => ({ value: v });
    this.m = {
      dof: mk(DOF_FRAG, { tColor: U(), tDepth: U(), near: U(0.1), far: U(100), res: U(new THREE.Vector2()), focus: U(5), cocScale: U(0), maxCoc: U(40), blades: U(0), swirl: U(0), seed: U(0) }),
      down: mk(DOWN_FRAG, { t: U(), texel: U(new THREE.Vector2()), first: U(0) }),
      up: mk(UP_FRAG, { t: U(), texel: U(new THREE.Vector2()), radius: U(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
      final: mk(FINAL_FRAG, { tColor: U(), tBloom: U(), tDepth: U(), near: U(0.1), far: U(100), res: U(new THREE.Vector2()), bloom: U(0.06), exposure: U(1), distortion: U(0), vignette: U(0.2), ca: U(0), noise: U(0), time: U(0), flare: U(0), sharp: U(0.5),
        contrast: U(1), saturation: U(1), temp: U(0), tint: U(0), lift: U(new THREE.Vector3()), gainC: U(new THREE.Vector3(1, 1, 1)), shadowTint: U(new THREE.Vector3()), highTint: U(new THREE.Vector3()), fade: U(0), mono: U(0), grain: U(0), halation: U(0), monoMix: U(new THREE.Vector3(0.3, 0.59, 0.11)),
        peaking: U(0), zebra: U(0), focus: U(5), cocScale: U(0), frame: U(1), aspect: U(1.5), surround: U(0) }),
      probe: mk(PROBE_FRAG, { tDepth: U(), uvp: U(this.probeUv), near: U(0.1), far: U(100) }),
      meter: mk(METER_FRAG, { t: U() }),
      add: mk(ADD_FRAG, { t: U(), k: U(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
    };
  }
  setScene(scene: THREE.Scene | null) { this.scene = scene; this.rebuild(); }
  setSize(w: number, h: number) { this.w = Math.floor(w * this.quality.pixelRatio); this.h = Math.floor(h * this.quality.pixelRatio); this.renderer.setPixelRatio(this.quality.pixelRatio); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.rebuild(); }
  private allocate(w: number, h: number) {
    this.rtMain?.dispose(); this.rtMain?.depthTexture?.dispose(); this.rtDof?.dispose(); this.mips.forEach(m => m.dispose());
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.rtMain = hdr(w, h, { depthBuffer: true, depthTexture, samples: this.quality.level === 'low' ? 0 : 4 }); this.rtDof = hdr(w, h);
    this.mips = []; let mw = w >> 1, mh = h >> 1; for (let i = 0; i < 6 && mh > 6; i++) { this.mips.push(hdr(mw, mh)); mw >>= 1; mh >>= 1; }
  }
  private rebuild() {
    if (!this.scene || this.w < 2) return; this.allocate(this.w, this.h);
    this.ao?.dispose?.(); this.ao = null;
    if (this.quality.ao) {
      this.ao = new N8AOPass(this.scene, this.camera, this.w, this.h); const c = this.ao.configuration;
      c.aoRadius = 1.4; c.distanceFalloff = 0.6; c.intensity = 2.6; c.gammaCorrection = false; c.halfRes = this.quality.level !== 'ultra'; c.depthAwareUpsampling = true; c.screenSpaceRadius = false; c.renderMode = 0;
      this.ao.setQualityMode(this.quality.level === 'ultra' ? 'Medium' : 'Performance'); this.ao.renderToScreen = false; this.ao.beautyRenderTarget.samples = 4;
    }
  }
  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear = false) { this.quad.material = mat; this.renderer.setRenderTarget(target); const a = this.renderer.autoClear; this.renderer.autoClear = clear; this.renderer.render(this.fsScene, this.fsCam); this.renderer.autoClear = a; }
  /** renders the scene; returns colour + depth textures */
  private beauty(cam: THREE.PerspectiveCamera): { color: THREE.Texture; depth: THREE.Texture } {
    if (this.ao) { this.ao.camera = cam; this.ao.render(this.renderer, this.rtMain, null, 0.016, false); return { color: this.rtMain.texture, depth: this.ao.beautyRenderTarget.depthTexture }; }
    this.renderer.setRenderTarget(this.rtMain); this.renderer.clear(); this.renderer.render(this.scene!, cam); return { color: this.rtMain.texture, depth: this.rtMain.depthTexture! };
  }
  /** CoC (in px of a frame of height h) = |1 - focus/depth| * cocScale */
  static cocScale(o: OpticState, h: number) { const f = o.focal / 1000, A = f / o.fNumber, s = Math.max(o.focusDistance, f * 1.5); return ((A * f) / (s - f)) / (o.sensorH / 1000) * h; }
  private bloom(src: THREE.Texture, w: number, h: number) {
    let t = src, tw = w, th = h; const d = this.m.down.uniforms, u = this.m.up.uniforms;
    this.mips.forEach((mip, i) => { d.t.value = t; d.texel.value.set(1 / tw, 1 / th); d.first.value = i === 0 ? 1 : 0; this.pass(this.m.down, mip); t = mip.texture; tw = mip.width; th = mip.height; });
    for (let i = this.mips.length - 1; i > 0; i--) { u.t.value = this.mips[i].texture; u.texel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); this.pass(this.m.up, this.mips[i - 1]); }
    return this.mips[0].texture;
  }
  private setFinal(o: OpticState, color: THREE.Texture, bloom: THREE.Texture, depth: THREE.Texture | null, w: number, h: number, photo: boolean) {
    const u = this.m.final.uniforms, L = o.look; u.tColor.value = color; u.tBloom.value = bloom; u.tDepth.value = depth; u.near.value = this.camera.near; u.far.value = this.camera.far; u.res.value.set(w, h);
    u.bloom.value = this.bloomStrength / Math.max(1, this.mips.length * 0.5); u.exposure.value = o.exposure; u.distortion.value = o.active ? o.distortion : 0; u.vignette.value = o.active ? o.vignette : 0.18; u.ca.value = o.active ? o.ca : 0.05; u.noise.value = o.noise; u.time.value = this.time; u.flare.value = o.active ? o.flare : 0.2; u.sharp.value = o.sharp;
    u.contrast.value = L.contrast; u.saturation.value = L.saturation; u.temp.value = L.temp; u.tint.value = L.tint; u.lift.value.fromArray(L.lift); u.gainC.value.fromArray(L.gain); u.shadowTint.value.fromArray(L.shadowTint); u.highTint.value.fromArray(L.highTint); u.fade.value = L.fade; u.mono.value = L.mono ? 1 : 0; u.monoMix.value.fromArray(L.monoMix ?? [0.3, 0.59, 0.11]); u.grain.value = L.grain; u.halation.value = L.halation;
    u.peaking.value = !photo && o.active && o.peaking ? 1 : 0; u.zebra.value = !photo && o.active && o.zebra ? 1 : 0; u.focus.value = o.focusDistance; u.cocScale.value = RenderPipeline.cocScale(o, h * (photo ? 1 : o.frame)); u.frame.value = photo ? 1 : o.frame; u.aspect.value = o.aspect; u.surround.value = !photo && o.active ? 1 : 0;
  }
  setProbe(u: number, v: number) { this.probeUv.set(u, v); }
  render(o: OpticState, dt: number) {
    if (!this.scene) return; this.time += dt; this.frame++; const r = this.renderer; const { color, depth } = this.beauty(this.camera); let c = color;
    if (o.active && this.quality.realtimeDof) { const cs = RenderPipeline.cocScale(o, this.h * o.frame); if (cs > 0.4) { this.dof(c, depth, this.w, this.h, o, cs, this.rtDof, 0); c = this.rtDof.texture; } }
    const b = this.bloom(c, this.w, this.h); this.setFinal(o, c, b, depth, this.w, this.h, false); this.pass(this.m.final, null, true);
    if (this.frame % 4 === 0 && !this.probing) {
      this.probing = true; const p = this.m.probe.uniforms; p.tDepth.value = depth; p.near.value = this.camera.near; p.far.value = this.camera.far; this.pass(this.m.probe, this.rtProbe); this.m.meter.uniforms.t.value = this.mips[Math.min(4, this.mips.length - 1)].texture; this.pass(this.m.meter, this.rtMeter);
      const a = new Float32Array(4), g = new Float32Array(16 * 16 * 4);
      Promise.all([r.readRenderTargetPixelsAsync(this.rtProbe, 0, 0, 1, 1, a), r.readRenderTargetPixelsAsync(this.rtMeter, 0, 0, 16, 16, g)]).then(() => {
        this.probeDistance = a[0]; let s = 0, ws = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const w = Math.exp(-((x - 7.5) ** 2 + (y - 7) ** 2) / 30); s += Math.log(Math.max(g[(y * 16 + x) * 4], 1e-4)) * w; ws += w; } this.meterLuma = Math.exp(s / ws);
      }).catch(() => {}).finally(() => { this.probing = false; });
    }
    r.setRenderTarget(null);
  }
  private dof(color: THREE.Texture, depth: THREE.Texture, w: number, h: number, o: OpticState, cocScale: number, target: THREE.WebGLRenderTarget, seed: number) {
    const u = this.m.dof.uniforms; u.tColor.value = color; u.tDepth.value = depth; u.near.value = this.camera.near; u.far.value = this.camera.far; u.res.value.set(w, h); u.focus.value = o.focusDistance; u.cocScale.value = cocScale; u.maxCoc.value = h * 0.05; u.blades.value = o.blades; u.swirl.value = o.swirl; u.seed.value = seed; this.pass(this.m.dof, target);
  }
  /** Physically accumulated photograph: aperture jitter + AA jitter + time across the shutter. */
  async capture(opt: CaptureOptions): Promise<CaptureResult> {
    const { width: W, height: H, samples: N, optic: o } = opt; const r = this.renderer, cam = this.camera; const keep = cam.clone();
    const oldW = this.w, oldH = this.h; this.w = W; this.h = H; const oldFrame = o.frame;
    const acc = hdr(W, H, { type: THREE.FloatType }); r.setRenderTarget(acc); const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(); r.setClearColor(cc, ca);
    cam.aspect = W / H; cam.fov = 2 * Math.atan(o.sensorH / 2 / o.focal) * 57.29578; cam.updateProjectionMatrix(); this.rebuild();
    const A = o.focal / 1000 / o.fNumber / 2, s = o.focusDistance, halfH = Math.tan(cam.fov * 0.00872665), halfW = halfH * cam.aspect; const right = new THREE.Vector3(), up = new THREE.Vector3(); const base = new THREE.PerspectiveCamera().copy(cam);
    const shadowAuto = r.shadowMap.autoUpdate; const cs = RenderPipeline.cocScale(o, H);
    let depth: THREE.Texture | null = null;
    for (let i = 0; i < N; i++) {
      opt.step(opt.shutter / N); cam.position.copy(base.position); cam.quaternion.copy(base.quaternion); opt.pose((i + 0.5) / N, cam); cam.updateMatrixWorld(true);
      r.shadowMap.autoUpdate = shadowAuto && (i === 0 || opt.shutter > 1 / 125 && i % 4 === 0);
      // aperture point: golden spiral, shaped by the iris blades when stopped down
      const a = i * 2.39996323, rad = Math.sqrt((i + 0.5) / N); let k = 1; if (o.blades > 4) { const seg = 6.2831853 / o.blades, am = ((a % seg) + seg) % seg; k = Math.cos(seg / 2) / Math.cos(am - seg / 2); }
      const lx = Math.cos(a) * rad * k * A, ly = Math.sin(a) * rad * k * A; right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1); cam.position.addScaledVector(right, lx).addScaledVector(up, ly); cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix(); const e = cam.projectionMatrix.elements; const jx = ((i * 0.7548776662) % 1 - 0.5) * 2 / W, jy = ((i * 0.5698402909) % 1 - 0.5) * 2 / H; e[8] += -lx / (s * halfW) + jx; e[9] += -ly / (s * halfH) + jy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      const b = this.beauty(cam); depth = b.depth; let c = b.color; const fill = cs * 1.7 / Math.sqrt(N); if (fill > 0.5) { this.dof(c, b.depth, W, H, o, fill, this.rtDof, i + 1); c = this.rtDof.texture; }
      this.m.add.uniforms.t.value = c; this.m.add.uniforms.k.value = 1 / N; this.pass(this.m.add, acc);
      if (opt.yieldEvery && i % opt.yieldEvery === opt.yieldEvery - 1) { opt.onProgress?.((i + 1) / N); await new Promise(res => setTimeout(res, 0)); }
    }
    r.shadowMap.autoUpdate = shadowAuto; cam.position.copy(base.position); cam.quaternion.copy(base.quaternion);
    // final develop
    o.frame = 1; const bl = this.bloom(acc.texture, W, H); this.time += 1.37; this.setFinal(o, acc.texture, bl, depth, W, H, true); const out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }); this.pass(this.m.final, out, true);
    const buf = new Uint8Array(W * H * 4); await r.readRenderTargetPixelsAsync(out, 0, 0, W, H, buf); const px = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) px.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); for (let i = 3; i < px.length; i += 4) px[i] = 255;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; canvas.getContext('2d')!.putImageData(new ImageData(px, W, H), 0, 0);
    acc.dispose(); out.dispose(); o.frame = oldFrame; this.w = oldW; this.h = oldH; cam.copy(keep, false); cam.updateProjectionMatrix(); r.setRenderTarget(null); this.rebuild();
    return { canvas, pixels: px, width: W, height: H };
  }
}
