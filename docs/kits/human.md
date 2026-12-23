# People kit

`src/kits/human.ts` (people), `src/kits/crowd.ts` (instanced crowds), `src/kits/hero.ts` (the photographer).
Everything is generated in code. All state advances only through `update(dt)`; the same seed gives the same person.
Test page: `tests/human.html?m=portrait|body|views|zoom|clips|seeds|outfits|crowd|hero|expr|perf`.

## API

```ts
createHuman({ seed, sex?, age?: 'child'|'young'|'adult'|'old', height?, build?: 0..1, skin?: 0..1,
  hair?: { style, color }, beard?, glasses?, outfit?: Outfit, lod?: 'hero'|'mid'|'far', eyes?, makeup? }): Human
Outfit = { kind, colors?, number?, name?, hat?, bag?, scarf?, variant?: 0..5, hatColor?, numberColor?, stripes? }

human.setClip(name, { fade?, speed?, phase?, once? })
human.clip / clipTime / clipPhase (0..1) / clipDone / clipSpeed (m/s at which the feet do not slide)
human.update(dt)
human.setExpression('neutral'|'smile'|'laugh'|'shout'|'sad'|'surprise'|'sing'|'angry'|'effort', weight?)
human.lookAt(worldPoint | null, weight?)
human.attach(object, 'left'|'right'|'head'|'back'|'chest'|'hips') / detach(object)
human.headWorld(v) / handWorld(side, v) / footWorld(side, v) / facing(v) / bounds(box) / dispose()
human.poseHook = pose => {}      // advanced: edit pose channels each frame

new Walker(human, path, { speed, loop, clip?, idle?, ground?, start?, pingpong? }).update(dt, colliders?, playerView?)
humanSubject(human, { id, label, tags, interest, action?, velocity?, visible? }): Subject

createCrowd(rng, { positions: {x,y,z,yaw}[], mode: 'stand'|'sit'|'cheer'|'dance'|'walk',
  palette?, outfit?: 'mixed'|'fans'|'smart'|'summer', women?, walkLength?, nearPx?, castShadow? })
  → { object, update(dt), setEnergy(0..1), count }

createHero(gear) → { root, update(dt, player, gear) }
```

Front is -Z at rotation 0. `Walker.update` already calls `human.update`; do not call both.
`humanSubject` reports the clip as an action whose intensity peaks at the clip's `peak` phase, so scoring
decisive moments works without extra code.

## Cost

Measured on the development Mac while other agents were also using it.

| | triangles | draw calls | 30 people created |
|---|---|---|---|
| hero | 21k bald, 26-30k typical (**over the 25k target**) | 4-5 | 2.0-2.2 s (**target was under 2 s**) |
| mid | about 11k | 4-5 | 1.25-1.35 s |
| far | about 3.4k | 4 | 1.0 s |

- About 0.75 s of every creation figure is one-off texture and rig setup for the first person. After that a hero costs about 45 ms.
- `update` costs about 0.01 ms per person.
- Shadows add another draw per mesh.
- Crowd: 4 instanced draws plus 2 for shadows, whatever the size. 2,400 people build in about 33 ms.
- LOD is fixed at creation. Suggested use (by eye, not measured): `hero` for people the player will photograph up close, `mid` beyond roughly 8 m, `far` beyond roughly 25 m, `createCrowd` for stands and audiences.

## Clips

`peak` is the decisive-moment phase. `v` is the no-slide ground speed in m/s for a 1.75 m person.

| group | clips |
|---|---|
| standing | idle, idle_shift, phone, text, talk, talk_big (peak .24), laugh (.36), listen, point (.40), wave (.40), crouch |
| moving | stroll v0.9, walk v1.35, walk_brisk v1.85, run v3.5, sprint v7.2 (.44), umbrella_walk v1.25, carry v1.1, push v0.95, skate v3.6, bike v5 |
| seated | sit, sit_talk, sit_drink (.50), sit_type, sit_read |
| crowd | clap (0), cheer (.42), jump_cheer (.50), dance, dance2, headbang (.45) |
| music | guitar, bass, drums (0), keys, sing (.62) |
| football | dribble v3 (.50), kick (.52), header (.50), gk_idle, gk_dive (.42), slide (.46), celebrate (.42) |
| news | raise_sign (.40), march v1.05, chant (.35), megaphone, speech (.50), interview, photograph |
| food | cook_wok (.42), chop (.50), plate, serve, drink (.48) |
| wedding | kiss (.50), hug (.45), bouquet_toss (.55), waltz |
| other | paint, water_hose |

## Tips

- Seats: put the root under the hips. Seat height is about 0.46 m.
- Held props: in the hand frame +Y points to the thumb side and -Z along the fingers.
- `kick`: the ball is struck about 0.58 m ahead, 0.06 m right and 0.10 m up from the root.
- `gk_dive` goes to the keeper's right (+X at rotation 0). There is no left-hand version, so aim the shot to that side.
- One-shot actions: `setClip('kick', { once: true })`, then wait for `clipDone`.
- Two-person clips (`kiss`, `hug`, `waltz`): face the two people towards each other.
- Portraits look best at 85 mm or longer with a key light 30-60 degrees off the lens axis.
- Give neighbours different seeds and `variant`s. A smile at weight 0.5-0.7 looks more natural than 1.

## Known limits

- Short hair shows blunt card tips in tight close-ups. Long hair has a slightly patchy sheen near the parting.
- Sleeves crease sharply at the armpit when arms are folded.
- Striped tops do not line up between sleeve and body.
- No outfit passes a triangle budget check automatically; count them if a stage has many heroes.
- Crowd people have painted, simple faces. Keep them more than about 8 m from a long lens.
