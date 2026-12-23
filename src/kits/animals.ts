/** Animals kit: public API. See docs/kits/animals.md */
import './animals/species/elephant'; import './animals/species/ungulates'; import './animals/species/carnivores'; import './animals/species/hides';
import { createSkinned, animalSubject, speciesIds, buildSpecies, type Animal, type ClipOpts } from './animals/animal';
export type { Animal, ClipOpts }; export { animalSubject, speciesIds, buildSpecies };
export function createAnimal(species: string, o: { seed?: number; scale?: number } = {}): Animal { return createSkinned(species, o); }
