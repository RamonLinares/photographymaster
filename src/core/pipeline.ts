/** HDR render pipeline: scene+AO -> (lens DOF) -> bloom -> camera response. Also the multi-sample physical photo capture. */
import * as THREE from 'three';
// @ts-ignore untyped
import { N8AOPass } from 'n8ao';
import type { Quality } from './types';
import { DOF_PRE_FRAG, DOF_TILE_FRAG, DOF_GATHER_FRAG, DOF_COMP_FRAG, DOWN_FRAG, UP_FRAG, FINAL_FRAG, STAR_FRAG, FS_VERT, PROBE_FRAG, METER_FRAG, ADD_FRAG, STREAK_VERT, STREAK_FRAG } from './shaders';
import type { Look } from '../data/looks';

export interface OpticState {
  /** real optics on? (viewfinder) */ active: boolean;
  focal: number; fNumber: number; sensorH: number; focusDistance: number; blades: number;
  distortion: number; vignette: number; ca: number; swirl: number; sharp: number; flare: number;
  /** linear multiplier on scene-referred colour */ exposure: number;
  /** 0..1.5 noise strength */ noise: number;
  look: Look; peaking: boolean; zebra: boolean;
  /** crop ratio: frame height as fraction of the viewport height (viewport shows a surround) */ frame: number; aspect: number;
  /** fisheye: angle at the frame corner (0 = straight lens) and widening of the rendered view */ fish?: number; wide?: number;
  /** white balance gains */ wb?: [number, number, number];
}
export interface CaptureOptions {
  width: number; height: number; samples: number; optic: OpticState; shutter: number;
  /** advance the world; called with shutter/samples */ step: (dt: number) => void;
  /** camera pose for sample i, u in 0..1 through the exposure (pan + shake) */ pose: (u: number, cam: THREE.PerspectiveCamera) => void;
  flash?: number; onProgress?: (u: number) => void; /** time to aim for, ms; fewer moments are rendered on slow computers */ budget?: number; /** false stops the picture (the stage was left) */ alive?: () => boolean;
}
export interface CaptureResult { canvas: HTMLCanvasElement; pixels: Uint8ClampedArray; width: number; height: number }

/** N8AOPass inherits a no-op dispose(), so free its resources by hand */
const freeAO = (ao: any) => { if (!ao) return; for (const k of ['writeTargetInternal', 'readTargetInternal', 'accumulationRenderTarget', 'depthDownsampleTarget', 'bluenoise', 'standardCompositerMaterial', 'neuralCompositerMaterial', 'standardDenoiseMaterial']) ao[k]?.dispose?.(); ao.depthMipAtlas?.releaseTarget?.(); ao.effectShaderQuad?.material?.dispose?.(); ao.accumulationQuad?.material?.dispose?.(); ao.depthDownsampleQuad?.material?.dispose?.(); };
const hdr = (w: number, h: number, o: any = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });

