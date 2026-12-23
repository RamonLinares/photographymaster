export interface Look { id: string; name: string; kind: 'digital' | 'film'; blurb: string; contrast: number; saturation: number; temp: number; tint: number; lift: [number, number, number]; gain: [number, number, number]; shadowTint: [number, number, number]; highTint: [number, number, number]; fade: number; mono?: boolean; monoMix?: [number, number, number]; grain: number; halation: number; css: string }
const base: Look = { id: 'neutral', name: 'Neutral', kind: 'digital', blurb: 'Faithful colour, gentle contrast.', contrast: 1, saturation: 1, temp: 0, tint: 0, lift: [0, 0, 0], gain: [1, 1, 1], shadowTint: [0, 0, 0], highTint: [0, 0, 0], fade: 0, grain: 0, halation: 0, css: '#9aa3a8' };
const L = (o: Partial<Look>): Look => ({ ...base, ...o });
export const LOOKS: Look[] = [
  base,
  L({ id: 'vivid', name: 'Vivid', blurb: 'Punchy greens and blues for landscape.', contrast: 1.12, saturation: 1.28, css: '#2f9e6e' }),
  L({ id: 'portrait', name: 'Portrait', blurb: 'Soft contrast, warm skin.', contrast: 0.95, saturation: 0.98, temp: 0.12, highTint: [0.03, 0.01, -0.01], css: '#e0a98b' }),
  L({ id: 'sport', name: 'Press', blurb: 'Clean, bright and neutral for wire delivery.', contrast: 1.06, saturation: 1.08, gain: [1.03, 1.03, 1.03], css: '#c7d0d6' }),
  L({ id: 'mono', name: 'Monochrome', blurb: 'Digital black and white with a red-filter bite.', contrast: 1.18, mono: true, monoMix: [0.45, 0.45, 0.1], css: '#777' }),
  L({ id: 'amber400', name: 'Amber 400', kind: 'film', blurb: 'Warm portrait negative: creamy highlights, open shadows.', contrast: 0.92, saturation: 0.95, temp: 0.22, fade: 0.05, shadowTint: [0.0, 0.015, 0.02], highTint: [0.05, 0.03, -0.03], grain: 0.35, halation: 0.3, css: '#e8b25c' }),
  L({ id: 'meadow160', name: 'Meadow 160', kind: 'film', blurb: 'Fine-grained portrait negative: soft greens, gentle skin, long highlights.', contrast: 0.94, saturation: 0.92, temp: 0.08, fade: 0.03, shadowTint: [0, 0.012, 0.006], highTint: [0.025, 0.018, -0.008], grain: 0.14, halation: 0.12, css: '#a9b88a' }),
  L({ id: 'velour50', name: 'Velour 50', kind: 'film', blurb: 'Saturated slide film. Unforgiving, glorious.', contrast: 1.22, saturation: 1.42, shadowTint: [0.01, -0.005, 0.03], grain: 0.12, halation: 0.1, css: '#c03a5b' }),
  L({ id: 'tungsten800', name: 'Tungsten 800', kind: 'film', blurb: 'Cinema stock: teal night, red halos around lamps.', contrast: 1.02, saturation: 1.02, temp: -0.42, shadowTint: [-0.01, 0.03, 0.05], grain: 0.5, halation: 1, css: '#2c7f8f' }),
  L({ id: 'press400', name: 'Press 400 B&W', kind: 'film', blurb: 'Classic reportage black and white: hard, honest grain.', contrast: 1.25, mono: true, grain: 0.7, css: '#444' }),
  L({ id: 'expired', name: 'Expired ’94', kind: 'film', blurb: 'Forgotten in a drawer. Magenta shadows, milky blacks.', contrast: 0.88, saturation: 0.82, temp: 0.1, tint: -0.5, fade: 0.14, shadowTint: [0.06, 0, 0.05], highTint: [0.03, 0.04, -0.05], grain: 0.65, halation: 0.4, css: '#b77fa3' }),
  L({ id: 'instant', name: 'Instant', kind: 'film', blurb: 'Soft integral film with cyan shadows.', contrast: 0.94, saturation: 0.88, temp: 0.08, fade: 0.1, shadowTint: [-0.01, 0.03, 0.045], highTint: [0.05, 0.035, -0.02], grain: 0.2, halation: 0.15, css: '#d8cba6' }),
  L({ id: 'phone', name: 'Phone HDR', blurb: 'Computational: lifted shadows, crisp colour.', contrast: 0.9, saturation: 1.16, fade: 0.03, css: '#5aa9e6' }),
];
export const lookById = (id: string) => LOOKS.find(l => l.id === id) ?? LOOKS[0];
