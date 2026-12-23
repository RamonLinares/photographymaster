# Audio

Everything is synthesised: no files, no dependencies. `createAudio()` in `src/audio/audio.ts` returns the `AudioEngine` the game uses.

| File | Contents |
|---|---|
| `dsp.ts` | Filters, noise, modal synthesis, baked rooms, K-weighted loudness. Pure maths, also runs in node |
| `mech.ts` | Shutters, UI, footsteps, objects |
| `voice.ts` | Talkers, laughs, crowds, choirs |
| `nature.ts` | Animals, weather, water, fire, kitchens, vehicles |
| `tunes.ts` | Instruments and original arrangements |
| `bank.ts` | **The registry**: every id with level, carry distance, voice cap and variants; also reverb spaces |
| `ambience.ts` | Per-stage layers and random events |
| `music.ts` | Menu piece, composed bar by bar |
| `library.ts`, `worker.ts` | Rendering in 1-2 workers, 80 MB LRU cache |
| `engine.ts` | Graph, voices, positioning, schedulers |

## Using it from a stage
```ts
ctx.sound('fire', new THREE.Vector3(4, 1, -8), { loop: true, volume: 1 }); // stopped by the game when the stage unloads
const h = ctx.sound('car-loop', car.position, { loop: true });             // then h.move(car.position) in update(): Doppler is automatic
ctx.sound('ball-kick', ball.position);                                     // one-shot; new variant every time
```
- `volume: 1` is the calibrated level at the `ref` distance in the table; inverse-distance falloff beyond it. Start at 1, stay within 0.4..1.5.
- Without `pos` the sound is centred and does not fall off with distance.
- **loop ids** are seamless textures or tunes; played without `loop` they give a faded excerpt. **shot ids** played with `loop: true` repeat at random intervals with changing variants, so `sound('bird-song', tree, { loop: true })` makes a singing tree.
- Unknown ids are silent no-ops.
- Loops are virtualised: only the 18 loudest are real voices, and each id has its own cap. Placing 40 car loops is safe.
- A one-shot whose buffer is not rendered yet is dropped if it would be over 0.3 s late. Likely ids are pre-rendered per stage (`preload` in `ambience.ts`); add yours there.
- Do not call `sound()` every frame. `move()` every frame is fine.
- World sounds dip by 13 dB when `listener()` has not been called for 1.5 s (pause, review).

### Tunes do not stack
If a stage loops `strings`, `band` or `dj`, the ambience's own strings-band-DJ programme stops. `vinyl`, `flute` and `protest` mute the matching ambience layer in the same way. Stop the handle and the ambience takes over again.

## Shutter
`shutter(kind, t)` plays opening and closing as separate, sample-accurate events `t` seconds apart (minimum 3.5 ms). Film SLR adds the wind-on, instant adds the print ejection, medium format adds its motor. A new shot cancels a wind-on in progress. Six variants per kind plus small pitch and level changes.

## Ambience
`setAmbience(stageId, env)`: `wind` drives wind and leaves, `wetness` drives rain and thunder, `reverb` (0..1) scales the stage's room. `crowd-roar` and `crowd-ooh` also swell the stadium bed.

## Checking changes
- `node tools/shot.mjs --html "tests/audio.html?view=shutters" --t 4 --out audio`; views: `shutters`, `world` (`&ids=a,b`), `beds`, `birds`, `small`, `stages`, `music`, `stress`. Opened in a browser, click a plot to hear it.
- `window.__audio` holds the measurements, `__game.audio.stats()` the live voice counts.

## Balance
K-weighted dB (LUFS-like, mono, at the reference distance, before the mixer). Levels are set by the bank, so a changed sound keeps its loudness. The `100 ms` column is the useful one for clicks.

