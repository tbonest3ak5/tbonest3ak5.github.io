// The colours. The page is printed like an annual report: each of the four views has a plate
// of its own - four inks from dark to light, which the halftone backdrop is printed in, plus
// the colours the drawing on top uses. When the view changes, one plate fades into the next.
//
// The inks are kept quiet: near-black to soft grey, each only faintly tinted. The colour of a
// view is all in its accent, which is kept for whatever is singled out.

import { lerp } from './vec';

export type Colour = [number, number, number];

export interface Plate {
  inks: [Colour, Colour, Colour, Colour]; // darkest to lightest
  line: Colour; // the graph's edges and vertices
  accent: Colour; // whatever is singled out: the chosen edge, a change, the dual graph
}

export type View = 'planar' | 'sphere' | 'dual' | 'colours' | 'globe';

export const PLATES: Record<View, Plate> = {
  // Cool greys, with a printer's blue.
  sphere: {
    inks: [[10, 11, 15], [30, 33, 42], [78, 84, 100], [200, 205, 216]],
    line: [228, 231, 238],
    accent: [96, 142, 255],
  },
  // Warm greys, with amber.
  planar: {
    inks: [[12, 11, 10], [34, 31, 28], [86, 79, 71], [212, 205, 196]],
    line: [236, 232, 225],
    accent: [255, 158, 64],
  },
  // Plum greys, with magenta (the dual graph is drawn in it).
  dual: {
    inks: [[13, 11, 13], [33, 29, 33], [84, 76, 84], [210, 202, 210]],
    line: [235, 230, 235],
    accent: [255, 92, 176],
  },
  // Rose greys, with signal red.
  colours: {
    inks: [[13, 11, 11], [35, 30, 29], [88, 77, 75], [214, 204, 202]],
    line: [237, 231, 230],
    accent: [255, 74, 52],
  },
  // For the photographs: sea greys, with a pale jade.
  globe: {
    inks: [[10, 12, 12], [29, 34, 34], [76, 88, 87], [200, 210, 208]],
    line: [228, 236, 234],
    accent: [96, 214, 176],
  },
};

export const copyPlate = (plate: Plate): Plate => ({
  inks: plate.inks.map((ink) => [...ink]) as Plate['inks'],
  line: [...plate.line],
  accent: [...plate.accent],
});

/** Move `plate` a fraction t of the way towards `target`, in place. */
export function blendTowards(plate: Plate, target: Plate, t: number): void {
  const blend = (from: Colour, to: Colour) => from.forEach((value, i) => (from[i] = lerp(value, to[i], t)));
  plate.inks.forEach((ink, i) => blend(ink, target.inks[i]));
  blend(plate.line, target.line);
  blend(plate.accent, target.accent);
}

/** A colour a fraction x (0..1) of the way along the plate's inks, from darkest to lightest. */
export function inkAt(plate: Plate, x: number): Colour {
  const scaled = Math.max(0, Math.min(1, x)) * 3;
  const i = Math.min(2, Math.floor(scaled));
  return mix(plate.inks[i], plate.inks[i + 1], scaled - i);
}

export const css = (c: Colour, alpha = 1): string =>
  `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha})`;

export const mix = (a: Colour, b: Colour, t: number): Colour => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
