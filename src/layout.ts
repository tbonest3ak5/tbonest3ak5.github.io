// The planar drawing: where every vertex goes once the sphere has been unfolded, so that all
// edges can be drawn as straight lines.
//
// Given the chosen edge we:
//   1. take one of the two faces beside it, at random, and open the sphere inside that face;
//   2. put the boundary of the opening on a circle, as a regular polygon - the outer face;
//   3. let every other point settle at a weighted average of its neighbours in the triangulation.
//
// Step 3 is Tutte's spring embedding. For a triangulated disc with a convex boundary it always
// gives a drawing without crossings, and because it draws the *whole* triangulation, every
// subgraph - the graph now, and after any edges are switched on or off - is drawn planar too.

import { type Graph, edgeBetween, otherEnd } from './graph';
import { describeOnce, findFaces } from './faces';
import { type Vec2, type Vec3, dot } from './vec';
import { type Frame, chart, makeFrame } from './view';

export interface Layout {
  frame: Frame; // where the sphere opens
  flat: Vec2[]; // flat[v]: position of point v in the planar drawing
  radius: number; // radius of the circle that holds the outer face
  usable: boolean[]; // usable[e]: edge e has a place in the drawing (it is not inside the opening)
  drawn: boolean[]; // drawn[t]: likewise for triangle t
}

export function layOut(graph: Graph, chosenEdge: number): Layout {
  const { inside, cycle } = opening(graph, chosenEdge);
  const frame = makeFrame(poleWithin(graph, inside));
  const charted = graph.points.map((p) => chart(frame, p));
  const flat = charted.map((q): Vec2 => [q[0], q[1]]);

  // The outer face becomes a regular polygon, turned to sit as close as it can to where its
  // corners already are in the chart, and going round in the same direction.
  const angles = cycle.map((v) => Math.atan2(charted[v][1], charted[v][0]));
  const winding = angles.reduce((sum, angle, i) => sum + wrap(angles[(i + 1) % angles.length] - angle), 0);
  const step = (Math.sign(winding) || 1) * ((2 * Math.PI) / cycle.length);
  const offset = Math.atan2(
    angles.reduce((sum, angle, i) => sum + Math.sin(angle - i * step), 0),
    angles.reduce((sum, angle, i) => sum + Math.cos(angle - i * step), 0),
  );
  const radius = cycle.reduce((sum, v) => sum + Math.hypot(...charted[v]), 0) / cycle.length;
  cycle.forEach((v, i) => {
    flat[v] = [radius * Math.cos(offset + i * step), radius * Math.sin(offset + i * step)];
  });

  const usable = graph.edges.map((_, e) => graph.trianglesAt[e].some((t) => !inside.has(t)));
  const onCircle = new Set(cycle);
  const free = graph.points.map((_, v) => v).filter((v) => !onCircle.has(v) && graph.edgesAt[v].some((e) => usable[e]));

  // The relaxing below runs thousands of sweeps, so it works on plain arrays of numbers.
  const xs = Float64Array.from(flat, (p) => p[0]);
  const ys = Float64Array.from(flat, (p) => p[1]);
  const neighbours = graph.points.map((_, v) => graph.edgesAt[v].map((e) => otherEnd(graph, e, v)));

  // Tutte: every other point relaxes to the average of its neighbours (Gauss-Seidel sweeps).
  for (let sweep = 0; sweep < 3000; sweep++) {
    let moved = 0;
    for (const v of free) {
      let x = 0;
      let y = 0;
      for (const w of neighbours[v]) {
        x += xs[w];
        y += ys[w];
      }
      x /= neighbours[v].length;
      y /= neighbours[v].length;
      moved = Math.max(moved, Math.abs(x - xs[v]) + Math.abs(y - ys[v]));
      xs[v] = x;
      ys[v] = y;
    }
    if (moved < 1e-6) break;
  }

  spreadOut(graph, xs, ys, free, inside);
  xs.forEach((x, v) => (flat[v] = [x, ys[v]]));
  const drawn = graph.triangles.map((_, t) => !inside.has(t));
  return { frame, flat, radius, usable, drawn };
}

/**
 * Tutte's drawing is planar but crowds the points into the middle. Even it out: move each point
 * to the centroid of the polygon its neighbours form, over and over. A move is only taken as far
 * as it keeps every triangle around the point the right way round, so the drawing stays planar.
 */
