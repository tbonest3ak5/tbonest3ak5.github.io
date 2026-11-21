// The colours. The page is printed like an annual report: each of the four views has a plate
// of its own - four inks from dark to light, which the halftone backdrop is printed in, plus
// the colours the drawing on top uses. When the view changes, one plate fades into the next.
//
// The inks are kept quiet: near-black to soft grey, each only faintly tinted. The colour of a
// view is all in its accent, which is kept for whatever is singled out.

import { lerp, smoothstep } from './vec';

export type Colour = [number, number, number];

export interface Plate {
  inks: [Colour, Colour, Colour, Colour]; // darkest to lightest
  line: Colour; // the graph's edges and vertices
  accent: Colour; // whatever is singled out: the chosen edge, a change, the dual graph
  hint?: Colour; // a second ink, for one of the colouring's four tints (the accent, if none is given)
}

export type View = 'planar' | 'sphere' | 'dual' | 'colours' | 'tree' | 'globe';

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
  // Violet greys, with an orchid pink (the dual graph is drawn in it).
  dual: {
    inks: [[12, 11, 14], [32, 29, 37], [82, 76, 92], [208, 202, 216]],
    line: [234, 230, 240],
    accent: [232, 104, 236],
  },
  // Moss greys, with a forest green (the four colours are screens of it), and a hint of ice blue
  // for one of them. Each time the colouring comes round, it takes turns with COLOURS_RED below.
  colours: {
    inks: [[10, 12, 10], [29, 34, 29], [74, 86, 74], [201, 211, 200]],
    line: [230, 237, 229],
    accent: [62, 166, 70],
    hint: [82, 168, 140],
  },
  // Slate greys, with a lantern gold (the minimum spanning tree is picked out in it).
  tree: {
    inks: [[11, 11, 12], [31, 31, 34], [82, 81, 86], [210, 207, 204]],
    line: [235, 233, 230],
    accent: [244, 200, 90],
  },
  // For the photographs: night greys, with the warm light of the sun (the pins themselves take
  // the colour of the light where they stand - see globe.ts).
  globe: {
    inks: [[10, 11, 14], [30, 32, 39], [80, 85, 97], [204, 207, 214]],
    line: [232, 233, 238],
    accent: [255, 206, 138],
  },
};

// The colouring's other plate: rose greys, with signal red.
export const COLOURS_RED: Plate = {
  inks: [[13, 11, 11], [35, 30, 29], [88, 77, 75], [214, 204, 202]],
  line: [237, 231, 230],
  accent: [255, 74, 52],
};

// A faint twilight blue in the paper. Every plate's three darker inks lean a touch towards the
// deep blue of dusk - by a few levels of blue, so that they still read as greys, each with its
// own faint tint - while the lightest ink, the text's, is left as it is. And so that the warm
// and green plates share in it too, rather than just losing their warmth, each of those inks is
// then made at least a little bluer than a neutral grey (COOL, in levels of blue). The cool
// sphere's plate is past that already, and stays the bluest.
const TWILIGHT: Colour[] = [[0, 0, 2], [-1, 0, 3], [-1, 0, 3], [0, 0, 0]];
const COOL = [3, 5, 4];
for (const plate of [...Object.values(PLATES), COLOURS_RED]) {
  plate.inks.forEach((ink, i) => {
    ink.forEach((value, j) => (ink[j] = Math.max(0, value + TWILIGHT[i][j])));
    if (i < COOL.length) ink[2] = Math.max(ink[2], Math.round((ink[0] + ink[1]) / 2 + COOL[i]));
  });
}

export const copyPlate = (plate: Plate): Plate => ({
  inks: plate.inks.map((ink) => [...ink]) as Plate['inks'],
  line: [...plate.line],
  accent: [...plate.accent],
  hint: [...(plate.hint ?? plate.accent)],
});

/** Move `plate` a fraction t of the way towards `target`, in place. */
export function blendTowards(plate: Plate, target: Plate, t: number): void {
  const blend = (from: Colour, to: Colour) => from.forEach((value, i) => (from[i] = lerp(value, to[i], t)));
  plate.inks.forEach((ink, i) => blend(ink, target.inks[i]));
  blend(plate.line, target.line);
  blend(plate.accent, target.accent);
  if (plate.hint) blend(plate.hint, target.hint ?? target.accent);
}

/** A colour a fraction x (0..1) of the way along the plate's inks, from darkest to lightest. */
export function inkAt(plate: Plate, x: number): Colour {
  const scaled = Math.max(0, Math.min(1, x)) * 3;
  const i = Math.min(2, Math.floor(scaled));
  return mix(plate.inks[i], plate.inks[i + 1], scaled - i);
}

/**
 * The colour of the low sun's light on the map behind the photographs, through the evening
 * (dusk 0 by day, 1 at night): peach by day, then rose, magenta and violet through the
 * alpenglow. The same as sunColour in backdrop.ts's shader, which lights the map with it.
 */
export function sunColour(dusk: number): Colour {
  let c: Colour = mix([255, 168, 153], [255, 122, 158], smoothstep(0.1, 0.35, dusk));
  c = mix(c, [240, 102, 189], smoothstep(0.35, 0.55, dusk));
  c = mix(c, [168, 107, 230], smoothstep(0.55, 0.75, dusk));
  return mix(c, [128, 102, 235], smoothstep(0.75, 0.9, dusk));
}

export const css = (c: Colour, alpha = 1): string =>
  `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha})`;

export const mix = (a: Colour, b: Colour, t: number): Colour => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
