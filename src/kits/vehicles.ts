import * as THREE from 'three'; import type { Rng } from '../core/rng';
export type VehicleKind = 'sedan' | 'taxi' | 'suv' | 'van' | 'bus' | 'police' | 'ambulance' | 'firetruck' | 'scooter' | 'motorbike' | 'safari-jeep' | 'news-van' | 'vintage-car';
export interface Vehicle { root: THREE.Group; length: number; setLights(head: boolean, brake: boolean, siren?: boolean): void; update(dt: number, speed: number): void }
export function createVehicle(_k: VehicleKind, _r?: Rng, o: { color?: number } = {}): Vehicle { const root = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.5), new THREE.MeshStandardMaterial({ color: o.color ?? 0x446688 })); m.position.y = .7; root.add(m); return { root, length: 4.5, setLights() {}, update() {} }; }
