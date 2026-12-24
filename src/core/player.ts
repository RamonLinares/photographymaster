/** The photographer: third-person walking, first-person viewfinder, camera boom, handheld sway. */
import * as THREE from 'three';
import type { Colliders } from './colliders'; import type { PlayerView, StageInstance } from './types'; import type { Input } from './input';
export class Player implements PlayerView {
  position = new THREE.Vector3(); forward = new THREE.Vector3(0, 0, -1); yaw = 0; pitch = 0; aiming = false; crouch = false; speed = 0; noise = 0;
  /** 0 = third person, 1 = in the viewfinder */ aimBlend = 0; firstPerson = false; eye = 1.66; bodyYaw = 0; /** angle the body still has to turn */ bodyTurn = 0; vel = new THREE.Vector3(); weight = 1200; steady = 0; breath = 1;
  panVel = new THREE.Vector2(); tilt = 0; /** the camera stands on a tripod while it is raised */ tripod = false; private arrow = new THREE.Vector2(); private combo = 0; /** angle the view still has to swing */ private turn = 0; private turnV = 0; private bodyV = 0; private sway = 0; private boom = 3.1; private py = 0; private pp = 0; private stepDist = 0; onStep: (() => void) | null = null; /** sensitivity multiplier from settings */ sens = 1; invertY = false;
  update(dt: number, input: Input, stage: StageInstance, col: Colliders, cam: THREE.PerspectiveCamera, fovAim: number, fovWalk: number) {
    const zoomK = this.aimBlend > 0.5 ? Math.min(1, fovAim / 60) : 1; input.swipeLook = !this.aiming; const lk = input.takeLook(dt);
    // arrow keys turn the view without a mouse: sideways always, up and down with the camera raised
    const ax = input.axis('ArrowLeft', 'ArrowRight'), ay = this.aiming ? input.axis('ArrowDown', 'ArrowUp') : 0; this.arrow.x += (ax - this.arrow.x) * (1 - Math.exp(-dt * (ax ? 7 : 16))); this.arrow.y += (ay - this.arrow.y) * (1 - Math.exp(-dt * (ay ? 7 : 16))); { const r = (this.aiming ? 1.15 : 2.1) * zoomK * this.sens * dt; this.yaw -= this.arrow.x * r; this.pitch += this.arrow.y * r * 0.7; }
    this.yaw -= lk.x * 0.0022 * zoomK * this.sens; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - lk.y * 0.0022 * zoomK * this.sens * (this.invertY ? -1 : 1)));
    if (input.pressed('KeyC')) this.crouch = !this.crouch;
    const kx = input.axis('KeyA', 'KeyD'), kz = this.aiming ? input.axis('KeyW', 'KeyS') : input.axis('KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'), mx = kx + input.moveX, mz = kz + input.moveZ; const len = Math.hypot(mx, mz);
    const run = (input.down('ShiftLeft') || input.down('ShiftRight')) && !this.aiming && !this.crouch; const load = Math.max(0.72, 1 - (this.weight - 1000) / 16000); const max = (this.aiming && this.tripod ? 0 : this.aiming ? 1.3 : run ? 5.4 : this.crouch ? 1.1 : 2.3) * load;
    // walking (camera down): the view swings round to the walking direction. Keys pick a heading once per press, a stick steers.
    const follow = !this.aiming && !this.firstPerson, stick = Math.hypot(input.moveX, input.moveZ) > 0.01, combo = follow && !stick && (kx || kz) ? kx * 3 + kz : 0;
    if (combo !== this.combo) { this.combo = combo; this.turn = combo ? Math.atan2(-kx, -kz) : 0; this.turnV = 0; }
    if (this.turn) { this.turnV = Math.min(this.turnV + dt * 14, 3.4, 0.15 + Math.abs(this.turn) * 5); const d = Math.sign(this.turn) * Math.min(Math.abs(this.turn), this.turnV * dt); this.yaw += d; this.turn -= d; } else if (follow && stick) this.yaw -= Math.max(-1, Math.min(1, mx)) * 1.7 * dt;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw); let tx = 0, tz = 0; if (len > 0.01) { const k = Math.min(1, len) / len * max; if (combo) { const h = this.yaw + this.turn; tx = -Math.sin(h) * max; tz = -Math.cos(h) * max; } else { tx = (mx * c + mz * s) * k; tz = (-mx * s + mz * c) * k; } }
    if (!follow) { this.bodyYaw = this.yaw; this.bodyV = this.bodyTurn = 0; } else if (len > 0.01) { // the body comes round in a couple of steps and always walks where it faces: no sidestepping, slower in a sharp turn
      const wrap = (q: number) => Math.atan2(Math.sin(q), Math.cos(q)); let e = wrap(Math.atan2(-tx, -tz) - this.bodyYaw); if (Math.abs(e) > 2.6 && e * this.bodyV < 0) e -= Math.sign(e) * Math.PI * 2; /* half way round: keep turning the same way */
      const w = Math.sign(e) * Math.min(run ? 4.2 : 4.8, Math.abs(e) * 6.5); this.bodyV += Math.max(-dt * 30, Math.min(dt * 30, w - this.bodyV)); let d = this.bodyV * dt; if (Math.abs(d) > Math.abs(e) && d * e > 0) d = e; this.bodyYaw += d; this.bodyTurn = e - d;
      const q = Math.max(0, Math.min(1, (Math.abs(e) - 0.35) / 1.9)), v = Math.hypot(tx, tz) * (1 - 0.68 * q * (2 - q)); tx = -Math.sin(this.bodyYaw) * v; tz = -Math.cos(this.bodyYaw) * v; const cd = Math.cos(d), sd = Math.sin(d), vx = this.vel.x; this.vel.x = vx * cd + this.vel.z * sd; this.vel.z = this.vel.z * cd - vx * sd; } else { this.bodyV *= Math.exp(-dt * 12); this.bodyTurn = 0; }
    const a = 1 - Math.exp(-dt * (len > 0.01 ? 9 : 12)); this.vel.x += (tx - this.vel.x) * a; this.vel.z += (tz - this.vel.z) * a;
    const p = { x: this.position.x + this.vel.x * dt, z: this.position.z + this.vel.z * dt }; const b = stage.bounds; p.x = Math.max(b.minX, Math.min(b.maxX, p.x)); p.z = Math.max(b.minZ, Math.min(b.maxZ, p.z));
    col.resolve(p, 0.32, this.position.y, this.position.y + 1.7); const g0 = stage.groundHeight(p.x, p.z), rise = g0 - this.position.y, hd = Math.hypot(p.x - this.position.x, p.z - this.position.z); if (rise > 0.5 && rise > hd * 1.6) { p.x = this.position.x; p.z = this.position.z; }
    this.speed = dt > 0 ? Math.hypot(p.x - this.position.x, p.z - this.position.z) / dt : 0; this.position.x = p.x; this.position.z = p.z; const gy = col.floor(p.x, p.z, this.position.y, stage.groundHeight(p.x, p.z)); this.position.y += (gy - this.position.y) * (1 - Math.exp(-dt * 14));
    this.noise += ((this.crouch ? 0.15 : 0.35) + this.speed * (this.crouch ? 0.12 : 0.2) - this.noise) * Math.min(1, dt * 2); this.stepDist += this.speed * dt; if (this.stepDist > (this.speed > 2.3 ? 0.9 + (this.speed - 2.3) * 0.32 : 0.3 + this.speed * 0.26)) { this.stepDist = 0; this.onStep?.(); }
    this.eye += ((this.crouch ? 0.82 : 1.66) - this.eye) * (1 - Math.exp(-dt * 9)); this.aimBlend += ((this.aiming || this.firstPerson ? 1 : 0) - this.aimBlend) * (1 - Math.exp(-dt * 13)); if (this.aimBlend > 0.995) this.aimBlend = 1; if (this.aimBlend < 0.005) this.aimBlend = 0;
    const holding = this.aiming && input.down('Space') && this.breath > 0.02; this.breath = Math.max(0, Math.min(1, this.breath + (holding ? -dt / 5 : dt / 4))); this.steady += ((holding ? 1 : 0) - this.steady) * Math.min(1, dt * 5);
    this.forward.set(-s * Math.cos(this.pitch), Math.sin(this.pitch), -c * Math.cos(this.pitch));
    // smoothed pan speed: the photo capture continues this motion through the exposure
    if (dt > 0) { const k = 1 - Math.exp(-dt * 12); this.panVel.x += ((this.yaw - this.py) / dt - this.panVel.x) * k; this.panVel.y += ((this.pitch - this.pp) / dt - this.panVel.y) * k; } this.py = this.yaw; this.pp = this.pitch;
    this.tilt += ((this.aiming ? input.axis('BracketLeft', 'BracketRight') * 0.35 : 0) - this.tilt) * Math.min(1, dt * 5);
    this.sway += dt; const e = this.easeAim(); const amp = (0.0011 + this.speed * 0.0012) * (this.crouch ? 0.55 : 1) * (1 - this.steady * 0.85) * e * (this.tripod && this.aiming ? 0 : 1); const sy = (Math.sin(this.sway * 1.1) + Math.sin(this.sway * 2.3 + 1) * 0.5) * amp, sp = (Math.sin(this.sway * 1.7 + 2) + Math.sin(this.sway * 0.7) * 0.7) * amp;
    // camera placement
    const head = new THREE.Vector3(this.position.x, this.position.y + this.eye + (e > 0.5 ? Math.abs(Math.sin(this.stepDist * 4)) * 0.015 * Math.min(1, this.speed) : 0), this.position.z);
    const back = new THREE.Vector3(s * Math.cos(this.pitch * 0.85), -Math.sin(this.pitch * 0.85), c * Math.cos(this.pitch * 0.85)); const side = new THREE.Vector3(c, 0, -s); const pivot = head.clone().addScaledVector(side, 0.48).add(new THREE.Vector3(0, 0.06, 0));
    let want = 3.1; for (let d = 0.4; d <= 3.1; d += 0.2) { const q = pivot.clone().addScaledVector(back, d); const t = { x: q.x, z: q.z }; if (q.y < stage.groundHeight(q.x, q.z) + 0.15 || col.resolve(t, 0.18, q.y - 0.4, q.y + 0.1)) { want = Math.max(0.35, d - 0.25); break; } }
    this.boom += (want - this.boom) * (want < this.boom ? 1 : 1 - Math.exp(-dt * 4)); const third = pivot.addScaledVector(back, this.boom);
    cam.position.lerpVectors(third, head, e); cam.rotation.set(this.pitch + sp, this.yaw + sy, this.tilt * e, 'YXZ'); cam.fov = fovWalk + (fovAim - fovWalk) * (this.aiming ? e : 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }
  easeAim() { const t = this.aimBlend; return t * t * (3 - 2 * t); }
  teleport(x: number, z: number, yaw: number, pitch = 0, stage?: StageInstance) { this.position.set(x, stage ? stage.groundHeight(x, z) : 0, z); this.yaw = this.bodyYaw = this.py = yaw; this.pitch = this.pp = pitch; this.vel.set(0, 0, 0); this.panVel.set(0, 0); this.turn = this.bodyV = this.bodyTurn = 0; }
}