function spreadOut(graph: Graph, xs: Float64Array, ys: Float64Array, free: number[], inside: Set<number>): void {
  // Twice the signed area of the triangle with corners a, b, c.
  const area = (a: number, b: number, c: number) => (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);

  // The triangles around each point (as their corners), and which way round each one is drawn.
  const around: [number, number, number, number][][] = graph.points.map(() => []);
  graph.triangles.forEach(({ corners: [a, b, c] }, t) => {
    if (inside.has(t)) return;
    const triangle: [number, number, number, number] = [a, b, c, Math.sign(area(a, b, c))];
    for (const corner of [a, b, c]) around[corner].push(triangle);
  });

  for (let sweep = 0; sweep < 400; sweep++) {
    for (const v of free) {
      // Centroid of the polygon around v = area-weighted average of its triangles' centroids.
      let x = 0;
      let y = 0;
      let total = 0;
      for (const [a, b, c] of around[v]) {
        const weight = area(a, b, c) ** 2;
        x += (weight * (xs[a] + xs[b] + xs[c])) / 3;
        y += (weight * (ys[a] + ys[b] + ys[c])) / 3;
        total += weight;
      }
      const fromX = xs[v];
      const fromY = ys[v];
      const keepsTurning = () => around[v].every(([a, b, c, sign]) => sign * area(a, b, c) > 2e-6);

      let step = 1;
      for (; step > 0.02; step /= 2) {
        xs[v] = fromX + (x / total - fromX) * step;
        ys[v] = fromY + (y / total - fromY) * step;
        if (keepsTurning()) break;
      }
      if (step <= 0.02) {
        xs[v] = fromX;
        ys[v] = fromY;
      }
    }
  }
}


/**
 * The patch of triangles the sphere opens through, and the cycle of points around it.
 * It starts as one triangle beside the chosen edge and grows across unused edges for as long as
 * it stays a disc, so it fills as much of the face as it can.
 */
function opening(graph: Graph, chosenEdge: number): { inside: Set<number>; cycle: number[] } {
  // Open one of the two faces beside the edge, picked at random.
  const start = graph.trianglesAt[chosenEdge][Math.random() < 0.5 ? 0 : 1];

  const inside = new Set([start]);
  const cycle: number[] = [...graph.triangles[start].corners];

  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 0; i < cycle.length && !grew; i++) {
      const before = cycle[(i + cycle.length - 1) % cycle.length];
      const a = cycle[i];
      const b = cycle[(i + 1) % cycle.length];
      const after = cycle[(i + 2) % cycle.length];

      const edge = edgeBetween(graph, a, b);
      if (graph.on[edge]) continue;
      const triangle = graph.trianglesAt[edge].find((t) => !inside.has(t))!;
      const c = graph.triangles[triangle].corners.find((corner) => corner !== a && corner !== b)!;
      const unused = (u: number, v: number) => !graph.on[edgeBetween(graph, u, v)];

      if (!cycle.includes(c)) {
        cycle.splice(i + 1, 0, c); // the triangle adds a new corner between a and b
      } else if (cycle.length > 3 && c === before && unused(c, a)) {
        cycle.splice(i, 1); // the triangle fills the notch at a, which is now inside
      } else if (cycle.length > 3 && c === after && unused(b, c)) {
        cycle.splice((i + 1) % cycle.length, 1); // likewise at b
      } else {
        continue; // adding this triangle would pinch the patch
      }
      inside.add(triangle);
      grew = true;
    }
  }
  return { inside, cycle };
}

/**
 * Where to tear: the centre of the face being opened. (The opening is normally that whole face.
 * Only a face that touches itself at a corner cannot be opened in full, and then we take the
 * middle of the nearest triangle that is in the opening.)
 */
function poleWithin(graph: Graph, inside: Set<number>): Vec3 {
  const faces = findFaces(graph)!; // the graph is always a proper map
  const [first] = inside;
  const face = describeOnce(graph, faces.list[faces.of[first]].triangles, true)!; // only this face needs its centre fine-tuned
  if (face.triangles.length === inside.size) return face.centre;
  const centres = [...inside].map((t) => graph.triangles[t].centre);
  return centres.reduce((best, c) => (dot(c, face.centre) > dot(best, face.centre) ? c : best));
}


/** An angle difference brought into the range -pi..pi. */
const wrap = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
