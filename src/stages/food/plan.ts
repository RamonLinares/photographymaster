/** Lantern Market, plan. North = -Z. The lane runs from the south gate (z +50) to the restaurant (z -40); the canal runs along its east side. */
import * as THREE from 'three'; import type { Rng } from '../../core/rng';
export { box, cyl, clamp, lerp, ss, bell, yawTo, glow, sign } from '../street/util'; import { yawTo } from '../street/util';
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const PI = Math.PI, W = -PI / 2, E = PI / 2, S = PI, N = 0;
/** x of the building fronts, canal walls and the far bank */
export const WEST = -9, EAST = 18.4, CAN = { x0: 8.3, x1: 14.2, y: -.3 }, SOUTH = 60, NORTH = -58;
export const BRIDGE = { z: 0, hw: 1.35, x0: 7.7, x1: 14.8, h: .95 };
export const DECK = { x0: -9, x1: -5.4, z0: -8, z1: 9, y: 3.9, sx0: -8.9, sx1: -7.5, sz0: -14.7 };
export const REST = { x0: -8.4, x1: 7.9, z0: -53, z1: -40, h: 3.7, split: -1.9 };
/** daylight corner of the restaurant */
export const STUDIO = { flat: V(-4.86, .5, -44.6), hero: V(-5.35, .78, -47.7), tall: V(-5.25, .78, -50.2), macro: V(-4.6, 1.2, -51.85), window: V(-8.1, 1.95, -47.6), ww: 6.6, wh: 2.5 };
export const CHEF = { x: 2.6, z: -45.98, top: 1.026, front: -44.75 };
export const TABLES: { x: number; z: number; len: number }[] = [{ x: 3.1, z: 6.4, len: 4.6 }, { x: 3.1, z: -5.9, len: 4.6 }];
export const RAIL_DRINK = V(7.78, 1.27, -22.1);
export type StallKind = 'skewers' | 'fruit' | 'dumplings' | 'taco' | 'wok' | 'noodles' | 'ramen' | 'pizza' | 'tea' | 'sweets' | 'icecream' | 'bar' | 'lanterns' | 'spice';
export interface StallAt { k: StallKind; side: -1 | 1; z: number; w: number; name: string; c: number; c2: number; fg: string }
export const STALLS: StallAt[] = [
  { k: 'skewers', side: -1, z: 40, w: 3.2, name: 'EMBER & REED', c: 0x8c2318, c2: 0xefe2c4, fg: '#ffe2a8' }, { k: 'fruit', side: 1, z: 39.5, w: 3.4, name: 'LUNA FRUIT', c: 0x1f5a4a, c2: 0xf1e6c8, fg: '#ffeebc' },
  { k: 'dumplings', side: -1, z: 33.4, w: 3.0, name: 'LITTLE CLOUD', c: 0x1c3a5e, c2: 0xe9e0cc, fg: '#fff1cf' }, { k: 'taco', side: 1, z: 32.6, w: 3.0, name: 'TACOS ABRIL', c: 0xc7681c, c2: 0xf6e8c2, fg: '#fff0c0' },
  { k: 'wok', side: -1, z: 26.6, w: 3.4, name: 'RED WOK', c: 0xa3201a, c2: 0x2a1714, fg: '#ffd27a' }, { k: 'noodles', side: 1, z: 25.6, w: 3.4, name: 'LONG THREAD', c: 0x7b2a3a, c2: 0xf0dfbe, fg: '#ffe8bd' },
  { k: 'ramen', side: -1, z: 19.6, w: 3.6, name: 'MENYA KOI', c: 0x24304f, c2: 0xefe4cc, fg: '#fff0cc' }, { k: 'pizza', side: 1, z: 18.2, w: 3.6, name: 'FORNO NOMADE', c: 0x3b5a2c, c2: 0xefe3c6, fg: '#ffeab6' },
  { k: 'tea', side: -1, z: -18.2, w: 3.2, name: 'HIGH POUR TEA', c: 0x2c5a50, c2: 0xe8dcc0, fg: '#fbeec4' }, { k: 'sweets', side: 1, z: -17, w: 3.4, name: 'SUGAR HOUR', c: 0xb8486a, c2: 0xf8e6da, fg: '#fff0e0' },
  { k: 'icecream', side: -1, z: -25.4, w: 3.0, name: 'COLD MOON', c: 0x3f7f9c, c2: 0xf6f0e2, fg: '#ffffff' }, { k: 'bar', side: 1, z: -28.2, w: 3.8, name: 'LOW TIDE BAR', c: 0x17343c, c2: 0xc79a55, fg: '#ffd9a0' },
  { k: 'lanterns', side: -1, z: -32.6, w: 3.4, name: 'PAPER & WIRE', c: 0x7a2a1c, c2: 0xf0dcb4, fg: '#ffe0a0' }, { k: 'spice', side: 1, z: -35.2, w: 3.0, name: 'NINE SPICES', c: 0x8a5a1c, c2: 0xf0e0bc, fg: '#ffe9b8' }];
export const SX = 4.15;
export const stallAt = (k: StallKind) => STALLS.find(s => s.k === k)!;
/** stall frame: front (customers) = local -z, cook stands at local z +.95 */
export function place(s: StallAt) { const yaw = s.side < 0 ? W : E, o = V(s.side * SX, 0, s.z); const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(o); return { yaw, o, m, p: (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(m), /** yaw of somebody working the stall */ cook: yaw, guest: yaw + PI }; }
export function ground(x: number, z: number) { const b = BRIDGE; if (x > b.x0 && x < b.x1 && Math.abs(z - b.z) < b.hw + .12) return b.h * Math.sin(PI * (x - b.x0) / (b.x1 - b.x0)) ** .8; return 0; }
export const look = (from: THREE.Vector3, to: { x: number; z: number }) => yawTo(to.x - from.x, to.z - from.z);
export const jitter = (r: Rng, k: number) => r.range(-k, k);
/** exponential envelope: 0 → 1 between a and b, back to 0 between c and d */
export const env = (t: number, a: number, b: number, c: number, d: number) => { const s = (p: number, q: number) => { const x = Math.max(0, Math.min(1, (t - p) / (q - p))); return x * x * (3 - 2 * x); }; return s(a, b) * (1 - s(c, d)); };
