// The faces of the graph: the regions its edges cut the sphere into.
//
// A face is a patch of triangles joined across the edges that are off. The dual graph and the
// colouring are both about faces, and both need the graph to be a proper map:
//
//   1. it is connected, so every face is a disc;
//   2. it has no bridge: no edge has the same face on both of its sides;
//   3. every face has a centre - a point inside it that can see the middle stretch of each of
//      its sides. That is where the dual vertex goes, and it is what lets the dual edges leave
//      the face without crossing anything.
//
// findFaces returns null for a graph that breaks any of these. How good each centre is - how
// much room it has, and how squarely it faces its sides - is graph.ts's business.

import type { Graph } from './graph';
import { type Vec3, add, angle, cross, dot, normalize, scale, slerp } from './vec';

export interface Face {
  triangles: number[];
  sides: number[]; // the edges of the graph around the face
  centre: Vec3;
  room: number; // distance on the sphere from the centre to the nearest side...
  reach: number; // ...and to the middle of the furthest side
  front: number; // how squarely the centre faces the side it sees most nearly edge-on (see frontOn)
}

export interface Faces {
  list: Face[];
  of: number[]; // of[t]: the face that triangle t is part of
}

/** A centre must see each side from this fraction of the way along it to the same fraction from its far end. */
export const SIGHT = 0.25;

/** How much a centre's distance from its furthest side counts against it, next to the room it has. */
const REACH_COST = 0.3;

/**
 * A centre should see every side from at least this far in front (see frontOn: 0.4 is about
 * 24 degrees off looking along it). Short of that it is marked down, by FRONT_WEIGHT per unit.
 * (Much higher, and subdividing an edge - which adds two short sides at an angle - is hardly
 * ever allowed.)
 */
export const FRONT_ON = 0.4;
const FRONT_WEIGHT = 0.3;

/**
 * The faces of the graph, or null if it is not a proper map. Each centre is the best of a
 * handful of likely places; with `polish` on it is then fine-tuned, which is worth the extra
 * work when the centres are going to be drawn.
 */
export function findFaces(graph: Graph, polish = false): Faces | null {
  // Flood-fill the triangles into patches.
  const of = graph.triangles.map(() => -1);
  const patches: number[][] = [];
  graph.triangles.forEach((_, start) => {
    if (of[start] >= 0) return;
    const patch = [start];
    of[start] = patches.length;
    for (let i = 0; i < patch.length; i++) {
      for (const edge of graph.triangles[patch[i]].edges) {
        if (graph.on[edge]) continue;
        for (const t of graph.trianglesAt[edge]) {
          if (of[t] < 0) {
            of[t] = patches.length;
            patch.push(t);
          }
        }
      }
    }
    patches.push(patch);
  });

  // Rule 1, by Euler's formula: a graph drawn on the sphere is connected exactly when V - E + F = 2.
  const vertices = graph.edgesAt.filter((edges) => edges.some((e) => graph.on[e])).length;
  const edges = graph.on.filter(Boolean).length;
  if (vertices - edges + patches.length !== 2) return null;

  // Rule 2.
  if (graph.on.some((on, e) => on && of[graph.trianglesAt[e][0]] === of[graph.trianglesAt[e][1]])) return null;

  // Rule 3.
  const list: Face[] = [];
  for (const triangles of patches) {
    const face = describeOnce(graph, triangles, polish);
    if (!face) return null;
    list.push(face);
  }
  return { list, of };
}

// Describing a face is the expensive part, and the graph keeps coming back to the same faces
// (each change only touches a few). A face is fixed by the triangles it covers - those settle
// which edges are its sides and which points lie inside it - so each description is kept,
// for each graph, under that set of triangles.
const described = new WeakMap<Graph, Map<string, Face | null>>();
const KEEP = 20000; // descriptions kept per graph before starting afresh

/** The face covering these triangles, with its centre fine-tuned if `polish` is on (see findFaces). */
export function describeOnce(graph: Graph, triangles: number[], polish: boolean): Face | null {
  let known = described.get(graph);
  if (!known || known.size > KEEP) {
    known = new Map();
    described.set(graph, known);
  }
  const key = (polish ? '+' : '') + [...triangles].sort((a, b) => a - b).join(',');
  if (!known.has(key)) known.set(key, describe(graph, triangles, polish));
  return known.get(key)!;
}

/** The two faces beside an edge: first the one on the left going from its first end to its second, then the one on the right. */
export function facesBeside(graph: Graph, faces: Faces, edge: number): [number, number] {
  const [u, v] = graph.edges[edge];
  const [s, t] = graph.trianglesAt[edge];
  // Triangles are counter-clockwise seen from outside, so the one that lists v straight after u is on the left.
  const corners = graph.triangles[s].corners;
  const sIsLeft = corners[(corners.indexOf(u) + 1) % 3] === v;
  return sIsLeft ? [faces.of[s], faces.of[t]] : [faces.of[t], faces.of[s]];
}

