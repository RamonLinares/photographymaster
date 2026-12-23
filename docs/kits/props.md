# Props, cameras, vehicles, food

Everything is procedural (no assets), metres, base on y = 0, front faces **-Z**. Surfaces share one "uber" material family (per-vertex colour / roughness / metal / clearcoat / translucency + a 26-layer detail array + decal atlas), so a prop is normally **1-3 draw calls** whatever its complexity.

```ts
import { prop, instancedProp, createCamera3D, PROP_NAMES } from './kits/props';
import { createVehicle, VEHICLE_KINDS } from './kits/vehicles';
import { createFood, FOOD_KINDS } from './kits/food';

prop(name, rng?, { color?, accent?, text?, lit?, length?, variant? }): THREE.Group
instancedProp(name, matrices: Matrix4[], rng?, opts?): THREE.Group      // N copies for the draw calls of one
createCamera3D(body: CameraBody, lens: Lens): THREE.Group               // real scale, origin = body centre
createVehicle(kind, rng, { color?, accent?, text?, driver?, beam?, lite? }): Vehicle
createFood(kind, rng?, { color? }): THREE.Group
```

## Props
Names: see `src/kits/props/names.ts` (`PROP_NAMES`), grouped by theme: street, bikes & personal, cafe & interior, market & festival (incl. `food-truck`), stage & music, press / protest / emergency, sports, wedding & event, wild & camp, `camera-body`, `softbox`.

`group.userData`
| key | meaning |
|---|---|
| `setLit(on, group?)` | switch emissive parts. `traffic-light` / `pedestrian-light` also have `setState(...)` |
| `lights` | the emissive meshes |
| `lightPos, lightColor, lightIntensity, lightDir` | where to put a real light, if the stage can afford one (none is created here) |
| `seat, top, grip, mount, steamPos, counter` | local anchors (arrays `[x,y,z]` or a height) for people, items, hands, steam |

Tips
- Same seed = same prop. Build once and use `instancedProp` for chairs, barriers, cones, lamps, bottles. The build cost (2-15 ms each) is on the CPU, so do it while loading.
- `text` works on signs, awnings, banners, neon, menus, boxes, ad boards. `length` stretches awnings, barriers, bunting, string lights, trusses, counters.
- `Object3D.clone()` drops `userData.setLit`; prefer `instancedProp`.
- Shared materials/textures carry `userData.shared = true`: do not dispose them.

## Cameras
All bodies and lenses in `src/data` are modelled from their `cls`, `shape`, `color`, `accent`, and `length`, `diameter`, `cls`, apertures. `userData.lensAxis`, `userData.lensFront` (Vector3), `userData.length`. 10k-60k triangles, up to ~100k for the big white telephotos, 2-3 draw calls, 10-40 ms: rebuild only when the gear changes.
Best angles: yaw 145-160 deg, pitch 15-25 deg for the front; yaw 25 deg for the back.

## Vehicles
`Vehicle { root, kind, length, width, height, wheelRadius, headlights: Vector3[], setLights(head, brake, siren?), setHazard(on), steer(rad), update(dt, speed) }`
- 3-6 draw calls (body, glass, lamps, instanced wheels, sometimes a second decal page). Geometry is cached per kind + colour + options: with no `color` there are 6 variants per kind, so 20 cars cost at most 6 builds.
- 20-45k triangles; **pass `lite: true` for traffic and parked cars further than ~15 m** (roughly half).
- Lamps have their own uniform per vehicle. `beam: true` adds additive headlight cones for night scenes (one extra call per headlight). For light on the road, put SpotLights at `headlights`.
- `update` is deterministic: wheels, sirens and hazards only advance with `dt`. Call it for parked cars only while a siren or hazard is on.

## Food
Kinds: `FOOD_KINDS` (24 dishes + plate, bowl, cutlery, chopsticks, glass, napkin, teapot, bottle).
- `userData.steamPos: Vector3 | undefined` (undefined = served cold), `userData.height`.
- Different seeds change garnish, fillings, colours, latte art, cake flavour and cocktail type. `cocktail`, `wine`, `glass`: `color` = drink; `plate`, `bowl`, `teapot`, `coffee-latte`: `color` = glaze.
- 1-2 draw calls but dense (20-90k triangles, `paella` and `fruit-platter` more). Place 6-12 hero dishes, and instance the geometry for background tables.
- Photographs best with a low side or back light (translucent herbs, fish, citrus) and a 70-100 mm lens at 0.4-0.6 m.

## Test page
`/tests/props.html?n=bench,bike` | `?v=taxi,police&night&head&brake&siren` | `?f=ramen,pizza&pitch=40&zoom=1.6` | `?c=aurelle-meridian&l=aurelle-85`. Other keys: `yaw pitch cols zoom ox oy lit color text variant seed dof parts`. `window.__report` lists draw calls, triangles and size.
