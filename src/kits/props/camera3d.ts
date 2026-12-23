import * as THREE from 'three'; import type { CameraBody, Lens } from '../../core/types';
export function createCamera3D(_b: CameraBody, _l: Lens): THREE.Group { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(.138, .098, .06), new THREE.MeshStandardMaterial({ color: 0x222222 }))); return g; }
