/** What each stage sounds like when nothing in particular happens. Levels are dB on top of the calibrated bank. */
export interface Layer { id: string; db: number; /** two copies half a loop apart, panned: wide stereo from a mono loop */ wide?: boolean; pan?: number; wet?: number; rate?: number; /** follow an EnvSpec value */ by?: 'wind' | 'wetness'; /** slow level wander, dB */ sway?: number; /** follows the crowd energy */ swell?: number; /** muted while the stage itself plays a tune with this tag */ tune?: string; /** seconds on / off, cross-faded */ cycle?: [on: number, off: number, first: number] }
export interface Event { id: string; /** seconds between events */ every: [number, number]; db: [number, number]; /** metres */ dist: [number, number]; /** height, m */ up?: [number, number]; variants?: number[]; rate?: [number, number]; burst?: [number, number]; /** also kicks the crowd energy */ kick?: number; by?: 'wetness'; tune?: string }
export interface Ambience { layers: Layer[]; events: Event[]; /** a sequence of tunes that hand over to each other (seconds each) */ programme?: { id: string; db: number; hold: number; bridge?: string[] }[]; /** sounds the stage is likely to trigger: rendered early */ preload: string[] }

export const AMBIENCE: Record<string, Ambience> = {
  sports: {
    layers: [{ id: 'bed:crowd', db: 0, wide: true, sway: 2, swell: 6 }, { id: 'bed:chant', db: -3, wet: 1.2, sway: 1.5, cycle: [38, 34, 14] }, { id: 'bed:wind', db: -8, wide: true, by: 'wind' }],
    events: [{ id: 'crowd-ooh', every: [24, 55], db: [-7, -3], dist: [35, 55], up: [6, 14], kick: 0.6 }, { id: 'crowd-roar', every: [75, 150], db: [-5, -2], dist: [35, 50], up: [6, 14], kick: 1 }, { id: 'clap', every: [16, 40], db: [-6, -2], dist: [18, 30], up: [4, 10] }, { id: 'whistle', every: [35, 80], db: [-6, -3], dist: [28, 45], variants: [0, 1] }, { id: 'horn', every: [60, 120], db: [-10, -6], dist: [40, 60], variants: [2], rate: [0.7, 0.8], up: [8, 14] }],
    preload: ['whistle', 'ball-kick', 'net', 'crowd-roar', 'crowd-ooh', 'cheer', 'clap'],
  },
  street: {
    layers: [{ id: 'bed:city', db: 0, wide: true, sway: 1.5 }, { id: 'bed:rain', db: 0, wide: true, by: 'wetness', sway: 1 }, { id: 'bed:murmur', db: -5, wide: true, sway: 2 }],
    events: [{ id: 'car-pass', every: [5, 13], db: [-6, -1], dist: [9, 20] }, { id: 'horn', every: [16, 48], db: [-8, -3], dist: [28, 75] }, { id: 'crossing', every: [28, 50], db: [-3, 0], dist: [10, 20], up: [2, 3] }, { id: 'siren', every: [90, 200], db: [-10, -7], dist: [70, 110] }, { id: 'train', every: [80, 160], db: [-7, -4], dist: [35, 60], up: [5, 9] }, { id: 'bus-hiss', every: [30, 70], db: [-4, 0], dist: [10, 22] }, { id: 'bell-bike', every: [45, 110], db: [-4, 0], dist: [8, 18] }, { id: 'laugh', every: [30, 80], db: [-7, -3], dist: [8, 18], up: [1.6, 1.7] }, { id: 'thunder', every: [90, 210], db: [-8, -4], dist: [90, 160], up: [60, 90], by: 'wetness' }],
    preload: ['car-pass', 'horn', 'bus-hiss', 'bell-bike', 'door'],
  },
  nature: {
    layers: [{ id: 'bed:leaves', db: 1, wide: true, by: 'wind', sway: 2 }, { id: 'stream', db: -11, wide: true, sway: 1 }, { id: 'bed:insects', db: 0, wide: true, sway: 3 }],
    events: [{ id: 'bird-song', every: [1.8, 6.5], db: [-5, 1], dist: [8, 26], up: [4, 14], variants: [0, 1, 2, 3, 5], rate: [0.95, 1.06], burst: [1, 3] }, { id: 'bird-song', every: [16, 40], db: [-4, 0], dist: [18, 34], up: [6, 12], variants: [6], burst: [2, 3] }, { id: 'bird-song', every: [24, 60], db: [-6, -1], dist: [25, 50], up: [6, 12], variants: [7] }, { id: 'wings', every: [30, 80], db: [-6, -2], dist: [6, 14], up: [3, 8] }, { id: 'splash', every: [50, 120], db: [-16, -10], dist: [14, 25], rate: [1.2, 1.5] }],
    preload: ['bird-song', 'wings', 'splash', 'stream', 'waterfall', 'eagle-cry'],
  },
  hipster: {
    layers: [{ id: 'bed:murmur', db: 1, wide: true, wet: 0.8, sway: 1.5 }, { id: 'vinyl', db: -8, pan: -0.15, wet: 0.7, tune: 'lofi' }, { id: 'bed:room', db: 0, wide: true }],
    events: [{ id: 'espresso', every: [26, 60], db: [-7, -4], dist: [6, 9] }, { id: 'glass-clink', every: [5, 17], db: [-9, -3], dist: [4, 9] }, { id: 'laugh', every: [18, 48], db: [-7, -3], dist: [5, 9], up: [1.2, 1.4] }, { id: 'steam', every: [22, 55], db: [-7, -4], dist: [6, 9] }, { id: 'door', every: [40, 95], db: [-9, -5], dist: [7, 10] }],
    preload: ['espresso', 'steam', 'glass-clink', 'laugh', 'door', 'vinyl'],
  },
  wildlife: {
    layers: [{ id: 'bed:wind', db: 0, wide: true, by: 'wind', sway: 2.5 }, { id: 'bed:leaves', db: -5, wide: true, by: 'wind', sway: 2 }, { id: 'bed:crickets', db: -1, wide: true, sway: 2.5 }, { id: 'bed:insects', db: -3, wide: true, sway: 3 }],
    events: [{ id: 'bird-song', every: [9, 26], db: [-5, 0], dist: [18, 45], up: [2, 7], variants: [8], burst: [1, 3] }, { id: 'bird-song', every: [10, 30], db: [-8, -3], dist: [15, 40], up: [2, 7], variants: [4, 2], rate: [0.78, 0.9] }, { id: 'zebra-bark', every: [45, 110], db: [-7, -3], dist: [40, 80] }, { id: 'elephant-trumpet', every: [80, 190], db: [-7, -4], dist: [70, 120] }, { id: 'lion-roar', every: [110, 240], db: [-7, -3], dist: [90, 150] }, { id: 'hooves', every: [60, 140], db: [-10, -6], dist: [40, 70] }, { id: 'eagle-cry', every: [50, 130], db: [-6, -3], dist: [35, 60], up: [25, 45] }, { id: 'wings', every: [40, 90], db: [-6, -3], dist: [9, 18], up: [3, 8] }],
    preload: ['zebra-bark', 'elephant-trumpet', 'lion-roar', 'hooves', 'wings', 'splash', 'eagle-cry'],
  },
  reporter: {
    layers: [{ id: 'protest', db: -11, wet: 1.4, sway: 2, tune: 'protest', cycle: [46, 22, 4] }, { id: 'bed:crowd', db: -9, wide: true, sway: 3, swell: 4 }, { id: 'bed:city', db: -2, wide: true }],
    events: [{ id: 'siren', every: [28, 70], db: [-9, -4], dist: [45, 95] }, { id: 'helicopter', every: [38, 85], db: [-8, -4], dist: [70, 120], up: [50, 80] }, { id: 'camera-clicks', every: [9, 28], db: [-6, -1], dist: [7, 14], up: [1.5, 1.7] }, { id: 'megaphone', every: [24, 60], db: [-10, -5], dist: [25, 45], tune: 'protest' }, { id: 'horn', every: [28, 70], db: [-10, -5], dist: [50, 90] }, { id: 'crowd-ooh', every: [50, 120], db: [-14, -10], dist: [35, 50], kick: 0.5 }],
    preload: ['camera-clicks', 'megaphone', 'siren', 'helicopter', 'fire', 'water-hose', 'cheer'],
  },
  food: {
    layers: [{ id: 'bed:market', db: 1, wide: true, sway: 1.5 }, { id: 'sizzle', db: -13, pan: 0.35, sway: 2 }, { id: 'flute', db: -6, pan: -0.3, wet: 1.4, tune: 'flute', cycle: [66, 40, 6] }, { id: 'bed:rain', db: -4, wide: true, by: 'wetness' }],
    events: [{ id: 'wok', every: [16, 40], db: [-7, -2], dist: [6, 12] }, { id: 'knife-chop', every: [15, 40], db: [-7, -2], dist: [6, 11] }, { id: 'glass-clink', every: [9, 26], db: [-8, -3], dist: [5, 12] }, { id: 'laugh', every: [18, 45], db: [-6, -2], dist: [7, 14], up: [1.3, 1.6] }, { id: 'steam', every: [18, 45], db: [-5, -1], dist: [6, 11] }, { id: 'bell-bike', every: [50, 120], db: [-6, -2], dist: [12, 25] }],
    preload: ['wok', 'sizzle', 'knife-chop', 'steam', 'glass-clink', 'flute', 'laugh'],
  },
  event: {
    layers: [{ id: 'bed:murmur', db: 0, wide: true, sway: 1.5 }, { id: 'bed:leaves', db: -5, wide: true, by: 'wind', sway: 2 }, { id: 'bed:crickets', db: -7, wide: true, sway: 2 }],
    events: [{ id: 'glass-clink', every: [6, 18], db: [-7, -1], dist: [5, 13] }, { id: 'laugh', every: [12, 34], db: [-6, -1], dist: [6, 15], up: [1.5, 1.7] }, { id: 'clap', every: [45, 100], db: [-8, -4], dist: [14, 24] }, { id: 'cheer', every: [55, 130], db: [-9, -5], dist: [15, 28] }],
    programme: [{ id: 'strings', db: -6, hold: 80, bridge: ['clap', 'cheer'] }, { id: 'band', db: -7, hold: 102, bridge: ['cheer'] }, { id: 'dj', db: -8, hold: 94, bridge: ['cheer', 'clap'] }],
    preload: ['clap', 'cheer', 'glass-clink', 'laugh', 'strings', 'confetti', 'fireworks', 'speech', 'band', 'dj'],
  },
};
