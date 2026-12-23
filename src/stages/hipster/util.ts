/** Mesh helpers shared by the exterior and the rooms. */
import * as THREE from 'three'; import type { Rng } from '../../core/rng';
import { mat, makeTexture, type MatName, type MatOpts } from '../../kits/materials'; import { prop, type PropName, type PropOpts } from '../../kits/props'; import { Builder, PM, at, rbox } from '../../kits/props/lib';
import type { Colliders } from '../../core/colliders';
export interface Hole { a0: number; a1: number; y0: number; y1: number }
export class Kit {
  g = new THREE.Group();
  /** small things: batched in tighter cells and dropped with distance */ d = new THREE.Group();
  constructor(name: string, public rng: Rng, public col: Colliders) { this.g.name = name; this.d.name = name + '-detail'; }
  addD<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0, yaw = 0): T { o.position.set(x, y, z); o.rotation.y = yaw; this.d.add(o); return o; }
  m(n: MatName, color: number, scale = 2, o: MatOpts = {}) { return mat(n, { color, scale, worldUV: true, ...o }); }
  add<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0, yaw = 0): T { o.position.set(x, y, z); o.rotation.y = yaw; this.g.add(o); return o; }
  mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, yaw = 0, cast = true) { const e = new THREE.Mesh(geo, m); e.castShadow = cast; e.receiveShadow = true; return this.add(e, x, y, z, yaw); }
  /** box given by its corners */
  bx(m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true) { if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return; return this.mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, cast); }
  plane(m: THREE.Material, x0: number, x1: number, z0: number, z1: number, y: number) { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-Math.PI / 2); return this.mesh(g, m, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, false); }
  prop(n: PropName, x: number, y: number, z: number, yaw = 0, o?: PropOpts, seed: string | number = '') { return this.addD(prop(n, this.rng.fork(n + x.toFixed(2) + z.toFixed(2) + seed), o), x, y, z, yaw); }
  /** solid prop with a round collider */
  solid(n: PropName, r: number, h: number, x: number, y: number, z: number, yaw = 0, o?: PropOpts) { this.col.circle(x, z, r, y, y + h); return this.prop(n, x, y, z, yaw, o); }
  /** wall along one axis with rectangular openings. at = fixed coordinate (centre), t = thickness; colliders follow the solid parts */
  wall(m: THREE.Material, axis: 'x' | 'z', atC: number, t: number, a0: number, a1: number, y0: number, y1: number, holes: Hole[] = [], collide = true) {
    const b = (p0: number, p1: number, q0: number, q1: number) => axis === 'x' ? this.bx(m, p0, p1, q0, q1, atC - t / 2, atC + t / 2) : this.bx(m, atC - t / 2, atC + t / 2, q0, q1, p0, p1);
    const c = (p0: number, p1: number, q0: number, q1: number) => { if (!collide || p1 - p0 < .01 || q1 - q0 < .01) return; const mid = (p0 + p1) / 2, h = (p1 - p0) / 2; if (axis === 'x') this.col.box(mid, atC, h, t / 2, 0, q0, q1); else this.col.box(atC, mid, t / 2, h, 0, q0, q1); };
    let p = a0; for (const h of [...holes].sort((u, v) => u.a0 - v.a0)) { b(p, h.a0, y0, y1); c(p, h.a0, y0, y1); b(h.a0, h.a1, y0, h.y0); c(h.a0, h.a1, y0, h.y0); b(h.a0, h.a1, h.y1, y1); c(h.a0, h.a1, h.y1, y1); p = h.a1; } b(p, a1, y0, y1); c(p, a1, y0, y1);
  }
  /** steel factory window in a wall that runs along z (facing +X), with real glass */
  steelWindow(x: number, h: Hole, cols: number, rows: number, color = 0x1c2322, o: { glass?: number; frame?: number } = {}) {
    const b = new Builder(), f = PM.paint(color, { r: .5, w: .4 }), W = h.a1 - h.a0, H = h.y1 - h.y0, k = o.frame ?? .06; for (const s of [-1, 1]) { b.add(rbox(.09, H, k, .008), f, at(0, H / 2, s * (W / 2 - k / 2))); b.add(rbox(.09, k, W, .008), f, at(0, H / 2 + s * (H / 2 - k / 2), 0)); }
    for (let i = 1; i < cols; i++) b.add(rbox(.05, H, .026, .005), f, at(0, H / 2, -W / 2 + W * i / cols)); for (let j = 1; j < rows; j++) b.add(rbox(.05, .026, W, .005), f, at(0, H * j / rows, 0));
    b.add(rbox(.008, H - .02, W - .02, .001), PM.glass(0xdfeae6, o.glass ?? .07), at(0, H / 2, 0)); return this.add(b.build('steel-window'), x, h.y0, (h.a0 + h.a1) / 2);
  }
  /** flat printed panel that faces -Z at yaw 0. alpha: cut-out paint on a wall */
  poster(tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, yaw: number, o: { alpha?: boolean; rough?: number; emissive?: number } = {}) { const m = new THREE.MeshStandardMaterial({ map: tex, roughness: o.rough ?? .85, transparent: !!o.alpha, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); if (o.emissive) { m.emissive.setHex(0xffffff); m.emissiveMap = tex; m.emissiveIntensity = o.emissive; } const g = new THREE.PlaneGeometry(w, h); g.rotateY(Math.PI); const e = this.mesh(g, m, x, y, z, yaw, false); if (o.alpha) e.renderOrder = 1; return e; }
}
export const tex = (w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) => makeTexture(w, h, c => draw(c as unknown as CanvasRenderingContext2D, w, h), { srgb: true, anisotropy: 8 } as never);
export { Builder, PM, at, rbox };

/** clear glass lets the sun through: without this no window throws light on a floor */
export function noGlassShadow(g: THREE.Object3D) { g.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && !Array.isArray(m) && (m.transparent || /glass/.test(m.name + o.name))) o.castShadow = false; }); }
/** merged meshes that switch off with distance: `see` = visible within, `cast` = throws a shadow within (metres from the edge of the batch) */
export class Culler { private l: { m: THREE.Mesh; c: THREE.Vector3; r: number; see: number; cast: number }[] = [];
  constructor(...sets: { g: THREE.Object3D; see: number; cast: number }[]) { for (const s of sets) { s.g.updateMatrixWorld(true); s.g.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const b = m.geometry.boundingSphere!.clone().applyMatrix4(m.matrixWorld); this.l.push({ m, c: b.center, r: b.radius, see: s.see, cast: m.castShadow ? s.cast : 0 }); }); } }
  update(p: THREE.Vector3) { for (const q of this.l) { const d = Math.hypot(q.c.x - p.x, q.c.z - p.z) - q.r; q.m.visible = d < q.see; q.m.castShadow = q.cast > 0 && d < q.cast; } } }
