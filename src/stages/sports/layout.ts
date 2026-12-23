/** Dimensions of the ground. X runs goal to goal, Z touchline to touchline, main stand (tunnel, benches, player stairway) at +Z. */
import * as THREE from 'three';
export const HL = 52.5, HW = 34, BALL_R = 0.11, GOAL_W = 7.32, GOAL_H = 2.44, NET_D = 2.1;
/** inner face of the stands: rounded rectangle */ export const IX = 64, IZ = 44, IR = 12;
/** the photographers' line: nobody without boots goes past it */ export const LINE_X = HL + 3.5, LINE_Z = HW + 1.9;
export const BOARD_X = 60.6, BOARD_Z = 39.6, BOARD_H = 0.92;
export const TIER1 = { rows: 24, d0: 0.7, dd: 0.8, h0: 0.95, dh: 0.42 }, TIER2 = { rows: 25, d0: 18.6, dd: 0.8, h0: 14.6, dh: 0.56 };
export const TUNNEL = { hw: 3, h: 3.1, z1: 58 }, STAIR = { x: 27, hw: 1.15, z0: 42.6 }, GANTRY = { x0: 22, x1: 32, row: 15 };
export const rowD = (k: number) => TIER1.d0 + k * TIER1.dd, rowH = (k: number) => TIER1.h0 + k * TIER1.dh;
export const GANTRY_Z = IZ + rowD(GANTRY.row), GANTRY_H = rowH(GANTRY.row);
/** corner scaffold */ export const DECK = { x: -57.6, z: 38.6, h: 1.4, hs: 1.5, run: 2.2 };
export const HOME = { name: 'MARROWDALE', short: 'MAR', shirt: 0xb3141f, trim: 0xf4f1ea, shorts: 0xf1efe9, css: '#c4141f' }, AWAY = { name: 'VANTRY', short: 'VAN', shirt: 0x1f57b8, trim: 0xf4f6fa, shorts: 0x10214a, css: '#1f57b8' };
export interface Station { x: number; z: number; nx: number; nz: number; /** arc length at d = 0 */ s: number; /** true inside a corner */ arc: boolean }
/** stations around the inner rounded rectangle, counter-clockwise seen from above starting at the middle of the main stand */
export function stations(step = 2, arcN = 10): Station[] {
  const o: Station[] = []; const ax = IX - IR, az = IZ - IR; let s = 0;
  const line = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, cuts: number[] = []) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step)); let f = Array.from({ length: n }, (_, i) => i / n); if (cuts.length) { const k = cuts.map(c => (c - x0) / (x1 - x0)); f = [...f.filter(q => q === 0 || k.every(c => Math.abs(c - q) * L > step * 0.4)), ...k].sort((p, q) => p - q); } for (const q of f) o.push({ x: x0 + (x1 - x0) * q, z: z0 + (z1 - z0) * q, nx, nz, s: s + L * q, arc: false }); s += L; };
  const arc = (cx: number, cz: number, a0: number) => { for (let i = 0; i < arcN; i++) { const a = a0 - (i / arcN) * Math.PI / 2, nx = Math.cos(a), nz = Math.sin(a); o.push({ x: cx + nx * IR, z: cz + nz * IR, nx, nz, s: s + IR * Math.PI / 2 * i / arcN, arc: true }); } s += IR * Math.PI / 2; };
  line(0, IZ, ax, IZ, 0, 1, [TUNNEL.hw + 0.4, GANTRY.x0, STAIR.x - STAIR.hw - 0.12, STAIR.x + STAIR.hw + 0.12, GANTRY.x1]); arc(ax, az, Math.PI / 2); line(IX, az, IX, -az, 1, 0); arc(ax, -az, 0); line(ax, -IZ, -ax, -IZ, 0, -1); arc(-ax, -az, -Math.PI / 2); line(-IX, -az, -IX, az, -1, 0); arc(-ax, az, -Math.PI); line(-ax, IZ, 0, IZ, 0, 1, [-TUNNEL.hw - 0.4]);
  o.push({ ...o[0], s }); return o;
}
/** signed distance outward from the inner face of the stands */
export function bowlD(x: number, z: number) { const qx = Math.abs(x) - (IX - IR), qz = Math.abs(z) - (IZ - IR); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - IR; }
export const inTunnel = (x: number, z: number) => Math.abs(x) < TUNNEL.hw && z > IZ - 0.5 && z < TUNNEL.z1;
export function groundAt(x: number, z: number) {
  if (z > 30 && Math.abs(x) < TUNNEL.hw + 0.3 && z < TUNNEL.z1 + 1) return 0;
  if (z > 40) {
    if (x > GANTRY.x0 && x < GANTRY.x1 && z > GANTRY_Z - 0.1 && z < GANTRY_Z + 3.2) return GANTRY_H;
    if (Math.abs(x - STAIR.x) < STAIR.hw + 0.1 && z < GANTRY_Z) return Math.max(0, (z - STAIR.z0) / (GANTRY_Z - STAIR.z0) * GANTRY_H);
  }
  { const dx = x - DECK.x, dz = Math.abs(z - DECK.z); if (Math.abs(dx) <= DECK.hs + 0.05 && dz <= DECK.hs) return DECK.h; if (dx > 0 && dx < DECK.hs + DECK.run && dz < 0.75) return DECK.h * (1 - (dx - DECK.hs) / DECK.run); }
  const d = bowlD(x, z); if (d < 0.15) return 0; if (d < rowD(TIER1.rows)) return rowH(Math.max(0, Math.floor((d - TIER1.d0) / TIER1.dd + 0.5))); return 14;
}
export const v2yaw = (dx: number, dz: number) => Math.atan2(-dx, -dz);
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a: number, b: number, t: number) => a + (b - a) * t, ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const gauss = (d: number, s: number) => Math.exp(-(d * d) / (2 * s * s));
/** is this bit of the lower tier taken by the tunnel, the stairway or the camera gantry? (x at the main stand) */
export function cutout(x: number, z: number, row: number) { if (z < 40) return false; if (Math.abs(x) < TUNNEL.hw + 0.4 && row < 7) return true; if (Math.abs(x - STAIR.x) < STAIR.hw + 0.12 && row <= GANTRY.row) return true; return x > GANTRY.x0 && x < GANTRY.x1 && row >= GANTRY.row && row < GANTRY.row + 5; }
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