/** every screen-sized resource of one output size. The live view and the photograph each own one, so a capture never touches (or reallocates) the other's. */
class Targets {
  w = 0; h = 0; main!: THREE.WebGLRenderTarget; out!: THREE.WebGLRenderTarget; dofOut: THREE.WebGLRenderTarget | null = null; pre: THREE.WebGLRenderTarget | null = null; tile: THREE.WebGLRenderTarget[] = []; gather: THREE.WebGLRenderTarget | null = null; mips: THREE.WebGLRenderTarget[] = []; acc: THREE.WebGLRenderTarget | null = null; ldr: THREE.WebGLRenderTarget | null = null; ao: any = null; private aoKey = '';
  resize(w: number, h: number, msaa: number, q: Quality, cam: THREE.PerspectiveCamera) {
    if (w !== this.w || h !== this.h || this.main?.samples !== msaa) {
      this.freeTargets(); this.w = w; this.h = h; this.main = hdr(w, h, { depthBuffer: true, samples: msaa }); this.main.depthTexture = new THREE.DepthTexture(w, h, cam.reversedDepth ? THREE.FloatType : THREE.UnsignedIntType); this.out = hdr(w, h);
      let mw = w >> 1, mh = h >> 1; for (let i = 0; i < 7 && mh > 6; i++) { this.mips.push(hdr(mw, mh)); mw >>= 1; mh >>= 1; }
    }
    const key = q.ao ? q.level : ''; if (key !== this.aoKey) { freeAO(this.ao); this.ao = null; this.aoKey = key; }
    if (q.ao && !this.ao) {
      const ao = (this.ao = new N8AOPass(new THREE.Scene(), cam, w, h)), c = ao.configuration; ao.autoDetectTransparency = false; c.transparencyAware = false; c.autoRenderBeauty = false; ao.renderToScreen = false;
      c.aoRadius = 0.9; c.distanceFalloff = 0.5; c.intensity = 2.2; c.gammaCorrection = false; c.halfRes = q.level !== 'ultra'; c.screenSpaceRadius = false; c.renderMode = 0; ao.setQualityMode(q.level === 'ultra' ? 'Medium' : 'Performance'); ao.beautyRenderTarget.depthTexture?.dispose(); ao.beautyRenderTarget.dispose();
      // the scene writes "ignore AO" (fog, emissive, transparent coverage) into alpha; bright sunlit surfaces are only half occluded because AO is an ambient term
      const m = ao.standardCompositerMaterial; m.fragmentShader = m.fragmentShader.replace('finalAo = mix(finalAo, 1.0, fogFactor);', 'finalAo = mix(finalAo, 1.0, max(clamp(sceneTexel.a, 0.0, 1.0), 0.6 * smoothstep(0.35, 1.6, dot(sceneTexel.rgb, vec3(0.2126, 0.7152, 0.0722)))));'); 
      // 2x2 instead of 3x3 joint-bilateral upsample: same edges, less than half the fetches
      m.fragmentShader = m.fragmentShader.replace('ivec2 base = min(ivec2(vUv * resolution * 0.5), halfSize - 1);', 'ivec2 base = ivec2(floor(vUv * vec2(halfSize) - 0.5));').replace('for(int x = -1; x <= 1; x++)', 'for(int x = 0; x <= 1; x++)').replace('for(int y = -1; y <= 1; y++)', 'for(int y = 0; y <= 1; y++)'); m.needsUpdate = true;
    }
    if (this.ao) { this.ao.beautyRenderTarget = this.main; if (this.ao.width !== w || this.ao.height !== h) this.ao.setSize(w, h); }
  }
  needDof() { if (this.pre) return; const w = this.w >> 1, h = this.h >> 1; this.pre = new THREE.WebGLRenderTarget(w, h, { count: 3, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); for (const t of this.pre.textures.slice(0, 2)) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; } this.gather = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.tile = [hdr(Math.ceil(w / 8), Math.ceil(h / 8)), hdr(Math.ceil(w / 8), Math.ceil(h / 8))]; this.dofOut = hdr(this.w, this.h); }
  needPhoto() { if (this.acc) return; this.acc = hdr(this.w, this.h, { type: THREE.FloatType }); this.ldr = new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false }); }
  private freeTargets() { this.main?.depthTexture?.dispose(); for (const t of [this.main, this.out, this.dofOut, this.pre, this.gather, this.acc, this.ldr, ...this.tile, ...this.mips]) t?.dispose(); this.mips = []; this.tile = []; this.dofOut = this.pre = this.gather = this.acc = this.ldr = null; this.w = this.h = 0; }
  dispose() { this.freeTargets(); freeAO(this.ao); this.ao = null; this.aoKey = ''; }
}

