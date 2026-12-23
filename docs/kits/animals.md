# animals kit (early version, API stable)
`createAnimal(species, {seed, scale}) -> Animal`, `animalSubject(a, {id, tags, action, velocity})`, `createFlock(species, count, rng, opts)`, `createHerd(species, count, rng, opts)`. See `src/kits/animals.ts`. Move the root yourself at `a.speeds[clip]` m/s along its -Z; call `a.update(dt)`.