| id | kind | s | 400 ms | 100 ms | whole | peak | ref m | cap | variants |
|---|---|---|---|---|---|---|---|---|---|
| crowd-roar | shot | 7.9 | -17.0 | -16.5 | -23.2 | 0.49 | 35 | 3 | 2 |
| crowd-ooh | shot | 4.5 | -19.0 | -18.0 | -26.4 | 0.40 | 35 | 3 | 2 |
| whistle | shot | 3.0 | -20.0 | -19.3 | -28.7 | 0.20 | 14 | 3 | 4 |
| ball-kick | shot | 0.4 | -27.1 | -21.1 | -27.1 | 0.86 | 6 | 6 | 5 |
| net | shot | 0.9 | -24.0 | -20.1 | -27.6 | 0.25 | 6 | 3 | 3 |
| clap | loop | 7.0 | -21.6 | -19.5 | -23.0 | 0.67 | 10 | 4 | 1 |
| cheer | shot | 4.4 | -20.0 | -19.3 | -24.6 | 0.63 | 12 | 4 | 3 |
| car-pass | shot | 4.6 | -23.0 | -22.4 | -30.0 | 0.21 | 6 | 4 | 4 |
| car-loop | loop | 4.4 | -25.6 | -25.3 | -26.0 | 0.20 | 5 | 6 | 3 |
| horn | shot | 1.7 | -21.0 | -16.7 | -27.3 | 0.42 | 10 | 3 | 4 |
| siren | loop | 8.4 | -20.5 | -20.2 | -22.0 | 0.16 | 16 | 2 | 1 |
| bus-hiss | shot | 1.8 | -24.0 | -19.0 | -30.5 | 0.33 | 6 | 3 | 3 |
| bell-bike | shot | 1.9 | -25.0 | -22.7 | -29.7 | 0.16 | 5 | 3 | 3 |
| crossing | shot | 5.4 | -30.0 | -25.6 | -32.6 | 0.28 | 6 | 2 | 1 |
| train | shot | 11.0 | -21.0 | -19.9 | -23.9 | 0.53 | 14 | 2 | 2 |
| skateboard | loop | 8.0 | -23.4 | -22.3 | -25.0 | 0.37 | 5 | 4 | 1 |
| guitar-busker | loop | 31.3 | -18.4 | -14.4 | -24.0 | 0.63 | 5 | 2 | 1 |
| door | shot | 1.5 | -24.1 | -18.2 | -29.7 | 0.90 | 5 | 3 | 3 |
| espresso | shot | 10.5 | -25.0 | -23.8 | -28.0 | 0.38 | 4 | 2 | 2 |
| steam | shot | 2.1 | -28.0 | -27.4 | -29.5 | 0.11 | 4 | 4 | 3 |
| vinyl | loop | 24.6 | -20.9 | -19.1 | -26.0 | 0.29 | 4 | 2 | 1 |
| glass-clink | shot | 1.6 | -32.6 | -27.0 | -38.6 | 0.17 | 4 | 4 | 5 |
| laugh | shot | 2.5 | -25.0 | -21.7 | -30.4 | 0.35 | 5 | 4 | 6 |
| wok | loop | 11.0 | -22.9 | -21.3 | -25.0 | 0.62 | 4 | 3 | 1 |
| sizzle | loop | 7.0 | -23.6 | -22.3 | -27.0 | 0.74 | 4 | 4 | 1 |
| knife-chop | loop | 9.0 | -22.2 | -19.4 | -25.3 | 0.94 | 4 | 3 | 1 |
| flute | loop | 34.0 | -23.5 | -22.1 | -28.0 | 0.15 | 6 | 1 | 1 |
| megaphone | loop | 19.0 | -16.2 | -15.0 | -21.0 | 0.41 | 9 | 2 | 1 |
| camera-clicks | loop | 9.0 | -19.3 | -18.4 | -26.0 | 0.72 | 5 | 3 | 1 |
| helicopter | loop | 6.0 | -19.5 | -17.5 | -20.0 | 0.85 | 45 | 2 | 1 |
| fire | loop | 9.0 | -22.3 | -20.1 | -24.0 | 0.66 | 5 | 4 | 1 |
| water-hose | loop | 6.0 | -23.6 | -23.0 | -24.0 | 0.21 | 6 | 3 | 1 |
| protest | loop | 9.6 | -18.7 | -16.4 | -22.0 | 0.46 | 14 | 2 | 1 |
| lion-roar | shot | 7.4 | -17.0 | -16.3 | -24.0 | 0.41 | 16 | 2 | 2 |
| elephant-trumpet | shot | 2.4 | -18.0 | -17.8 | -21.8 | 0.32 | 16 | 3 | 3 |
| zebra-bark | shot | 2.5 | -22.0 | -16.9 | -24.3 | 0.31 | 10 | 3 | 3 |
| hooves | loop | 4.1 | -21.9 | -18.8 | -23.0 | 0.64 | 8 | 5 | 2 |
| wings | shot | 1.9 | -25.0 | -23.8 | -29.6 | 0.32 | 5 | 4 | 4 |
| bird-song | shot | 2.4 | -27.0 | -23.1 | -30.1 | 0.08 | 8 | 5 | 9 |
| eagle-cry | shot | 2.3 | -23.0 | -22.7 | -26.7 | 0.11 | 18 | 2 | 3 |
| splash | shot | 1.7 | -22.0 | -17.4 | -28.1 | 0.59 | 6 | 4 | 3 |
| waterfall | loop | 8.0 | -20.5 | -19.8 | -21.0 | 0.42 | 10 | 3 | 1 |
| stream | loop | 9.0 | -24.3 | -22.9 | -26.0 | 0.35 | 5 | 5 | 1 |
| thunder | shot | 8.0 | -19.0 | -15.3 | -26.8 | 0.75 | 60 | 2 | 3 |
| band | loop | 34.3 | -17.9 | -16.2 | -21.0 | 0.42 | 10 | 1 | 1 |
| dj | loop | 31.5 | -18.2 | -15.2 | -20.0 | 0.47 | 11 | 1 | 1 |
| strings | loop | 40.0 | -19.8 | -18.8 | -23.0 | 0.30 | 8 | 1 | 1 |
| speech | loop | 21.0 | -18.2 | -15.6 | -23.0 | 0.45 | 7 | 2 | 1 |
| fireworks | shot | 5.6 | -17.2 | -11.6 | -25.5 | 0.93 | 50 | 5 | 5 |
| confetti | shot | 2.6 | -22.0 | -16.0 | -30.0 | 0.83 | 6 | 4 | 2 |
| bed:crowd | loop | 15.0 | -24.5 | -24.0 | -28.0 | 0.22 | - | - | 1 |
| bed:chant | loop | 9.2 | -24.1 | -22.0 | -28.0 | 0.19 | - | - | 1 |
| bed:wind | loop | 21.0 | -28.7 | -27.8 | -32.0 | 0.16 | - | - | 1 |
| bed:leaves | loop | 19.0 | -29.3 | -28.6 | -32.0 | 0.16 | - | - | 1 |
| bed:rain | loop | 11.0 | -30.1 | -29.6 | -31.0 | 0.18 | - | - | 1 |
| bed:city | loop | 23.0 | -29.2 | -28.5 | -31.0 | 0.15 | - | - | 1 |
| bed:murmur | loop | 17.0 | -28.9 | -26.7 | -32.0 | 0.14 | - | - | 1 |
| bed:market | loop | 19.0 | -28.6 | -27.3 | -31.0 | 0.15 | - | - | 1 |
| bed:crickets | loop | 12.0 | -33.7 | -30.2 | -35.0 | 0.07 | - | - | 1 |
| bed:insects | loop | 10.0 | -35.0 | -33.4 | -37.0 | 0.08 | - | - | 1 |
| bed:room | loop | 8.0 | -41.2 | -39.8 | -42.0 | 0.04 | - | - | 1 |
| shutter:mirrorless | shot | 0.5 | -25.6 | -21.6 | -26.6 | 0.91 | - | - | 6 |
| shutter:dslr | shot | 0.5 | -22.5 | -19.0 | -23.6 | 0.88 | - | - | 6 |
| shutter:leaf | shot | 0.5 | -34.4 | -30.0 | -35.5 | 0.38 | - | - | 6 |
| shutter:film-slr | shot | 1.4 | -22.3 | -19.0 | -25.6 | 0.93 | - | - | 6 |
| shutter:phone | shot | 0.5 | -28.3 | -25.0 | -29.4 | 0.48 | - | - | 6 |
| shutter:instant | shot | 2.0 | -20.9 | -20.5 | -23.1 | 0.72 | - | - | 6 |
| shutter:rangefinder | shot | 0.5 | -28.5 | -25.5 | -29.6 | 0.45 | - | - | 6 |
| shutter:medium | shot | 1.0 | -20.0 | -16.7 | -22.2 | 0.91 | - | - | 6 |
| step:asphalt | shot | 0.4 | -38.9 | -33.0 | -39.1 | 0.14 | - | - | 7 |
| step:grass | shot | 0.4 | -38.5 | -35.0 | -38.7 | 0.07 | - | - | 7 |
| step:wood | shot | 0.4 | -37.4 | -31.5 | -37.6 | 0.28 | - | - | 7 |
| step:gravel | shot | 0.4 | -34.2 | -31.0 | -34.5 | 0.20 | - | - | 7 |
| step:water | shot | 0.6 | -34.8 | -30.0 | -36.5 | 0.17 | - | - | 7 |
| step:snow | shot | 0.4 | -35.1 | -32.5 | -35.3 | 0.12 | - | - | 7 |
| step:sand | shot | 0.4 | -39.8 | -36.0 | -40.0 | 0.04 | - | - | 7 |
| step:tile | shot | 0.4 | -37.9 | -32.0 | -38.1 | 0.28 | - | - | 7 |
| ui:dial | shot | 0.2 | -36.0 | -30.0 | -32.0 | 0.54 | - | - | 4 |
| ui:raise | shot | 0.4 | -38.8 | -34.0 | -39.0 | 0.07 | - | - | 4 |
| ui:lower | shot | 0.4 | -36.9 | -34.0 | -37.1 | 0.09 | - | - | 4 |
| ui:focus | shot | 0.2 | -39.3 | -34.0 | -36.3 | 0.03 | - | - | 4 |
| ui:click | shot | 0.2 | -37.0 | -31.0 | -33.0 | 0.38 | - | - | 4 |
| ui:hover | shot | 0.2 | -45.0 | -39.0 | -41.0 | 0.17 | - | - | 4 |
| ui:back | shot | 0.2 | -38.0 | -32.0 | -34.0 | 0.35 | - | - | 4 |
| ui:success | shot | 1.6 | -28.3 | -27.0 | -33.9 | 0.12 | - | - | 4 |
| ui:level | shot | 3.1 | -26.1 | -24.0 | -30.6 | 0.17 | - | - | 4 |
| ui:error | shot | 0.5 | -32.2 | -29.0 | -33.2 | 0.16 | - | - | 4 |