export class RenderPipeline {
  scene: THREE.Scene | null = null; camera: THREE.PerspectiveCamera;
  bloomStrength = 0.06; time = 0; /** set to collect GPU timings: called after each named pass */ onPass: ((name: string) => void) | null = null;
  /** async readbacks */ probeDistance = 10; meterLuma = 0.18; private probeUv = new THREE.Vector2(0.5, 0.5); private probing = false; private frame = 0;
  private quad: THREE.Mesh; private fsScene = new THREE.Scene(); private fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private live = new Targets(); private photo = new Targets();
  private rtProbe = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false }); private rtMeter = new THREE.WebGLRenderTarget(16, 16, { type: THREE.FloatType, depthBuffer: false });
  private m: Record<string, THREE.ShaderMaterial>; private w = 1; private h = 1;
  constructor(public renderer: THREE.WebGLRenderer, public quality: Quality) {
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.08, 3000); if (renderer.capabilities.reversedDepthBuffer) { (this.camera as any)._reversedDepth = true; this.camera.updateProjectionMatrix(); }
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.fsScene.add(this.quad); this.fsScene.matrixWorldAutoUpdate = false;
    const mk = (f: string, u: any, extra: any = {}) => new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: f, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    const U = (v: any = null) => ({ value: v }), V2 = () => U(new THREE.Vector2()), G3 = { glslVersion: THREE.GLSL3 }; const coc = () => ({ near: U(0.1), far: U(100), focus: U(5), cocScale: U(0), maxCoc: U(40) });
    this.m = {
      pre: mk(DOF_PRE_FRAG, { tColor: U(), tDepth: U(), res: V2(), ...coc() }, G3), tile: mk(DOF_TILE_FRAG, { tCoc: U(), texel: V2(), dilate: U(0) }),
      gather: mk(DOF_GATHER_FRAG, { tFar: U(), tNear: U(), tCoc: U(), tTile: U(), res: V2(), box: U(new THREE.Vector2(2, 2)), blades: U(0), swirl: U(0), rot: U(0), rings: U(5) }, G3), comp: mk(DOF_COMP_FRAG, { tColor: U(), tDepth: U(), tFar: U(), tNear: U(), texel: V2(), ...coc() }),
      down: mk(DOWN_FRAG, { t: U(), texel: V2(), first: U(0) }),
      up: mk(UP_FRAG, { t: U(), texel: V2(), radius: U(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
      star: mk(STAR_FRAG, { t: U(), texel: V2(), stage: U(0), exposure: U(1), axes: U(7), span: U(40), rot: U(0.35) }),
      final: mk(FINAL_FRAG, { tStar: U(), star: U(0), wb: U(new THREE.Vector3(1, 1, 1)), tColor: U(), tBloom: U(), tDepth: U(), near: U(0.1), far: U(100), res: V2(), bloom: U(0.06), exposure: U(1), distortion: U(0), vignette: U(0.2), ca: U(0), noise: U(0), time: U(0), flare: U(0), sharp: U(0.5), flip: U(0),
        contrast: U(1), saturation: U(1), temp: U(0), tint: U(0), lift: U(new THREE.Vector3()), gainC: U(new THREE.Vector3(1, 1, 1)), shadowTint: U(new THREE.Vector3()), highTint: U(new THREE.Vector3()), fade: U(0), mono: U(0), grain: U(0), halation: U(0), monoMix: U(new THREE.Vector3(0.3, 0.59, 0.11)),
        peaking: U(0), zebra: U(0), focus: U(5), cocScale: U(0), frame: U(1), aspect: U(1.5), surround: U(0), fish: U(0) }),
      probe: mk(PROBE_FRAG, { tDepth: U(), uvp: U(this.probeUv), near: U(0.1), far: U(100) }),
      meter: mk(METER_FRAG, { t: U() }),
      add: mk(ADD_FRAG, { t: U(), k: U(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
    };
  }
  setScene(scene: THREE.Scene | null) { this.scene = scene; if (scene) { if (!scene.fog) scene.fog = new THREE.FogExp2(0x000000, 1e-7); /* the fog chunk carries the AO mask */ this.prepare(scene); this.rebuild(); } else this.photo.dispose(); }
  /** cast shadows from the nearest surface (three's default casts back faces, which leaks light at every contact point) */
  private prepare(scene: THREE.Scene) { scene.traverse((o: any) => { if (o.castShadow && o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.shadowSide === null) m.shadowSide = m.side === THREE.FrontSide ? THREE.FrontSide : THREE.DoubleSide; }); }
  setSize(w: number, h: number) { this.w = Math.floor(w * this.quality.pixelRatio); this.h = Math.floor(h * this.quality.pixelRatio); this.renderer.setPixelRatio(this.quality.pixelRatio); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.rebuild(); }
  private rebuild() { if (this.scene && this.w > 1) this.live.resize(this.w, this.h, this.quality.level === 'low' ? 0 : this.quality.level === 'ultra' ? 4 : 2, this.quality, this.camera); }
  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear = false) { this.quad.material = mat; const r = this.renderer, a = r.autoClear, s = r.shadowMap.autoUpdate; r.setRenderTarget(target); r.autoClear = clear; r.shadowMap.autoUpdate = false; r.render(this.fsScene, this.fsCam); r.autoClear = a; r.shadowMap.autoUpdate = s; }
  /** renders the scene (+AO); returns colour + depth textures */
  private beauty(T: Targets, cam: THREE.PerspectiveCamera): { color: THREE.Texture; depth: THREE.Texture } {
    const r = this.renderer; r.setRenderTarget(T.main); r.render(this.scene!, cam); this.onPass?.('scene'); if (!T.ao) return { color: T.main.texture, depth: T.main.depthTexture! };
    const s = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; T.ao.camera = cam; T.ao.render(r, T.out, null, 0.016, false); r.shadowMap.autoUpdate = s; this.onPass?.('ao'); return { color: T.out.texture, depth: T.main.depthTexture! };
  }
  /** CoC (in px of a frame of height h) = |1 - focus/depth| * cocScale */
  static cocScale(o: OpticState, h: number) { const f = o.focal / 1000, A = f / o.fNumber, s = Math.max(o.focusDistance, f * 1.5); return ((A * f) / (s - f)) / (o.sensorH / 1000) * h / (o.wide ?? 1); }
  private bloom(T: Targets, src: THREE.Texture) {
    let t = src, tw = T.w, th = T.h; const mips = T.mips, d = this.m.down.uniforms, u = this.m.up.uniforms;
    mips.forEach((mip, i) => { d.t.value = t; d.texel.value.set(1 / tw, 1 / th); d.first.value = i === 0 ? 1 : 0; this.pass(this.m.down, mip); t = mip.texture; tw = mip.width; th = mip.height; });
    for (let i = mips.length - 1; i > 0; i--) { u.t.value = mips[i].texture; u.texel.value.set(1 / mips[i].width, 1 / mips[i].height); this.pass(this.m.up, mips[i - 1]); }
    this.onPass?.('bloom'); return mips[0].texture;
  }
  private setFinal(o: OpticState, color: THREE.Texture, bloom: THREE.Texture, depth: THREE.Texture | null, T: Targets, photo: boolean) {
    const u = this.m.final.uniforms, L = o.look, w = T.w, h = T.h; u.tColor.value = color; u.tBloom.value = bloom; u.tDepth.value = depth; u.near.value = this.camera.near; u.far.value = this.camera.far; u.res.value.set(w, h); u.flip.value = photo ? 1 : 0;
    u.bloom.value = this.bloomStrength / Math.max(1, T.mips.length * 0.5); u.exposure.value = o.exposure; u.distortion.value = o.active ? o.distortion : 0; if (o.active && o.wb) u.wb.value.fromArray(o.wb); else u.wb.value.set(1, 1, 1); u.fish.value = o.active ? o.fish ?? 0 : 0; u.vignette.value = o.active ? o.vignette : 0.18; u.ca.value = o.active ? o.ca : 0.05; u.noise.value = o.noise; u.time.value = this.time; u.flare.value = o.active ? o.flare : 0.2; u.sharp.value = o.active ? o.sharp : 0.5;
    u.contrast.value = L.contrast; u.saturation.value = L.saturation; u.temp.value = L.temp; u.tint.value = L.tint; u.lift.value.fromArray(L.lift); u.gainC.value.fromArray(L.gain); u.shadowTint.value.fromArray(L.shadowTint); u.highTint.value.fromArray(L.highTint); u.fade.value = L.fade; u.mono.value = L.mono ? 1 : 0; u.monoMix.value.fromArray(L.monoMix ?? [0.3, 0.59, 0.11]); u.grain.value = L.grain; u.halation.value = L.halation;
    u.peaking.value = !photo && o.active && o.peaking ? 1 : 0; u.zebra.value = !photo && o.active && o.zebra ? 1 : 0; u.focus.value = o.focusDistance; u.cocScale.value = RenderPipeline.cocScale(o, h * (photo ? 1 : o.frame)); u.frame.value = photo ? 1 : o.frame; u.aspect.value = photo ? w / h : o.aspect; u.surround.value = !photo && o.active ? 1 : 0;
  }
  setProbe(u: number, v: number) { this.probeUv.set(u, v); }
  render(o: OpticState, dt: number) {
    if (!this.scene || !this.live.w) return; const T = this.live; this.time += dt; this.frame++; const r = this.renderer; this.camera.userData.focusDistance = o.active ? o.focusDistance : undefined; const { color, depth } = this.beauty(T, this.camera); let c = color;
    if (o.active && this.quality.realtimeDof) { const cs = RenderPipeline.cocScale(o, T.h * o.frame); if (cs > 0.4) { c = this.dof(T, c, depth, o, cs, 0, this.quality.level === 'low' ? 3 : this.quality.level === 'ultra' ? 5 : 4); this.onPass?.('dof'); } }
    const b = this.bloom(T, c); this.setFinal(o, c, b, depth, T, false); this.pass(this.m.final, null, true); this.onPass?.('final');
    if (this.frame % 4 === 0 && !this.probing) {
      this.probing = true; const p = this.m.probe.uniforms; p.tDepth.value = depth; p.near.value = this.camera.near; p.far.value = this.camera.far; this.pass(this.m.probe, this.rtProbe); this.m.meter.uniforms.t.value = T.mips[Math.min(4, T.mips.length - 1)].texture; this.pass(this.m.meter, this.rtMeter);
      const a = new Float32Array(4), g = new Float32Array(16 * 16 * 4);
      Promise.all([r.readRenderTargetPixelsAsync(this.rtProbe, 0, 0, 1, 1, a), r.readRenderTargetPixelsAsync(this.rtMeter, 0, 0, 16, 16, g)]).then(() => {
        this.probeDistance = a[0]; let s = 0, ws = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const w = Math.exp(-((x - 7.5) ** 2 + (y - 7) ** 2) / 30); s += Math.log(Math.max(g[(y * 16 + x) * 4], 1e-4)) * w; ws += w; } this.meterLuma = Math.exp(s / ws);
      }).catch(() => {}).finally(() => { this.probing = false; });
    }
    r.setRenderTarget(null);
  }
  private dof(T: Targets, color: THREE.Texture, depth: THREE.Texture, o: OpticState, cocScale: number, rot: number, rings: number): THREE.Texture {
    T.needDof(); const { pre, gather, comp, tile } = this.m, P = T.pre!, C = this.camera; for (const m of [pre, comp]) { const u = m.uniforms; u.tColor.value = color; u.tDepth.value = depth; u.near.value = C.near; u.far.value = C.far; u.focus.value = o.focusDistance; u.cocScale.value = cocScale; u.maxCoc.value = T.h * 0.06; }
    pre.uniforms.res.value.set(T.w, T.h); this.pass(pre, P); tile.uniforms.tCoc.value = P.textures[2]; tile.uniforms.texel.value.set(1 / P.width, 1 / P.height); tile.uniforms.dilate.value = 0; this.pass(tile, T.tile[0]); tile.uniforms.tCoc.value = T.tile[0].texture; tile.uniforms.texel.value.set(1 / T.tile[0].width, 1 / T.tile[0].height); tile.uniforms.dilate.value = 1; this.pass(tile, T.tile[1]);
    const g = gather.uniforms; g.tFar.value = P.textures[0]; g.tNear.value = P.textures[1]; g.tCoc.value = P.textures[2]; g.tTile.value = T.tile[1].texture; g.res.value.set(P.width, P.height); g.blades.value = o.blades; g.swirl.value = o.swirl; g.rot.value = rot; if (T === this.live) g.box.value.set(o.frame * o.aspect / (T.w / T.h) + 0.02, o.frame + 0.02); else g.box.value.set(2, 2); g.rings.value = rings; this.pass(gather, T.gather!);
    comp.uniforms.tFar.value = T.gather!.textures[0]; comp.uniforms.tNear.value = T.gather!.textures[1]; comp.uniforms.texel.value.set(1 / P.width, 1 / P.height); this.pass(comp, T.dofOut); return T.dofOut!.texture;
  }
  /** finds small opaque glowing meshes, hides those that move and sweeps them from pose to pose */
  private trails() {
    const c: { m: THREE.Mesh; r: number; col: THREE.Color; layers: number; o: THREE.Vector3; p: THREE.Vector3; moving: boolean }[] = []; this.scene!.traverseVisible((x: any) => { const m = x.material; if (!x.isMesh || x.isInstancedMesh || x.isSkinnedMesh || Array.isArray(m) || !m?.emissive) return; const k = Math.max(m.emissive.r, m.emissive.g, m.emissive.b) * m.emissiveIntensity; if (k < 1.5) return; const g = x.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); const r = g.boundingSphere.radius * x.matrixWorld.getMaxScaleOnAxis(); if (r > 0.45) return; const o = g.boundingSphere.center as THREE.Vector3; c.push({ m: x, r: r * 0.9, col: m.emissive.clone().multiplyScalar(m.emissiveIntensity), layers: x.layers.mask, o, p: o.clone().applyMatrix4(x.matrixWorld), moving: false }); });
    if (!c.length) return null; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]); const mk = (n: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(c.length * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }; const A = mk('a'), B = mk('b'), C = mk('col');
    const mat = new THREE.ShaderMaterial({ vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, uniforms: { tDepth: { value: null }, res: { value: new THREE.Vector2() }, near: { value: 0.1 }, far: { value: 100 } }, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }); const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; const sc = new THREE.Scene(); sc.add(mesh); const q = new THREE.Vector3(), r = this.renderer;
    const scene = this.scene!; return { detect() { scene.updateMatrixWorld(); for (const e of c) if (q.copy(e.o).applyMatrix4(e.m.matrixWorld).distanceTo(e.p) >= 1e-4) { e.moving = true; e.m.layers.disableAll(); } }, draw(cam: THREE.PerspectiveCamera, depth: THREE.Texture, W: number, H: number, target: THREE.WebGLRenderTarget) { let n = 0; for (const e of c) { q.copy(e.o).applyMatrix4(e.m.matrixWorld); if (!e.moving) { if (q.distanceTo(e.p) < 1e-4) continue; e.moving = true; e.m.layers.disableAll(); } A.setXYZW(n, e.p.x, e.p.y, e.p.z, 1); B.setXYZW(n, q.x, q.y, q.z, e.r); C.setXYZW(n, e.col.r, e.col.g, e.col.b, 1); n++; e.p.copy(q); } if (!n) return; A.needsUpdate = B.needsUpdate = C.needsUpdate = true; g.instanceCount = n; const u = mat.uniforms; u.tDepth.value = depth; u.res.value.set(W, H); u.near.value = cam.near; u.far.value = cam.far; const ac = r.autoClear, s = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false; r.setRenderTarget(target); r.render(sc, cam); r.autoClear = ac; r.shadowMap.autoUpdate = s; },
      dispose() { for (const e of c) if (e.moving) e.m.layers.mask = e.layers; g.dispose(); mat.dispose(); } };
  }
  /** rays around light sources when the iris is small; only photographs show them, because a viewfinder looks through the open lens */
  private sunstar(o: OpticState, src: THREE.Texture, W: number, H: number) {
    const k = Math.min(1.4, Math.max(0, Math.log2(o.fNumber / 6.7)) / Math.log2(16 / 6.7)); if (k < 0.05 || o.blades < 5) return null; const w = Math.round(W / 4), h = Math.round(H / 4), mk = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }), A = mk(), B = mk(), u = this.m.star.uniforms;
    u.t.value = src; u.texel.value.set(1 / W, 1 / H); u.stage.value = 0; u.exposure.value = o.exposure; this.pass(this.m.star, A); u.t.value = A.texture; u.texel.value.set(1 / w, 1 / h); u.stage.value = 1; u.axes.value = Math.min(9, o.blades % 2 ? o.blades : o.blades / 2); u.span.value = Math.min(64, h * 0.17 * (0.5 + 0.5 * k)); this.pass(this.m.star, B);
    u.t.value = null; this.m.final.uniforms.tStar.value = B.texture; this.m.final.uniforms.star.value = 0.035 * k * k; return [A, B];
  }
  /** Physically accumulated photograph: aperture jitter + AA jitter + sun-disc jitter + time across the shutter. */
  /** measured GPU time per rendered megapixel, ms */ costMP = 11; lastSamples = 0;
  /** resolves when the GPU has finished everything sent so far */
  private gpuDone() { const gl = this.renderer.getContext() as WebGL2RenderingContext, f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return new Promise<void>(res => { const t0 = performance.now(), look = () => { if (!f || gl.isContextLost() || gl.getSyncParameter(f, gl.SYNC_STATUS) === gl.SIGNALED || performance.now() - t0 > 4000) { if (f) gl.deleteSync(f); res(); } else setTimeout(look, 2); }; setTimeout(look, 0); }); }
  async capture(opt: CaptureOptions): Promise<CaptureResult | null> {
    const { width: W, height: H, optic: o } = opt; /* long exposures need more moments in time */ const want = opt.shutter > 1 / 30 ? Math.max(opt.samples, Math.min(opt.samples * 5, Math.round(opt.shutter * 220))) : opt.samples; const cost = this.costMP * W * H / 1e6, N = opt.budget ? Math.max(Math.min(want, opt.shutter > 1 / 30 ? 44 : 20), Math.min(want, Math.round(opt.budget / cost))) : want, batch = Math.max(1, Math.round(45 / cost)); this.lastSamples = N; let tb = performance.now(), nb = 0, spent = 0, counted = 0; const r = this.renderer, cam = this.camera, T = this.photo, keepPos = cam.position.clone(), keepQ = cam.quaternion.clone(), keepFov = cam.fov, keepAspect = cam.aspect; const oldFrame = o.frame;
    T.resize(W, H, 0, this.quality, cam); T.needPhoto(); const acc = T.acc!; r.setRenderTarget(acc); const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(); r.setClearColor(cc, ca);
    cam.aspect = W / H; cam.fov = 2 * Math.atan(o.sensorH / 2 / o.focal * (o.wide ?? 1)) * 57.29578; cam.userData.focusDistance = o.focusDistance; cam.updateProjectionMatrix();
    const A = o.focal / 1000 / o.fNumber / 2, s = o.focusDistance, halfH = Math.tan(cam.fov * 0.00872665), halfW = halfH * cam.aspect; const right = new THREE.Vector3(), up = new THREE.Vector3();
    const shadowAuto = r.shadowMap.autoUpdate, cs = RenderPipeline.cocScale(o, H), jit = (this.scene?.userData.sun as any)?.shadow?.jitter as THREE.Vector2 | undefined; const moving = opt.shutter > 1 / 125, every = N >= 24 ? Math.ceil(N / 8) : moving ? 4 : N; let shadows = 0;
    const trails = opt.shutter > 1 / 30 ? this.trails() : null; // small moving lamps are drawn as exact swept discs
    let stopped = false; let depth: THREE.Texture | null = null; const rim = Math.round(2 * Math.sqrt(N)), fillR = 0.85 / Math.sqrt(N);
    for (let i = 0; i < N; i++) {
      opt.step(opt.shutter / N); cam.position.copy(keepPos); cam.quaternion.copy(keepQ); opt.pose((i + 0.5) / N, cam); cam.updateMatrixWorld(true); if (i === 0 && trails) trails.detect();
      r.shadowMap.autoUpdate = shadowAuto && i % every === 0; if (r.shadowMap.autoUpdate && jit && N >= 24) { const a = shadows * 2.39996, q = Math.sqrt((shadows + 0.5) / 8); jit.set(Math.cos(a) * q, Math.sin(a) * q); shadows++; }
      // aperture point: golden spiral, shaped by the iris blades when stopped down
      const a = i * 2.39996323, rad = (i >= N - rim ? 1 : Math.sqrt((i + 0.5) / (N - (rim + 1) / 2))) * (1 - fillR); let k = 1; if (o.blades > 4) { const seg = 6.2831853 / o.blades, am = (((a + 0.3) % seg) + seg) % seg; k = Math.cos(seg / 2) / Math.cos(am - seg / 2); }
      const lx = Math.cos(a) * rad * k * A, ly = Math.sin(a) * rad * k * A; right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1); cam.position.addScaledVector(right, lx).addScaledVector(up, ly); cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix(); const e = cam.projectionMatrix.elements; const jx = ((i * 0.7548776662 + 0.5) % 1 - 0.5) * 2.4 / W, jy = ((i * 0.5698402909 + 0.5) % 1 - 0.5) * 2.4 / H; e[8] += -lx / (s * halfW) + jx; e[9] += -ly / (s * halfH) + jy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      const b = this.beauty(T, cam); depth = b.depth; let c = b.color; trails?.draw(cam, b.depth, W, H, T.ao ? T.out : T.main); const fill = cs * 1.8 / Math.sqrt(N); if (fill > 0.7) c = this.dof(T, c, b.depth, o, fill, i * 1.7, fill > 14 ? 3 : 2);
      this.m.add.uniforms.t.value = c; this.m.add.uniforms.k.value = 1 / N; this.pass(this.m.add, acc);
      if (opt.budget && ++nb >= batch) { // let the browser breathe between batches; the first batch may include uploads, so it does not count
        r.setRenderTarget(null); await this.gpuDone(); const n = performance.now(); if (i >= batch) { spent += n - tb; counted += nb; } nb = 0; opt.onProgress?.((i + 1) / N); if (opt.alive && !opt.alive()) { stopped = true; break; } tb = performance.now();
      }
    }
    trails?.dispose(); r.shadowMap.autoUpdate = shadowAuto; jit?.set(0, 0); if (counted) this.costMP += (Math.max(2, Math.min(120, spent / counted / (W * H / 1e6))) - this.costMP) * 0.6;
    const back = () => { o.frame = oldFrame; cam.position.copy(keepPos); cam.quaternion.copy(keepQ); cam.fov = keepFov; cam.aspect = keepAspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); }; if (stopped) { back(); return null; }
    // final develop (rendered upside down so that the readback is already in canvas order)
    o.frame = 1; const bl = this.bloom(T, acc.texture); this.time += 1.37; this.setFinal(o, acc.texture, bl, depth, T, true); const star = this.sunstar(o, acc.texture, W, H); this.pass(this.m.final, T.ldr, true); star?.forEach(t => t.dispose()); this.m.final.uniforms.star.value = 0; this.m.final.uniforms.tStar.value = null;
    back();
    const buf = new Uint8Array(W * H * 4), done = r.readRenderTargetPixelsAsync(T.ldr!, 0, 0, W, H, buf); r.setRenderTarget(null); await done; const px = new Uint8ClampedArray(buf.buffer);
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; canvas.getContext('2d')!.putImageData(new ImageData(px, W, H), 0, 0);
    return { canvas, pixels: px, width: W, height: H };
  }
}
