import * as THREE from 'three'; import type { Rng } from '../../core/rng';
export function createCrowd(_r: Rng, _o: any): { object: THREE.Object3D; update(dt: number): void; setEnergy(e: number): void } { return { object: new THREE.Group(), update() { }, setEnergy() { } }; }