/** Find the sides of a patch of triangles and the best centre for it, or null if no point will do. */
function describe(graph: Graph, triangles: number[], polish: boolean): Face | null {
  const ends = (edge: number): [Vec3, Vec3] => [graph.points[graph.edges[edge][0]], graph.points[graph.edges[edge][1]]];

  // Places to try for the centre: the middle of each triangle, the middle of each unused edge,
  // each unused point, and the middle of the whole patch if that falls inside it.
  const sides: number[] = [];
  const candidates: Vec3[] = [];
  const corners = new Set<number>();
  let sum: Vec3 = [0, 0, 0];
  for (const t of triangles) {
    const triangle = graph.triangles[t];
    candidates.push(triangle.centre);
    sum = add(sum, triangle.centre);
    for (const corner of triangle.corners) corners.add(corner);
    for (const edge of triangle.edges) {
      if (graph.on[edge]) sides.push(edge);
      else if (t === graph.trianglesAt[edge][0]) candidates.push(normalize(add(...ends(edge))));
    }
  }
  for (const corner of corners) {
    if (!graph.edgesAt[corner].some((e) => graph.on[e])) candidates.push(graph.points[corner]);
  }
  const middle = normalize(sum);
  if (triangles.some((t) => contains(graph, t, middle))) candidates.push(middle);

  const sees = (centre: Vec3): boolean =>
    sides.every((side) =>
      [SIGHT, 1 - SIGHT].every((along) => {
        const target = slerp(...ends(side), along);
        return sides.every((other) => other === side || !arcsCross(centre, target, ...ends(other)));
      }),
    );

  // A good centre has room around it, is not far from any side, and looks at every side from
  // in front rather than along it. That keeps the dual vertex clear of the edges and in the
  // middle of the face, and gives each dual edge room to cross its edge without a sharp turn.
  const middles = sides.map((side) => normalize(add(...ends(side))));
  const normals = sides.map((side) => normalize(cross(...ends(side))));
  const measure = (centre: Vec3) => {
    const room = Math.min(...sides.map((side) => distanceToArc(centre, ...ends(side))));
    const reach = Math.max(...middles.map((m) => angle(centre, m)));
    const front = Math.min(...middles.map((m, i) => frontOn(centre, m, normals[i])));
    return { centre, room, reach, front, score: room - REACH_COST * reach + FRONT_WEIGHT * Math.min(front, FRONT_ON) };
  };

  // Take the best candidate that can see every side.
  const ranked = candidates.map(measure).sort((a, b) => b.score - a.score);
  const found = ranked.find(({ centre }) => sees(centre));
  if (!found) return null;
  let best = found;

  if (polish) {
    // Nudge it about, in smaller and smaller steps, for as long as that makes it better.
    const inside = (p: Vec3) => triangles.some((t) => contains(graph, t, p));
    for (let step = 0.06; step > 0.005; step /= 2) {
      for (let moves = 0; moves < 8; moves++) {
        const { centre, score } = best;
        const east = normalize(cross(centre, Math.abs(centre[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const north = cross(centre, east);
        const nudged = [0, 1, 2, 3, 4, 5, 6, 7]
          .map((i) => (i * Math.PI) / 4)
          .map((turn) => normalize(add(centre, add(scale(east, step * Math.cos(turn)), scale(north, step * Math.sin(turn))))))
          .map(measure)
          .filter((option) => option.score > score && inside(option.centre) && sees(option.centre))
          .sort((a, b) => b.score - a.score);
        if (!nudged.length) break;
        best = nudged[0];
      }
    }
  }
  return { triangles, sides, centre: best.centre, room: best.room, reach: best.reach, front: best.front };
}

/**
 * How squarely a centre faces a side: the sine of the angle, at the side's middle m, between
 * the side and the way to the centre. 1 is straight in front, 0 is looking along the side.
 */
function frontOn(centre: Vec3, m: Vec3, normal: Vec3): number {
  const towards = normalize(add(centre, scale(m, -dot(centre, m)))); // from m towards the centre, along the sphere
  return Math.abs(dot(towards, normal));
}

function contains(graph: Graph, triangle: number, p: Vec3): boolean {
  const [a, b, c] = graph.triangles[triangle].corners.map((corner) => graph.points[corner]);
  return dot(cross(a, b), p) >= 0 && dot(cross(b, c), p) >= 0 && dot(cross(c, a), p) >= 0;
}

/**
 * Do the arcs a-b and c-d cross? Each must have its ends on opposite sides of the other's great
 * circle. (Everything we compare lies within one face, far less than half the sphere apart.)
 */
function arcsCross(a: Vec3, b: Vec3, c: Vec3, d: Vec3): boolean {
  const n1 = cross(a, b);
  const n2 = cross(c, d);
  return dot(n1, c) * dot(n1, d) < 0 && dot(n2, a) * dot(n2, b) < 0;
}

/** Distance on the sphere from point p to the arc a-b. */
function distanceToArc(p: Vec3, a: Vec3, b: Vec3): number {
  const normal = normalize(cross(a, b));
  const alongside = dot(cross(a, p), normal) > 0 && dot(cross(p, b), normal) > 0;
  return alongside ? Math.asin(Math.min(1, Math.abs(dot(p, normal)))) : Math.min(angle(p, a), angle(p, b));
}
