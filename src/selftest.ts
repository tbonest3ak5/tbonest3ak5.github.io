// A self-test, for development only: build random graphs, put them through many rounds of
// unfolding and changing, and check after every round that nothing that is meant to be planar
// has a crossing in it. Run it from the browser console with debug.selfTest().
//
// Checked each round:
//   - the planar drawing: no two edges that could ever be shown cross, and none cross while a
//     vertex slides (subdividing, smoothing, contracting, splitting);
//   - the graph: still a proper map, and the chosen edge is still there;
//   - the dual: every dual edge joins the centres of the faces either side of its edge, crosses
//     that edge exactly once and nothing else (and how sharply any dual edge bends is reported);
//   - the colouring: no two faces that share an edge have the same colour.

import { createGraph, liveEdges, mutateMany, retarget, isVertex } from './graph';
import { findFaces } from './faces';
import { dualEdges } from './dual';
import { fourColour } from './colouring';
import { layOut } from './layout';
import { type Vec2, type Vec3, angle, cross, dot, sub } from './vec';

export function selfTest(graphs = 3, rounds = 30) {
  const problems = {
    flatCrossings: 0,
    brokenMaps: 0,
    lostChosenEdges: 0,
    dualCrossings: 0,
    dualEdgesNotJoined: 0,
    colourClashes: 0,
    changesThatDidNothing: 0,
    slideCrossings: 0,
  };
  const slides = { subdivide: 0, smooth: 0, contract: 0, split: 0 };
  let sharpestBend = 0; // degrees, between neighbouring steps of a dual edge
  let worstFront = 1; // how nearly edge-on the worst face centre sees one of its sides (see faces.ts)
  const sizes = { vertices: [Infinity, 0], edges: [Infinity, 0], faces: [Infinity, 0] };
  const widen = (range: number[], value: number) => {
    range[0] = Math.min(range[0], value);
    range[1] = Math.max(range[1], value);
  };
  const dualLengths: number[] = [];
  const time = { create: 0, layOut: 0, mutate: 0 };
  let changes = 0;
  let changesShort = 0; // changes asked for in a wave that could not be made
  const timed = <T>(key: keyof typeof time, work: () => T): T => {
    const start = performance.now();
    const result = work();
    time[key] += performance.now() - start;
    return result;
  };

  for (let n = 0; n < graphs; n++) {
    const graph = timed('create', () => createGraph());
    for (let round = 0; round < rounds; round++) {
      const before = liveEdges(graph);
      const chosen = before[Math.floor(Math.random() * before.length)];
      const layout = timed('layOut', () => layOut(graph, chosen));

      // One wave of changes, all made (and animated) at once.
      retarget(graph);
      const wasOn = [...graph.on];
      const count = 6 + Math.floor(2 * Math.random());
      const made = timed('mutate', () => [...mutateMany(graph, layout, chosen, count)]);
      changes += made.length;
      changesShort += count - made.length;
      if (made.some(({ edges }) => edges.every((e) => graph.on[e] === wasOn[e]))) problems.changesThatDidNothing++;

      // Part of the way through, every sliding vertex's edges must not cross any edge shown at
      // the same moment: anything on before or after that is not part of a slide, and the other
      // sliding vertices' edges, at the same point of their slides.
      const moving = made.flatMap(({ slide }) => (slide ? [slide] : []));
      moving.forEach((slide) => slides[slide.kind]++);
      const inSlides = new Set(moving.flatMap(({ merged, spread }) => [...merged, ...spread]));
      const still = graph.edges.map((_, e) => e).filter((e) => (wasOn[e] || graph.on[e]) && !inSlides.has(e));
      for (const amount of [0.2, 0.5, 0.8]) {
        const at = new Map(layout.flat.map((p, v) => [v, p] as [number, Vec2]));
        for (const { vertex, anchor } of moving) {
          const home = layout.flat[vertex];
          const start = [0, 1].map((i) => anchor.reduce((sum, a) => sum + layout.flat[a][i], 0) / anchor.length);
          at.set(vertex, [start[0] + (home[0] - start[0]) * amount, start[1] + (home[1] - start[1]) * amount]);
        }
        const movingEdges = moving.flatMap(({ spread }) => spread);
        const shown = [...still, ...movingEdges];
        for (const e of movingEdges) {
          const [a, b] = graph.edges[e];
          for (const f of shown) {
            const [c, d] = graph.edges[f];
            if (f === e || a === c || a === d || b === c || b === d) continue;
            if (segmentsCross(at.get(a)!, at.get(b)!, at.get(c)!, at.get(d)!)) problems.slideCrossings++;
          }
        }
      }

      // The planar drawing.
      const drawable = graph.edges.map((_, e) => e).filter((e) => layout.usable[e]);
      for (let i = 0; i < drawable.length; i++) {
        for (let j = i + 1; j < drawable.length; j++) {
          const [a, b] = graph.edges[drawable[i]];
          const [c, d] = graph.edges[drawable[j]];
          if (a === c || a === d || b === c || b === d) continue;
          if (segmentsCross(layout.flat[a], layout.flat[b], layout.flat[c], layout.flat[d])) problems.flatCrossings++;
        }
      }

      // The graph.
      const live = liveEdges(graph);
      if (!graph.on[chosen]) problems.lostChosenEdges++;
      if (live.some((e) => !layout.usable[e])) problems.brokenMaps++;
      const faces = findFaces(graph, true);
      if (!faces) {
        problems.brokenMaps++;
        continue;
      }

      // The dual.
      const curves = dualEdges(graph, faces);
      for (const e of live) {
        const curve = curves[e]!;
        dualLengths.push(curve.slice(1).reduce((sum, p, i) => sum + angle(curve[i], p), 0));

        // It starts and ends at the centres of the faces either side...
        const ends = graph.trianglesAt[e].map((t) => faces.list[faces.of[t]].centre);
        const joined = [curve[0], curve[curve.length - 1]].every((p) => ends.some((c) => angle(p, c) < 1e-6));
        if (!joined) problems.dualEdgesNotJoined++;
        // ...and bends gently: the sharpest turn from one step to the next.
        for (let i = 1; i + 1 < curve.length; i++) {
          const before = sub(curve[i], curve[i - 1]);
          const after = sub(curve[i + 1], curve[i]);
          const bend = Math.acos(Math.max(-1, Math.min(1, dot(before, after) / (Math.hypot(...before) * Math.hypot(...after)))));
          sharpestBend = Math.max(sharpestBend, (bend * 180) / Math.PI);
        }
        // Its own edge it crosses at its middle point, which lies exactly on that edge: so all
        // the points before must be on one side, and all those after on the other.
        const [eu, ev] = graph.edges[e].map((end) => graph.points[end]);
        const across = cross(eu, ev);
        const side = (p: Vec3) => Math.sign(dot(across, p));
        const middle = curve.length >> 1;
        const crossesOnce =
          curve.slice(0, middle).every((p) => side(p) === side(curve[0])) &&
          curve.slice(middle + 1).every((p) => side(p) === -side(curve[0])) &&
          angle(curve[middle], eu) < angle(eu, ev) &&
          angle(curve[middle], ev) < angle(eu, ev);
        if (!crossesOnce) problems.dualCrossings++;

        for (const f of live) {
          if (f === e) continue;
          const [u, v] = graph.edges[f].map((end) => graph.points[end]);
          problems.dualCrossings += curve.slice(1).filter((p, i) => arcsCross(curve[i], p, u, v)).length;
          if (f <= e) continue;
          const other = curves[f]!;
          for (let i = 0; i + 1 < curve.length; i++) {
            for (let j = 0; j + 1 < other.length; j++) {
              // Dual edges that meet at a dual vertex touch there, which is not a crossing.
              const touching = [curve[i], curve[i + 1]].some((p) => [other[j], other[j + 1]].some((q) => angle(p, q) < 1e-6));
              if (!touching && arcsCross(curve[i], curve[i + 1], other[j], other[j + 1])) problems.dualCrossings++;
            }
          }
        }
      }

      // The colouring.
      const colour = fourColour(graph, faces);
      for (const e of live) {
        const [s, t] = graph.trianglesAt[e].map((triangle) => faces.of[triangle]);
        if (colour[s] === colour[t] || colour[s] < 0) problems.colourClashes++;
      }

      widen(sizes.vertices, graph.points.filter((_, v) => isVertex(graph, v)).length);
      widen(sizes.edges, live.length);
      widen(sizes.faces, faces.list.length);
      for (const face of faces.list) worstFront = Math.min(worstFront, face.front);
    }
  }

  dualLengths.sort((a, b) => a - b);
  const total = graphs * rounds;
  return {
    rounds: total,
    problems,
    slides,
    sizes,
    dualEdgeLength: { median: dualLengths[dualLengths.length >> 1], longest: dualLengths[dualLengths.length - 1] },
    sharpestBend,
    worstFront,
    changesShort,
    milliseconds: { create: time.create / graphs, layOut: time.layOut / total, wave: time.mutate / total },
  };
}

function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** Do two short arcs on the sphere cross? (dot(a, c) > 0 rules out arcs on opposite sides of the sphere.) */
function arcsCross(a: Vec3, b: Vec3, c: Vec3, d: Vec3): boolean {
  const n1 = cross(a, b);
  const n2 = cross(c, d);
  return dot(a, c) > 0 && dot(n1, c) * dot(n1, d) < 0 && dot(n2, a) * dot(n2, b) < 0;
}
