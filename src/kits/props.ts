import * as THREE from 'three'; import { Rng } from '../core/rng';
import { PROP_NAMES, type PropName } from './props/names'; import type { PropOpts, Defs } from './props/ctx';
import { street } from './props/street'; import { personal } from './props/personal'; import { interior } from './props/interior'; import { festival } from './props/festival'; import { news } from './props/news';
export { PROP_NAMES, type PropName, type PropOpts };
export { createCamera3D } from './props/camera3d';
const defs: Defs = { ...street, ...personal, ...interior, ...festival, ...news };
/** Build one prop. Base at y=0, front faces -Z. `userData`: lights[], setLit(on, group?), lightPos/lightColor/lightIntensity/lightDir, seat, ... */
export function prop(name: PropName, rng?: Rng, o: PropOpts = {}): THREE.Group {
  const f = defs[name]; if (f) return f({ r: rng ?? new Rng(name), o });
  const g = new THREE.Group(); g.name = name; const m = new THREE.Mesh(new THREE.BoxGeometry(.5, .8, .5), new THREE.MeshStandardMaterial({ color: 0x888888 })); m.position.y = .4; g.add(m); return g;
}
/** Many copies of one variation in as few draw calls as a single prop. */
export function instancedProp(name: PropName, transforms: THREE.Matrix4[], rng?: Rng, o?: PropOpts): THREE.Group {
  const src = prop(name, rng, o), g = new THREE.Group(); g.name = name + '-instanced'; src.updateMatrixWorld(true); const tmp = new THREE.Matrix4(), lights: THREE.Object3D[] = [];
  src.traverse(c => { const m = c as THREE.Mesh; if (!m.isMesh) return; const i = new THREE.InstancedMesh(m.geometry, m.material, transforms.length); transforms.forEach((t, k) => i.setMatrixAt(k, tmp.multiplyMatrices(t, m.matrixWorld))); i.castShadow = m.castShadow; i.receiveShadow = m.receiveShadow; i.renderOrder = m.renderOrder; i.name = m.name; i.userData = { ...m.userData }; i.computeBoundingSphere(); g.add(i); if (m.userData.light) lights.push(i); });
  g.userData = { ...src.userData, lights }; const single = src.userData.setLit; g.userData.setLit = (v: boolean, grp?: string) => { single?.(v, grp); src.traverse(c => { const m = c as THREE.Mesh; if (m.isMesh) for (const l of lights as THREE.Mesh[]) if (l.geometry === m.geometry) l.material = m.material; }); }; return g;
}
