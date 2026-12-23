/** The Ninety: a floodlit night match. The player is an accredited photographer with the touchlines, both goal lines, the tunnel, a corner deck and a stairway into the stand. */
import * as THREE from 'three';
import type { StageDef, Subject } from '../core/types';
import { createSky } from '../kits/sky'; import { prewarmMaterials } from '../kits/materials'; import { lods, stats } from './sports/proxy'; import { prop } from '../kits/props'; import { humanSubject } from '../kits/human';
import { createBowl } from './sports/bowl'; import { createStands } from './sports/crowd'; import { createColours, TIFO } from './sports/tifo'; import { createPeople, FRONT } from './sports/people'; import { Match, type MatchEvent } from './sports/match'; import { MISSIONS } from './sports/missions';
import { adAtlas, adU, createPitch, FloodShadows, Goal, LIGHTS, netMaterial } from './sports/pitch';
import { BALL_R, bowlD, DECK, GANTRY, GANTRY_H, GANTRY_Z, GOAL_H, GOAL_W, groundAt, HL, HW, inTunnel, IX, IZ, LINE_X, LINE_Z, STAIR, TUNNEL } from './sports/layout';

const def: StageDef = {
  id: 'sports', title: 'The Ninety', genre: 'Sports', place: 'Floodlit football stadium', time: 'Night match', tagline: 'Ninety minutes, one frame that tells the story.', description: 'You have the touchline and a full stadium. Freeze the strike, follow the winger, and find the face after the goal.', palette: ['#0d2030', '#2e7d4f', '#dfeaf2'], difficulty: 3, unlockXp: 0,
  recommendedLenses: ['aurelle-70-200', 'halden-400', 'halden-300', 'halden-100-400', 'aurelle-14-24', 'halden-135'], learn: ['genre-sports', 'shutter-speed', 'focus-modes', 'panning', 'decisive-moment'], missions: MISSIONS,
  async build(ctx) {
    lods.length = 0; stats.before = stats.after = 0;
    const { scene, colliders, addSubject } = ctx; await ctx.progress(0.03, 'Collecting your bib'); await prewarmMaterials(['grass', 'concrete', 'metal-painted', 'metal-brushed', 'wood-planks']);
    await ctx.progress(0.1, 'Switching on the floodlights');
    const K = LIGHTS[0], rig = createSky(ctx, { sunElevation: Math.asin(K.y) * 57.29578, sunAzimuth: Math.atan2(K.x, -K.z) * 57.29578, night: true, moon: false, clouds: 0.12, cloudType: 'cirrus', stars: 0.09, cityGlow: 0.35, sunIntensity: 2.7, envIntensity: 1, fogDensity: 0.0011, fogColor: 0x24303c, shadowRange: 90, seed: 5 }); rig.sun.color.set(0xf3f7ff);
    for (const [i, k] of [1.8, 1.6, 1.6].entries()) { const l = new THREE.DirectionalLight([0xeef4ff, 0xf6f8ff, 0xeaf2ff][i], k); l.position.copy(LIGHTS[i + 1]).multiplyScalar(100); scene.add(l); } scene.add(new THREE.HemisphereLight(0xc4d4ec, 0x3c5230, 0.95));
    { const l = new THREE.PointLight(0xfff1dc, 130, 15, 1.6); l.position.set(-21.5, 5.2, 38.6); scene.add(l); } // the camera light the broadcaster keeps on the front row
    adU.tAds.value = adAtlas(); const pitch = createPitch(); scene.add(pitch);
    await ctx.progress(0.18, 'Pouring forty thousand seats'); const bowl = createBowl(ctx); scene.add(bowl.group);
    await ctx.progress(0.34, 'Letting the supporters in'); const stands = createStands(ctx, FRONT.map(([x, z]) => ({ x, z, r: 0.62 }))); scene.add(stands.group); const colours = createColours(ctx.rng.fork('colours')); scene.add(colours.group);
    await ctx.progress(0.55, 'Naming the line-ups'); const team = new THREE.Group(); team.name = 'teams'; scene.add(team); const match = new Match(ctx.rng.fork('match'), team, 'hero');
    await ctx.progress(0.75, 'Filling the dugouts'); const people = createPeople(ctx, match);
    await ctx.progress(0.92, 'Hanging the nets'); const net = netMaterial(), post = new THREE.MeshStandardMaterial({ color: 0xf4f5f3, roughness: 0.35 }); const goals = [new Goal(1, net, post), new Goal(-1, net, post)]; for (const g of goals) scene.add(g.group);
    const ball = prop('football', ctx.rng); const ballRoot = new THREE.Group(); ball.position.y = -BALL_R; ballRoot.add(ball); ball.traverse(o => { o.castShadow = true; }); scene.add(ballRoot); const shadows = new FloodShadows(34); scene.add(shadows.mesh);
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const f = prop('corner-flag', ctx.rng, { color: 0xd8202a }); f.position.set(x * HL, 0, z * HW); f.rotation.y = x > 0 ? 0.4 : 2.6; f.traverse(o => { o.castShadow = true; }); scene.add(f); const b = new THREE.Box3(new THREE.Vector3(x * HL - 0.3, 0, z * HW - 0.3), new THREE.Vector3(x * HL + 0.3, 1.52, z * HW + 0.3)); addSubject({ id: `flag${x}${z}`, label: 'Corner flag', kind: 'object', tags: ['corner-flag'], interest: 0.2, bounds: o => o.copy(b), focus: o => o.set(x * HL, 1.3, z * HW) }); }
    // the line nobody crosses without boots: a tall collider that sight lines ignore
    colliders.box(0, 0, LINE_X, LINE_Z);

    // ---------------------------------------------------------------- subjects
    for (const p of match.all) { const home = p.team === 0; const base = p.team === 2 ? ['referee', 'official'] : ['player', home ? 'home' : 'away', 'floodlit', p.role === 'GK' ? 'goalkeeper' : p.role === 'LW' || p.role === 'RW' ? 'winger' : p.role === 'ST' ? 'striker' : 'outfield']; const s: Subject = humanSubject(p.h, { id: `p${p.team}${p.role}`, label: p.team === 2 ? (p.role === 'REF' ? 'Referee' : 'Assistant referee') : p.role === 'GK' ? 'Goalkeeper' : p.role === 'LW' || p.role === 'RW' ? 'Winger' : p.role === 'ST' ? 'Striker' : 'Player', tags: base, interest: p.team === 2 ? 0.4 : 0.8, action: () => p.action(match.t), velocity: o => o.set(p.vx, 0, p.vz).clampLength(0, p.speed + 0.01) }); addSubject(s); let last = ''; ctx.onUpdate(() => { const x = p.extra + (p.carrying ? '+' : ''); if (x !== last) { last = x; s.tags = [...base, ...(p.extra ? [p.extra] : []), ...(p.carrying ? ['on-ball'] : [])]; } }); }
    addSubject({ id: 'ball', label: 'Ball', kind: 'object', tags: ['ball'], interest: 0.35, bounds: o => o.setFromCenterAndSize(match.ball, BS), focus: o => o.copy(match.ball), velocity: o => o.copy(match.ballV), root: ballRoot }); const BS = new THREE.Vector3(0.22, 0.22, 0.22);
    const tifoB = new THREE.Box3(new THREE.Vector3(IX + 2, 3, -TIFO.z), new THREE.Vector3(IX + 18, 11.5, TIFO.z));
    const zoom = () => (ctx.camera as THREE.PerspectiveCamera).projectionMatrix.elements[5]; // a landmark must not pull the autofocus from a player in a tele shot
    const mark = (id: string, label: string, tags: string[], interest: number, b: THREE.Box3, f?: THREE.Vector3) => addSubject({ id, label, kind: 'landmark', tags, interest, bounds: o => o.copy(b), focus: o => f ? o.copy(f) : b.getCenter(o) }); const B = (a: number[], c: number[]) => new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...c));
    { const b = B([-HL, 0, -HW], [HL, 0.1, HW]); addSubject({ id: 'pitch', label: 'Stadium', kind: 'landmark', tags: ['pitch', 'stadium', 'night', 'crowd'], interest: 0.75, bounds: o => o.copy(b), focus: o => o.set(0, 0.1, 0), visible: () => ctx.camera.position.y > 2.9 && zoom() < 2.7 }); } for (const s of [-1, 1]) { mark(`goal${s}`, 'Goal', ['goal'], 0.3, B([Math.min(s * HL, s * (HL + 2)), 0, -GOAL_W / 2], [Math.max(s * HL, s * (HL + 2)), GOAL_H, GOAL_W / 2])); mark(`screen${s}`, 'Scoreboard', ['scoreboard', 'neon'], 0.4, B([s * (IX + 13) - 0.4, 22.6, -8.8], [s * (IX + 13) + 0.4, 30.4, 8.8])); } addSubject({ id: 'tifo', label: 'Tifo', kind: 'landmark', tags: ['tifo', 'crowd', 'fan-display'], interest: 0.75, bounds: o => o.copy(tifoB), focus: o => tifoB.getCenter(o), visible: () => colours.tifo > 0.15 && zoom() < 5.5, action: () => ({ name: 'tifo', intensity: colours.tifo }) }); mark('tunnel', 'Players’ tunnel', ['tunnel'], 0.35, B([-3, 0, IZ - 0.4], [3, 3.2, IZ + 0.4])); bowl.masts.forEach((m, i) => mark(`mast${i}`, 'Floodlights', ['floodlight', 'night', 'lamp'], 0.4, new THREE.Box3().setFromCenterAndSize(m, new THREE.Vector3(9, 7, 7))));

    // ---------------------------------------------------------------- match events -> sound, crowd, benches, screens
    let mood = 0.25, moodA = 0.25, flash: { t: number; s: string } | null = null, ooh = -9; const P0 = new THREE.Vector3(); const far = (x: number, y: number, z: number) => P0.set(x, y, z).clone();
    match.onEvent = (e: MatchEvent, tm, at) => {
      people.on(e, tm); const d = tm === 0 ? 1 : -1;
      if (e === 'kickoff') colours.raise(); if (e === 'kickoff' || e === 'whistle') ctx.sound('whistle', match.officials[0].h.headWorld(new THREE.Vector3()), { volume: 1 }); else if (e === 'pass') ctx.sound('ball-kick', at, { volume: 0.7 }); else if (e === 'kick') ctx.sound('ball-kick', at, { volume: 1 }); else if (e === 'shot') ctx.sound('ball-kick', at, { volume: 1.35 }); else if (e === 'header') ctx.sound('ball-kick', at, { volume: 0.6, rate: 0.8 });
      else if (e === 'save') { ctx.sound('crowd-ooh', far(d * -55, 12, 0), { volume: 1.1 }); ooh = match.t; mood = Math.max(mood, 0.55); moodA = Math.max(moodA, 0.5); } else if (e === 'goal') { ctx.sound('net', at, { volume: 1.2 }); ctx.sound('crowd-roar', far(tm ? -60 : 60, 12, 0), { volume: tm ? 0.7 : 1.3 }); ctx.sound('cheer', far(tm ? -58 : 10, 4, tm ? -10 : 46), { volume: 1 }); if (tm) moodA = 1; else mood = 1; flash = { t: match.t, s: 'GOAL!' }; } else if (e === 'tackle') { ctx.sound('crowd-ooh', far(at.x, 6, Math.sign(at.z) * 50), { volume: 0.8 }); mood = Math.max(mood, 0.45); } else if (e === 'corner') { ctx.sound('clap', far(at.x, 4, at.z * 1.4), { volume: 1 }); mood = Math.max(mood, 0.4); }
    }; void ooh;
    const v = new THREE.Vector3(); let warn = -99, wetT = 0;
    const update = (dt: number, t: number) => {
      match.viewer.copy(ctx.player.position); match.update(dt); ballRoot.position.copy(match.ball); ballRoot.quaternion.copy(match.ballQ); for (const g of goals) g.deform(match.netHit, match.ball, t); adU.adT.value += dt; if (flash && match.t - flash.t > 7) flash = null; adU.adGoal.value = flash ? 1 : 0;
      const danger = Math.max(0, (Math.abs(match.ball.x) - 20) / 32) * 0.3; const base = 0.16 + danger, dA = match.poss ? danger : 0; mood += (base - mood) * (1 - Math.exp(-dt * 0.22)); moodA += (0.2 + dA - moodA) * (1 - Math.exp(-dt * 0.22)); stands.setMood(mood, moodA); stands.update(dt); colours.update(dt, Math.max(mood, moodA)); people.update(dt, ctx.camera.position); for (const l of lods) l.select(ctx.camera); for (const c of bowl.cones) c.userData.update?.(dt);
      const s = Math.floor(match.t); bowl.screen.draw({ clock: `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, score: [...match.score], flash: flash?.s ?? null });
      shadows.begin(); for (const p of match.all) shadows.person(p.h); shadows.person(people.coaches[0].h); shadows.person(people.coaches[1].h); shadows.ball(match.ball); shadows.end(); rig.update(dt, v.copy(ctx.player.position)); void wetT;
      const p = ctx.player.position; if (Math.abs(p.x) < LINE_X + 0.36 && Math.abs(p.z) < LINE_Z + 0.36 && ctx.player.speed > 0.4 && t - warn > 45) { warn = t; ctx.toast('Steward: “Behind the dashed line, please. That is as close as the bib gets you.”'); }
    };
    await ctx.progress(1, 'Kick-off');
    const inst = {
      spawn: { x: 0, z: 45.4, yaw: 0 }, env: { ev100: 9, wind: 0.15, wetness: 0, ambience: 'sports', reverb: 0.55 }, groundHeight: groundAt, bounds: { minX: -IX + 0.4, maxX: IX - 0.4, minZ: -IZ + 0.4, maxZ: GANTRY_Z + 3 }, update, sports: { match, people, stands, bowl, stats },
      surface: (x: number, z: number) => inTunnel(x, z) ? 'tile' as const : z > STAIR.z0 && Math.abs(x - STAIR.x) < 6 || Math.abs(x - DECK.x) < DECK.hs && Math.abs(z - DECK.z) < DECK.hs ? 'wood' as const : Math.abs(x) < 57.9 && Math.abs(z) < 38.3 ? 'grass' as const : bowlD(x, z) < 0 ? 'asphalt' as const : 'tile' as const,
      viewpoints: [
        { name: 'spawn', x: 0, z: 45.4, yaw: 0, pitch: 0.07 }, { name: 'touchline', x: 4, z: 36.4, yaw: 0.75, pitch: 0.06 }, { name: 'gantry', x: 26.5, z: GANTRY_Z + 0.5, yaw: 0.35, pitch: -0.1, fov: 70 }, { name: 'behind-goal', x: 58, z: 6, yaw: Math.PI / 2 - 0.15, pitch: 0.05 }, { name: 'corner-deck', x: DECK.x + 0.3, z: DECK.z - 0.8, yaw: -Math.PI / 4 - 0.25, pitch: -0.02 }, { name: 'benches', x: -5.5, z: 36.4, yaw: 2.15, pitch: 0 }, { name: 'press-row', x: -57, z: 4.5, yaw: Math.PI + 0.35, pitch: -0.05, fov: 50 }, { name: 'far-side', x: 8, z: -37.4, yaw: Math.PI + 0.25, pitch: 0.12 }, { name: 'corner-flag', x: 54.8, z: 36.6, yaw: 0.95, pitch: 0.03 }, { name: 'front-row', x: -21.3, z: 39.6, yaw: Math.PI, pitch: 0.08, fov: 45 },
      ],
      dispose() { for (const t of match.wear) t.dispose(); adU.tAds.value?.dispose(); adU.tAds.value = null; stands.dispose(); rig.dispose(); for (const l of lods) l.dispose(); lods.length = 0; },
    }; void GANTRY; void TUNNEL; return inst;
  },
};
export default def;
