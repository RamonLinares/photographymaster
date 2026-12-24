/** The player's photographer: speed-matched gait, crouch, carried camera, raise-to-eye, and an idle glance at the camera screen. */
import * as THREE from 'three'; import type { GearState } from '../core/types'; import type { Player } from '../core/player';
import { createHuman, CLIPS, type ClipName } from './human'; import { camHold, mixArm } from './human/clips'; import { arm, HAND, HEAD, REF_H, CHEST } from './human/rig';
import { AL, AN, FC, HD, HP, LOOK, neutral, setArm, SPN, swingArm, type Pose } from './human/pose'; import { clamp, lerp, ss } from './human/math'; import { createCamera3D } from './props';
export interface Hero { root: THREE.Group; /** floor height in the world: puts the feet on steps */ setGround(f: (x: number, z: number) => number): void; update(dt: number, p: Player, g: GearState): void }
const fallback = () => { const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.55 }); const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.085, 0.05), m), l = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.09, 24), m); l.rotation.x = Math.PI / 2; l.position.z = -0.065; g.add(b, l); return g; };
const CARRY_P = new THREE.Vector3(-0.058, -0.012, -0.03), CHIMP_P = new THREE.Vector3(0.0, 1.245, -0.33), EYE_P = new THREE.Vector3(0.0, 1.622, -0.150); const CARRY_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, 0)), CHIMP_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.75, 0, 0)), I = new THREE.Quaternion();
export function createHero(g0: GearState): Hero {
  const h = createHuman({ seed: 27, sex: 'm', age: 'young', height: 1.77, build: 0.35, skin: 0.3, hair: { style: 'messy', color: 0x33221a }, beard: false, glasses: false, outfit: { kind: 'photographer', variant: 0, hat: 'none', bag: 'backpack' }, lod: 'hero' }); const root = new THREE.Group(); root.name = 'hero'; root.add(h.root);
  const s = h.height / REF_H; const cam = new THREE.Group(); root.add(cam); const eye = new THREE.Object3D(); /* where the camera sits when raised: the hands close around it */ let key = '', model: THREE.Object3D | null = null;
  const gear = (g: GearState) => { const k = g.body.id + '|' + g.lens.id; if (k === key) return; key = k; if (model) { model.removeFromParent(); model.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { if (!m.geometry.userData.shared) m.geometry.dispose(); for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!x.userData.shared) x.dispose(); } }); } try { model = createCamera3D(g.body, g.lens); } catch { model = fallback(); } model.traverse(o => { o.castShadow = true; }); cam.add(model); eye.userData.hold = model.userData.hold; };
  let raise = 0, chimp = 0, crouch = 0, still = 0, moving = false, spd = 0; const tmp: Pose = neutral();
  h.poseHook = P => {
    // crouched walking: drop the hips, fold forward, keep the gaze level
    if (crouch > 0.001) { P[HP + 1] -= 0.33 * crouch; P[HP + 2] += 0.05 * crouch; P[SPN] += 0.52 * crouch; P[HD] -= 0.42 * crouch; }
    // the camera hangs in the right hand: it swings with the step but less than the free arm, and is held up when running
    const long = ss(0.14, 0.42, model?.userData.length ?? 0); /* a big telephoto is held out and up, clear of the knee and, crouching, of the ground */
    const w = moving ? clamp(spd / 2.3) * (1 - 0.55 * crouch) : 0, r = ss(2.6, 4.6, spd), a = h.clipPhase * Math.PI * 2, bend = Math.max(lerp(0.42 + 0.4 * long, 1.42, r), crouch * (1 + 0.5 * long)); tmp.set(P); swingArm(tmp, 1, lerp(0.1, 0.02, r) + w * lerp(0.17, 0.26, r) * Math.cos(a - 0.15), lerp(0.27, 0.3, r) + (0.1 + 0.08 * crouch) * long, bend + w * lerp(0.13, 0.12, r) * Math.cos(a - 0.7), { curl: 0.62, thumb: 0.5 });
    /* the wrist turns the palm backwards, so the body of the camera hangs beside and behind the hand and not in the thigh */ { const e = bend; setArm(tmp, 1, tmp[AL + AN], tmp[AL + AN + 1], tmp[AL + AN + 2], { f: [0.12, -Math.cos(e), -Math.sin(e)], n: [-0.3, 0.15, 0.95], curl: 0.62, thumb: 0.5 }); } mixArm(P, tmp, 1, (1 - raise) * (1 - chimp));
    if (chimp > 0.001) { tmp.set(P); setArm(tmp, 1, 0.105, 1.19, -0.27, { f: [-0.30, 0.25, -0.9], n: [-0.9, 0.1, 0.1], pole: [0.6, -1, 0.35], curl: 0.55, thumb: 0.5 }); setArm(tmp, 0, 0.055, 1.17, -0.31, { f: [-0.35, 0.2, -0.9], n: [-0.3, 0.9, 0.2], pole: [0.6, -1, 0.35], curl: 0.5, thumb: 0.4 }); mixArm(P, tmp, 1, chimp); mixArm(P, tmp, 0, chimp); P[HD] += 0.42 * chimp; P[SPN] += 0.05 * chimp; P[LOOK] *= 1 - chimp; }
    if (raise > 0.001) { camHold(P, raise); P[HD] += 0.05 * raise; P[LOOK] *= 1 - raise; P[FC + 5] = Math.max(P[FC + 5], 0.4 * raise); }
  };
  const pA = new THREE.Vector3(), qA = new THREE.Quaternion(), pB = new THREE.Vector3(), qB = new THREE.Quaternion(); const grip = new THREE.Object3D(), headA = new THREE.Object3D(), chestA = new THREE.Object3D(); h.attach(grip, 'right'); h.attach(headA, 'head'); h.attach(eye, 'head'); eye.position.set(0, EYE_P.y - 1.632, EYE_P.z).multiplyScalar(s); h.attach(chestA, 'chest');
  const inv = new THREE.Matrix4(), rel = (o: THREE.Object3D, p: THREE.Vector3, q: THREE.Quaternion) => { o.updateWorldMatrix(true, false); m4.multiplyMatrices(inv, o.matrixWorld).decompose(p, q, sc); }, m4 = new THREE.Matrix4(), sc = new THREE.Vector3(), v = new THREE.Vector3();
  gear(g0); void arm; void HAND; void HEAD; void CHEST;
  return { root, setGround(f) { h.ground = f; }, update(dt, p, g) {
    gear(g); root.position.copy(p.position); root.rotation.y = p.bodyYaw; root.visible = p.aimBlend < 0.35 && p.gap > 0.85; /* wedged in under a roof, the own head would fill the screen */
    const fw = -(p.vel.x * Math.sin(p.bodyYaw) + p.vel.z * Math.cos(p.bodyYaw)), dir = fw < -0.15 ? -1 : 1; spd += (p.speed - spd) * (1 - Math.exp(-dt * 12)); const k = (r: number) => 1 - Math.exp(-dt * r);
    if (spd > 0.18) { const n: ClipName = spd < 1.12 ? 'stroll' : spd < 1.62 ? 'walk' : spd < 2.9 ? 'walk_brisk' : spd < 5.6 ? 'run' : 'sprint'; h.setClip(n, { speed: dir * clamp(spd / ((CLIPS[n].v ?? 1.35) * s), 0.35, 1.9), fade: moving ? 0.22 : 0.18 }); moving = true; } else if (moving) { h.setClip('idle', { fade: 0.3 }); moving = false; }
    still = spd < 0.1 && !p.crouch && p.aimBlend < 0.05 ? still + dt : 0; const cy = still % 14; const wantC = still > 5 && cy > 5 && cy < 10.5 ? 1 : 0; chimp += (wantC - chimp) * k(wantC ? 3.2 : 7); if (chimp < 0.002) chimp = 0; raise += (ss(0, 0.45, p.aimBlend) - raise) * k(18); crouch += ((p.crouch ? 1 : 0) - crouch) * k(9);
    v.copy(p.forward).multiplyScalar(6).add(p.position); v.y += 1.6; h.lookAt(v, 0.7); h.turnLeft = p.bodyTurn ?? null; h.update(dt);
    // camera: hand frame -> chest frame -> eye frame
    root.updateWorldMatrix(true, false); inv.copy(root.matrixWorld).invert(); rel(grip, pA, qA); cam.position.copy(CARRY_P).applyQuaternion(qA).add(pA); cam.quaternion.copy(qA).multiply(CARRY_Q);
    if (chimp > 0) { cam.position.lerp(pB.copy(CHIMP_P).multiplyScalar(s), ss(0, 1, chimp)); cam.quaternion.slerp(CHIMP_Q, ss(0, 1, chimp)); } if (raise > 0) { rel(headA, pB, qB); v.set(0, EYE_P.y - 1.632, EYE_P.z).multiplyScalar(s).applyQuaternion(qB).add(pB); cam.position.lerp(v, lerp(raise, 1, raise * 0.5)); cam.quaternion.slerp(qB, raise); }
    void I;
  } };
}
