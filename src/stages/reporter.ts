/** REPORTER · "Front Page": a news day in Assembly Square. World in reporter/world.ts, cast in reporter/people.ts, fire & water in reporter/fx.ts. */
import * as THREE from 'three'; import type { StageDef, StageInstance, Subject } from '../core/types';
import { createSky } from '../kits/sky'; import { archUniforms } from '../kits/architecture'; import { createWater } from '../kits/water';
import { buildWorld, FOUNTAIN, ground, TERRACE, Y0 } from './reporter/world'; import { buildPeople } from './reporter/people'; import { aim, createCloudBreaks, createFire, Spray, sunGap } from './reporter/fx'; import { MISSIONS } from './reporter/missions';

const def: StageDef = {
  id: 'reporter', title: 'Front Page', genre: 'Reportage', place: 'Civic square', time: 'Breaking news', tagline: 'Be accurate, be early, be there.',
  description: 'A climate and housing march enters Assembly Square while the council takes questions on the steps of city hall and smoke rises over Tanner Street. Three stories, one photographer. The picture desk will tell you what is coming; you decide where to stand.',
  palette: ['#23282e', '#7e8b96', '#cf3a2b'], difficulty: 2, unlockXp: 0, recommendedLenses: ['aurelle-24-70', 'brevik-35', 'aurelle-70-200', 'aurelle-85', 'velmora-24-240'], learn: ['genre-reporter', 'decisive-moment', 'consent-ethics', 'lines-and-layers', 'shutter-speed', 'focal-length'], missions: MISSIONS,
  async build(ctx) {
    const { scene } = ctx; await ctx.progress(0.01, 'Checking the forecast: cloud, then sun'); archUniforms.kStreet.value = 60;
    const rig = createSky(ctx, { sunElevation: 36, sunAzimuth: 135, turbidity: 3.6, seed: 7, fogDensity: 0.0016, shadowRange: 56, clouds: 0.36, cloudType: 'overcast', envIntensity: 0.72, skyIntensity: 0.72, sunIntensity: 4.3 }); const breaks = createCloudBreaks(rig.sunDir); scene.add(breaks.object); rig.sun.color.lerp(new THREE.Color(1, 0.9, 0.76), 0.5); const sun0 = rig.sun.intensity;
    const W = await buildWorld(ctx); W.fireLight.userData.sun = 1; const fire = createFire(scene, ctx.quality.density);
    // fountain
    const { x: fx, z: fz, r: fr } = FOUNTAIN; const water = createWater({ size: fr * 2, cx: fx, cz: fz, level: Y0 + 0.5, shape: Array.from({ length: 48 }, (_, i) => ({ x: fx + Math.cos(i / 48 * 6.2832) * (fr - 0.04), z: fz + Math.sin(i / 48 * 6.2832) * (fr - 0.04) })), color: 0x2f4a46, clarity: 0.9, depth: 0.4, waves: 0.35, reflection: 'env', renderer: ctx.renderer, scene }); scene.add(water.mesh);
    const jets = new Spray({ count: Math.round(2600 * Math.min(1.1, ctx.quality.density)), life: 0.98, size: 0.0085, color: new THREE.Color(0.85, 0.9, 0.95), spread: 0.16, emitters: 10, seed: 3, drag: 0.7, opacity: 0.75, floor: Y0 + 0.5 }); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.2832; jets.p0[i].set(fx + Math.cos(a) * (fr - 0.35), Y0 + 0.62, fz + Math.sin(a) * (fr - 0.35)); aim(jets.p0[i], new THREE.Vector3(fx + Math.cos(a) * 1.35, Y0 + 0.5, fz + Math.sin(a) * 1.35), 0.95, jets.v0[i]); } scene.add(jets.object);
    const P = await buildPeople(ctx, W);

    // ---------- things worth photographing ----------
    const thing = (id: string, label: string, kind: Subject['kind'], tags: string[], interest: number, box: THREE.Box3, face?: THREE.Vector3, span = 0) => { const c = box.getCenter(new THREE.Vector3()); const visible = span ? () => c.distanceTo(ctx.camera.position) * Math.tan(ctx.camera.fov * 0.00873) * 3 > span : undefined; // a facade you stand in front of is a background, not a subject (it would steal the autofocus)
      ctx.addSubject({ id, label, kind, tags, interest, visible, bounds: o => o.copy(box), focus: o => o.copy(face ?? c) }); };
    const B = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    thing('hall', 'City hall', 'landmark', ['city-hall', 'architecture', 'landmark'], 0.55, W.hall, new THREE.Vector3(0, 7, -37), 34); thing('statue', 'The Messenger statue', 'landmark', ['statue', 'fountain', 'landmark'], 0.5, W.statueBox); thing('fountain', 'Fountain', 'object', ['fountain', 'water'], 0.35, B(fx - fr, 0.1, fz - fr, fx + fr, 2.2, fz + fr)); thing('burning', 'Burning workshop', 'landmark', ['fire', 'glow', 'emergency'], 0.75, W.fireBox, new THREE.Vector3(71.1, 2, 13.4), 14); thing('smoke', 'Smoke column', 'object', ['smoke', 'fire'], 0.35, B(62, 10, 7, 76, 24, 15)); thing('cafe', 'Café Lumen', 'landmark', ['cafe', 'shop'], 0.25, B(-42, 0.2, -5, -39, 4.2, 7));
    for (const [k, l, t] of [['engine', 'Fire engine', ['fire', 'emergency', 'engine']], ['ambulance', 'Ambulance', ['emergency', 'fire']], ['van', 'News van', ['press', 'tv', 'van']], ['police', 'Police car', ['police']]] as const) thing('v-' + k, l, 'vehicle', [...t], 0.4, new THREE.Box3().setFromObject(W.vehicles[k].root));

    // ---------- sound ----------
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z); ctx.sound('protest', V(-4, 1.6, -6), { loop: true, volume: 0.9 }); ctx.sound('megaphone', V(-4, 2, -13.6), { loop: true, volume: 0.8 }); ctx.sound('speech', V(0, TERRACE + 1.5, -32), { loop: true, volume: 0.9 }); ctx.sound('camera-clicks', V(0, TERRACE + 1.4, -30), { loop: true, volume: 0.8 }); ctx.sound('fire', V(71, 3, 13), { loop: true, volume: 1.3 }); ctx.sound('fire', V(70, 7, 13), { loop: true, volume: 1 }); ctx.sound('water-hose', V(66, 1.2, 7), { loop: true }); ctx.sound('water-hose', V(73.6, 1.2, 7), { loop: true, volume: 0.8 }); ctx.sound('stream', V(fx, 0.8, fz), { loop: true, volume: 0.9 }); ctx.sound('car-loop', V(59, 1, 4), { loop: true, volume: 0.5 });

    const cam = ctx.camera; let time = 0;
    const inst: StageInstance & { spots: typeof P.at } = {
      spots: P.at, spawn: { x: 4.4, z: 15.6, yaw: 0.3 }, env: { ev100: 13, wind: 0.25, wetness: 0.12, ambience: 'reporter', reverb: 0.35 }, groundHeight: ground, bounds: { minX: -59.5, maxX: 101.5, minZ: -66, maxZ: 70 },
      surface: (x, z) => z < -25 && Math.abs(x) < 19 ? 'tile' : 'asphalt',
      update(dt, t) { time += dt; const s = sunGap(time + 8); rig.sun.intensity = sun0 * s; W.fireLight.userData.sun = s; rig.update(dt, ctx.player.position); W.update(dt, cam.position); fire.update(dt, cam.position); breaks.update(dt); W.fireLight.intensity = 110 * fire.flicker; W.doorLight.intensity = 90 * fire.flicker; water.update(dt); jets.update(dt); P.update(dt, t); },
      viewpoints: [
        { name: 'spawn', x: 4.4, z: 15.6, yaw: 0.3, pitch: 0.05 }, { name: 'establishing', x: 1.5, z: 20, yaw: 0.02, pitch: 0.09 }, { name: 'rally', x: -1.2, z: -5.2, yaw: 0.32, pitch: 0.03 }, { name: 'police-line', x: -12.2, z: -15.4, yaw: -1.9, pitch: 0 }, { name: 'press', x: 2.6, z: -26.6, yaw: 0.42, pitch: 0.08 }, { name: 'from-the-steps', x: 5.5, z: -35.5, yaw: PI_(172), pitch: -0.14 },
        { name: 'standup', x: 18.8, z: -14.3, yaw: 0.66, pitch: 0.08 }, { name: 'tanner-street', x: 43.5, z: 6.4, yaw: -PI_(91), pitch: 0.05 }, { name: 'fire-front', x: 77.6, z: 2.6, yaw: PI_(150), pitch: 0.08 }, { name: 'fire-east', x: 88, z: 7.8, yaw: PI_(92), pitch: 0.06 }, { name: 'neighbours', x: 81.8, z: 4.6, yaw: 0.05, pitch: -0.1 }, { name: 'march-avenue', x: -10.6, z: 40, yaw: PI_(168), pitch: 0 }, { name: 'west-cafe', x: -31, z: -3, yaw: PI_(118), pitch: 0.05 }, { name: 'fountain', x: 18.5, z: 13, yaw: 0.72, pitch: 0.1 } ],
      dispose() { P.dispose(); W.dispose(); rig.dispose(); water.dispose(); },
    }; return inst;
  } };
function PI_(deg: number) { return deg * Math.PI / 180; }
export default def;
