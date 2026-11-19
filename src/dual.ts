// The dual graph: a vertex in every face, and for every edge an edge crossing it that joins the
// two faces on its sides.
//
// Dual vertices sit at the face centres. Each centre can see the middle stretch of every side of
// its face (that is the rule in faces.ts), so the triangle between a centre and that stretch of
// a side holds no part of the graph. Those triangles are where the dual edges go: one either
// side of each edge, meeting along its middle stretch. Around one centre the triangles do not
// overlap (each looks out at a different side), so dual edges kept inside them cross nothing.
//
// We work in the plane touching the sphere at the edge's middle, projecting from the sphere's
// centre, where great-circle arcs are straight lines and those triangles are flat triangles.
// A dual edge is two curves joined smoothly where it crosses the edge: from one centre to the
// crossing, and on to the other centre. Each curve is a quadratic Bezier curve, which lies
// inside the triangle of its three control points, and those are chosen inside the safe
// triangle. When the straight line between the two centres crosses the edge within its middle
// stretch, the control points all fall on that line and the dual edge is simply straight;
// otherwise we pick, from a few ways of crossing, the one that bends most gently.

import type { Graph } from './graph';
import { type Faces, SIGHT, facesBeside } from './faces';
import { type Vec2, type Vec3, add, dot, normalize, scale, slerp, sub, cross } from './vec';

const STEPS = 24; // a dual edge is stored as STEPS + 1 points along it, the middle one on the edge it crosses
const MARGIN = 0.12; // the crossing keeps this fraction of the middle stretch clear at either end
const BEND = 0.8; // how far a control point may go towards the side of its safe triangle

/**
 * The dual edge of every edge that is on (null for the rest), as points along it. It runs from
 * the face on the edge's right to the face on its left.
 */
export function dualEdges(graph: Graph, faces: Faces): (Vec3[] | null)[] {
  return graph.edges.map((_, edge) => dualEdge(graph, faces, edge));
}

/** The dual edge of one edge (see dualEdges). */
export function dualEdge(graph: Graph, faces: Faces, edge: number): Vec3[] | null {
  const [u, v] = graph.edges[edge];
  if (!graph.on[edge]) return null;
  const [left, right] = facesBeside(graph, faces, edge);
  const pu = graph.points[u];
  const pv = graph.points[v];

  // Coordinates in the touching plane: x along the edge, y across it. The edge is the x axis.
  const middle = normalize(add(pu, pv));
  const along = normalize(sub(pv, pu));
  const across = cross(middle, along);
  const flatten = (p: Vec3): Vec2 => {
    const s = 1 / dot(p, middle);
    return [dot(p, along) * s, dot(p, across) * s];
  };
  const lift = ([x, y]: Vec2): Vec3 => normalize(add(middle, add(scale(along, x), scale(across, y))));

  const a = flatten(faces.list[right].centre);
  const b = flatten(faces.list[left].centre);
  const p = flatten(slerp(pu, pv, SIGHT)); // the middle stretch of the edge, from p to q
  const q = flatten(slerp(pu, pv, 1 - SIGHT));

  // Where to cross the edge, and in which direction. First choice: where the straight line
  // from a to b would cross, kept within the middle stretch, in the direction halfway between
  // coming from a and going on to b. That gives a straight dual edge whenever one fits. When
  // it does not, try other crossing points and steeper directions, and keep the one whose
  // curve turns least sharply anywhere along it.
  const lowest = p[0] + MARGIN * (q[0] - p[0]);
  const highest = q[0] - MARGIN * (q[0] - p[0]);
  const direct = a[0] + ((b[0] - a[0]) * a[1]) / (a[1] - b[1]);
  const crossings = [Math.min(highest, Math.max(lowest, direct))];
  for (let i = 0; i <= 8; i++) crossings.push(lowest + (i / 8) * (highest - lowest));
  const normal: Vec2 = [0, Math.sign(b[1] - a[1])]; // straight across the edge, from a's side to b's

  let best: Vec2[] = [];
  let bestScore = Infinity;
  for (const x of crossings) {
    const m: Vec2 = [x, 0];
    const halfway = unit(plus(unit(minus(m, a)), unit(minus(b, m))));
    for (const steep of [0, 0.25, 0.5, 0.75, 1]) {
      const d = unit(plus(times(halfway, 1 - steep), times(normal, steep)));
      const curve = dualCurve(a, b, p, q, m, d);
      const score = sharpestTurn(curve);
      if (score < bestScore - 1e-9) {
        best = curve;
        bestScore = score;
      }
      if (score < 1e-6) break; // straight: nothing can beat it
    }
    if (bestScore < 1e-6) break;
  }
  return best.map(lift);
}

/**
 * The dual edge from a to b, crossing the edge (the x axis) at m in direction d: a quadratic
 * Bezier curve on each side, joined smoothly at m. Each control point lies along d, inside the
 * safe triangle on its side (the centre and the stretch p-q), so each curve stays inside it.
 */
function dualCurve(a: Vec2, b: Vec2, p: Vec2, q: Vec2, m: Vec2, d: Vec2): Vec2[] {
  const control = (centre: Vec2, sign: 1 | -1): Vec2 => {
    const ray = times(d, sign);
    const room = Math.min(raySegment(m, ray, centre, p), raySegment(m, ray, centre, q));
    const reach = Math.min(BEND * room, 0.5 * length(minus(centre, m)));
    return plus(m, times(ray, reach));
  };
  const ca = control(a, -1);
  const cb = control(b, 1);

  const points: Vec2[] = [];
  const half = STEPS / 2;
  for (let i = 0; i <= half; i++) points.push(bezier(a, ca, m, i / half));
  for (let i = 1; i <= half; i++) points.push(bezier(m, cb, b, i / half));
  return points;
}

/** The sharpest turn, in radians, from one step of a curve to the next. */
function sharpestTurn(points: Vec2[]): number {
  let sharpest = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const before = minus(points[i], points[i - 1]);
    const after = minus(points[i + 1], points[i]);
    sharpest = Math.max(sharpest, Math.abs(Math.atan2(turn(before, after), before[0] * after[0] + before[1] * after[1])));
  }
  return sharpest;
}

// Small helpers for points in the plane.
const plus = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const minus = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const times = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s];
const length = (a: Vec2): number => Math.hypot(a[0], a[1]);
const unit = (a: Vec2): Vec2 => times(a, 1 / (length(a) || 1));
const turn = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];

/** The quadratic Bezier curve from a to c, pulled towards b, at t (0..1). */
function bezier(a: Vec2, b: Vec2, c: Vec2, t: number): Vec2 {
  const s = 1 - t;
  return [s * s * a[0] + 2 * s * t * b[0] + t * t * c[0], s * s * a[1] + 2 * s * t * b[1] + t * t * c[1]];
}

/** How far the ray from `from` in direction `ray` goes before it meets the segment s0-s1 (Infinity if it never does). */
function raySegment(from: Vec2, ray: Vec2, s0: Vec2, s1: Vec2): number {
  const side = minus(s1, s0);
  const denominator = turn(ray, side);
  if (Math.abs(denominator) < 1e-12) return Infinity;
  const offset = minus(s0, from);
  const t = turn(offset, side) / denominator;
  const u = turn(offset, ray) / denominator;
  return t > 1e-9 && u >= 0 && u <= 1 ? t : Infinity;
}
