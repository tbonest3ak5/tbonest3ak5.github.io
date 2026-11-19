// Four-colouring the faces: no two faces that share an edge get the same colour.
//
// The four colour theorem says this can always be done. We find a colouring by search: always
// colour next the face with the fewest colours still open to it, and back up when a face is left
// with none. For a few dozen faces that is instant.

import type { Graph } from './graph';
import type { Faces } from './faces';

export const COLOURS = 4;

/** A colour (0 to 3) for every face. */
export function fourColour(graph: Graph, faces: Faces): number[] {
  const neighbours = faces.list.map((face, f) =>
    face.sides.map((side) => graph.trianglesAt[side].map((t) => faces.of[t]).find((other) => other !== f)!),
  );
  const colour = faces.list.map(() => -1);
  const used = new Array<number>(COLOURS).fill(0);
  const open = (f: number): number[] => used.map((_, c) => c).filter((c) => !neighbours[f].some((g) => colour[g] === c));

  const solve = (): boolean => {
    let next = -1;
    let choices: number[] = [];
    colour.forEach((c, f) => {
      if (c >= 0) return;
      const options = open(f);
      if (next < 0 || options.length < choices.length) {
        next = f;
        choices = options;
      }
    });
    if (next < 0) return true; // every face is coloured

    // Try the least used colours first (ties broken at random), so the four are shared out evenly.
    const order = choices.map((c) => ({ c, rank: used[c] + Math.random() })).sort((a, b) => a.rank - b.rank);
    for (const { c } of order) {
      colour[next] = c;
      used[c]++;
      if (solve()) return true;
      used[c]--;
    }
    colour[next] = -1;
    return false;
  };

  solve();
  return colour;
}
