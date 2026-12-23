import * as THREE from 'three'; import type { GearState } from '../core/types'; import type { Player } from '../core/player';
export interface Hero { root: THREE.Group; update(dt: number, p: Player, g: GearState): void }
/** STUB: replaced by the character agent (uses createHuman) */
export function createHero(_g: GearState): Hero { const root = new THREE.Group(); const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.2, 6, 16), new THREE.MeshStandardMaterial({ color: 0x3b4a5a })); m.position.y = 0.85; m.castShadow = true; root.add(m); return { root, update(_dt, p) { root.position.copy(p.position); root.rotation.y = p.bodyYaw; root.visible = p.aimBlend < 0.35; } }; }
