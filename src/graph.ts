// A planar graph that lives on the unit sphere.
//
// We scatter points on the sphere and triangulate them (the Delaunay triangulation of points on a
// sphere is just their convex hull). The graph we show is a subgraph of that triangulation: every
// edge is either on or off, and a point with no edges on is simply not a vertex right now.
// Edges of a triangulation never cross, so *any* choice of edges is a planar graph.
//
// Every change to the graph is a set of edges switched on or off, and it is only kept if the
// result is still a proper map (connected, no bridges, a centre in every face - see faces.ts)
// with no face too large or too cramped.

import { type Face, type Faces, FRONT_ON, findFaces } from './faces';
import { type Vec3, add, sub, cross, dot, normalize } from './vec';

export interface Triangle {
  corners: [number, number, number]; // counter-clockwise, seen from outside the sphere
  edges: [number, number, number];
  centre: Vec3;
}

export interface Graph {
  points: Vec3[]; // positions on the unit sphere
  edges: [number, number][]; // every edge of the triangulation
  on: boolean[]; // on[e]: edge e is currently part of the graph
  edgesAt: number[][]; // edgesAt[v]: the edges touching point v
  triangles: Triangle[];
  trianglesAt: number[][]; // trianglesAt[e]: the two triangles either side of edge e
  targetVertices: number; // how many vertices the graph likes to have...
  targetEdges: number; // ...and how many edges
}

/**
 * A change in which one vertex slides out of place or into it:
 *
 *   subdivide  the edge u-w becomes the path u-v-w: v slides out of the middle of the edge
 *   smooth     the reverse: v slides back into the middle, and the path becomes the edge u-w
 *   contract   the edge u-v shrinks to nothing: v slides into u, and v's other edges swing over to u
 *   split      the reverse: v slides out of u, taking two of u's edges with it
 *
 * The vertex only ever slides across triangles of the triangulation, which hold nothing else,
 * so nothing crosses while it moves.
 */
export interface Slide {
  kind: 'subdivide' | 'smooth' | 'contract' | 'split';
  vertex: number; // v
  anchor: number[]; // v slides out of (or into) the point halfway between these
  merged: number[]; // the edges there are while v is merged in...
  spread: number[]; // ...and the edges there are while it is out
}

/** What of the triangulation has a place in the flat drawing: anything not inside the opening. */
export interface Drawable {
  usable: boolean[]; // per edge
  drawn: boolean[]; // per triangle
}

// Faces are kept from growing very large: a graph of big and tiny faces has a dual full of
// long, sweeping edges.
const MAX_FACE = 8; // no face of the graph may cover more triangles than this...
const MAX_REACH = 0.66; // ...or have a side whose middle is further than this (in radians) from its centre
const ROOMY = 0.07; // a face whose centre is closer than this to one of its sides is cramped

const pick = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

export const liveEdges = (graph: Graph): number[] => graph.edges.map((_, e) => e).filter((e) => graph.on[e]);

export const liveEdgesAt = (graph: Graph, v: number): number[] => graph.edgesAt[v].filter((e) => graph.on[e]);

export const isVertex = (graph: Graph, v: number): boolean => graph.edgesAt[v].some((e) => graph.on[e]);

export const otherEnd = (graph: Graph, e: number, v: number): number =>
  graph.edges[e][0] === v ? graph.edges[e][1] : graph.edges[e][0];

export const edgeBetween = (graph: Graph, a: number, b: number): number =>
  graph.edgesAt[a].find((e) => otherEnd(graph, e, a) === b)!;

/** A random graph: `pointCount` points are triangulated, about `vertexCount` of them end up in use. */
export function createGraph(pointCount = 46, vertexCount = 34, edgesPerVertex = 1.6): Graph {
  const points = scatterPoints(pointCount);
  const graph: Graph = {
    points,
    edges: [],
    on: [],
    edgesAt: points.map(() => []),
    triangles: [],
    trianglesAt: [],
    targetVertices: vertexCount,
    targetEdges: Math.round(vertexCount * edgesPerVertex),
  };

  // Look up (or create) the edge between two points.
  const edgeIds = new Map<number, number>();
  const edge = (a: number, b: number): number => {
    const key = Math.min(a, b) * pointCount + Math.max(a, b);
    if (!edgeIds.has(key)) {
      edgeIds.set(key, graph.edges.length);
      graph.edgesAt[a].push(graph.edges.length);
      graph.edgesAt[b].push(graph.edges.length);
      graph.edges.push([a, b]);
      graph.on.push(true);
      graph.trianglesAt.push([]);
    }
    return edgeIds.get(key)!;
  };

  for (let [a, b, c] of hullTriangles(points)) {
    if (dot(cross(points[a], points[b]), points[c]) < 0) [b, c] = [c, b]; // make it counter-clockwise
    const edges: [number, number, number] = [edge(a, b), edge(b, c), edge(c, a)];
    for (const e of edges) graph.trianglesAt[e].push(graph.triangles.length);
    graph.triangles.push({ corners: [a, b, c], edges, centre: normalize(add(add(points[a], points[b]), points[c])) });
  }

  // Start from the full triangulation and take things away. First whole vertices...
  for (const v of shuffled(points.map((_, i) => i))) {
    if (vertexCountOf(graph) <= vertexCount) break;
    remove(graph, liveEdgesAt(graph, v), floorOf(graph));
  }
  // ...then a side of each awkward face, merging it into a neighbour (thin triangles are awkward)...
  for (let pass = 0; pass < 60; pass++) {
    const floor = floorOf(graph);
    const worstFirst = findFaces(graph)!.list.filter(awkward).sort((a, b) => a.room + a.front - (b.room + b.front));
    const merged = worstFirst.some((face) => shuffled(face.sides).some((side) => remove(graph, [side], floor)));
    if (!merged) break;
  }
  // ...then edges at random.
  const floor = floorOf(graph);
  for (let tries = 0; tries < 1500 && liveEdges(graph).length > graph.targetEdges; tries++) {
    remove(graph, [pick(liveEdges(graph))!], floor);
  }
  return graph;
}

/**
 * Give the graph a new size to drift towards, picked at random. Called now and then, it keeps
 * the graph changing character: sometimes few vertices and many faces, a dense mesh; sometimes
 * many vertices and few faces, all long loops.
 */
export function retarget(graph: Graph): void {
  const spare = 4 + Math.floor(13 * Math.random()); // points left out of the graph
  graph.targetVertices = graph.points.length - spare;
  graph.targetEdges = Math.round(graph.targetVertices * (1.35 + 0.5 * Math.random()));
}

/**
 * Change the graph a few times over, all at once: up to `count` changes, each to a part of the
 * graph none of the others touch. Hands them over one by one.
 *
 * Changes that share no point can be animated together: a sliding vertex only ever sweeps the
 * triangles between its own points, and no edge of another change can pass through those.
 */
export function* mutateMany(graph: Graph, drawable: Drawable, keep: number, count: number): Generator<Change, void> {
  const busy = new Set<number>(); // points that some change already uses
  let made = 0;
  for (let tries = 0; made < count && tries < count * 3; tries++) {
    const change = mutate(graph, drawable, keep, busy);
    if (!change) continue;
    for (const e of change.edges) graph.edges[e].forEach((point) => busy.add(point));
    made++;
    yield change; // each change is made as it is handed over, so they can be spread out
  }
}

/** A change made to the graph: the edges it switched on or off, and the details if it slides a vertex. */
export interface Change {
  edges: number[];
  slide: Slide | null;
}

/**
 * Change the graph a little: remove an edge, a whole ear or a vertex; add an edge, a new ear or
 * a new vertex; subdivide or smooth an edge; contract an edge or split a vertex. Only what has a
 * place in the flat drawing may be used, edge `keep` is never touched, and neither is any of the
 * `busy` points.
 */
export function mutate(graph: Graph, drawable: Drawable, keep: number, busy = new Set<number>()): Change | null {
  const floor = floorOf(graph);
  const { usable } = drawable;
  const kinds = [
    () => proposeRemoval(graph, keep),
    () => proposeAddition(graph, usable),
    () => proposeVertexRemoval(graph, keep),
    () => proposeHub(graph, usable),
    () => proposeSubdivision(graph, drawable, keep, 'subdivide'),
    () => proposeSubdivision(graph, drawable, keep, 'smooth'),
    () => proposeContraction(graph, drawable, keep),
    () => proposeSplit(graph, drawable, keep),
  ];

  // Left to pure chance the graph drifts: it gains vertices and loses faces. So look at a few
  // changes that are allowed and make the one that leaves the graph nearest its usual size -
  // give or take, so that it does not always pick the same kind.
  let best: Change | null = null;
  let bestScore = Infinity;
  for (let tries = 0, found = 0; tries < 40 && found < 3; tries++) {
    const proposal = pick(kinds)!();
    if (!proposal || proposal.edges.some((e) => graph.edges[e].some((point) => busy.has(point)))) continue;
    if (!flip(graph, proposal.edges, floor)) continue;
    // (Changes that slide a vertex are the most fun to watch, so they get a head start.)
    const score = offTarget(graph) + 3 * Math.random() - (proposal.slide ? 1.5 : 0);
    toggle(graph, proposal.edges); // take it back for now
    found++;
    if (score < bestScore) {
      best = proposal;
      bestScore = score;
    }
  }
  if (!best) return null;
  toggle(graph, best.edges);
  return best;
}

const vertexCountOf = (graph: Graph): number => graph.points.filter((_, v) => isVertex(graph, v)).length;

/**
 * How far the graph is from the size it likes to be, counting vertices and faces.
 * (By Euler's formula the number of faces is edges - vertices + 2.)
 */
function offTarget(graph: Graph): number {
  const vertices = vertexCountOf(graph);
  const edges = liveEdges(graph).length;
  return Math.abs(vertices - graph.targetVertices) + Math.abs(edges - vertices - (graph.targetEdges - graph.targetVertices));
}

// ---------------------------------------------------------------------------------------------
// Building the triangulation

function randomUnitVector(): Vec3 {
  const z = Math.random() * 2 - 1;
  const angle = Math.random() * 2 * Math.PI;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(angle), r * Math.sin(angle), z];
}

/** Random but evenly spread points: each new point is the best of a few random candidates. */
function scatterPoints(count: number): Vec3[] {
  const points: Vec3[] = [];
  while (points.length < count) {
    let best = randomUnitVector();
    let bestGap = -1;
    for (let i = 0; i < 20; i++) {
      const candidate = randomUnitVector();
      const gap = Math.min(2, ...points.map((p) => 1 - dot(p, candidate)));
      if (gap > bestGap) {
        best = candidate;
        bestGap = gap;
      }
    }
    points.push(best);
  }
  return points;
}

/**
 * Convex hull by brute force: three points form a hull triangle exactly when every other point
 * lies on the same side of their plane. O(n^4), which for a few dozen points is instant.
 */
function hullTriangles(points: Vec3[]): [number, number, number][] {
  const n = points.length;
  const triangles: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const normal = cross(sub(points[j], points[i]), sub(points[k], points[i]));
        let above = 0;
        let below = 0;
        for (let m = 0; m < n && !(above && below); m++) {
          if (m === i || m === j || m === k) continue;
          if (dot(normal, sub(points[m], points[i])) > 0) above++;
          else below++;
        }
        if (!above || !below) triangles.push([i, j, k]);
      }
    }
  }
  return triangles;
}

function shuffled<T>(list: T[]): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Changing the graph

/** The least a face's centre may have of room, and of facing its sides front on (see faces.ts). */
interface Floor {
  room: number;
  front: number;
}

/** Is a face too cramped, or does its centre see one of its sides too nearly edge-on? */
const awkward = (face: Face): boolean => face.room < ROOMY || face.front < FRONT_ON;

/** Is the graph a proper map, with no face too large or below the floor? */
function allowed(graph: Graph, floor: Floor): boolean {
  const faces = findFaces(graph);
  const fits = (face: Face) =>
    face.triangles.length <= MAX_FACE && face.reach <= MAX_REACH && face.room >= floor.room && face.front >= floor.front;
  return faces !== null && faces.list.every(fits);
}

/**
 * The floor for a change: no face may be more cramped than ROOMY, or see a side less front on
 * than FRONT_ON - or, while the graph still has a face worse than that, worse than that face.
 * So a change can only ever make the faces better, until they are all good enough.
 */
function floorOf(graph: Graph): Floor {
  const faces = findFaces(graph) as Faces; // the graph is always a proper map between changes
  return {
    room: Math.min(ROOMY, ...faces.list.map((face) => face.room)),
    front: Math.min(FRONT_ON, ...faces.list.map((face) => face.front)),
  };
}

/** Flip the given edges between on and off. */
function toggle(graph: Graph, edges: number[]): void {
  for (const e of edges) graph.on[e] = !graph.on[e];
}

/** Flip the given edges, unless the result is not allowed (in which case nothing changes and it returns false). */
function flip(graph: Graph, edges: number[], floor: Floor): boolean {
  toggle(graph, edges);
  if (allowed(graph, floor)) return true;
  toggle(graph, edges);
  return false;
}

/**
 * Everything that goes when the given edges are switched off: the edges themselves, and any
 * path left dangling by their going - which is how a whole ear disappears.
 */
function withDanglingPaths(graph: Graph, edges: number[]): number[] {
  const going: number[] = [];
  const toCheck: number[] = [];
  const switchOff = (e: number) => {
    graph.on[e] = false;
    going.push(e);
    toCheck.push(...graph.edges[e]);
  };

  edges.forEach(switchOff);
  while (toCheck.length) {
    const left = liveEdgesAt(graph, toCheck.pop()!);
    if (left.length === 1) switchOff(left[0]);
  }
  for (const e of going) graph.on[e] = true; // this only works out what would go
  return going;
}

/** Switch the given edges off, along with any paths that leaves dangling - if the result is allowed. */
function remove(graph: Graph, edges: number[], floor: Floor): boolean {
  return flip(graph, withDanglingPaths(graph, edges), floor);
}

/** Remove a random edge, or the whole ear it is part of. */
function proposeRemoval(graph: Graph, keep: number): Change | null {
  const edges = withDanglingPaths(graph, [pick(liveEdges(graph))!]);
  return edges.includes(keep) ? null : { edges, slide: null };
}

/** Remove a random vertex: all its edges go, and any paths that leaves dangling. */
function proposeVertexRemoval(graph: Graph, keep: number): Change | null {
  const vertex = pick(graph.points.map((_, v) => v).filter((v) => liveEdgesAt(graph, v).length >= 3));
  if (vertex === undefined) return null;
  const edges = withDanglingPaths(graph, liveEdgesAt(graph, vertex));
  return edges.includes(keep) ? null : { edges, slide: null };
}

/** Add a new vertex inside a face, joined to three or four of the vertices around it. */
function proposeHub(graph: Graph, usable: boolean[]): Change | null {
  const spokesOf = (v: number) => graph.edgesAt[v].filter((e) => usable[e] && isVertex(graph, otherEnd(graph, e, v)));
  const centre = pick(graph.points.map((_, v) => v).filter((v) => !isVertex(graph, v) && spokesOf(v).length >= 3));
  if (centre === undefined) return null;
  const count = Math.random() < 0.5 ? 3 : 4;
  return { edges: shuffled(spokesOf(centre)).slice(0, count), slide: null };
}

/**
 * Switch on an unused edge that touches the graph. If its far end is an unused point, keep
 * walking through unused points until the path rejoins the graph: that path is a new ear.
 */
function proposeAddition(graph: Graph, usable: boolean[]): Change | null {
  const inGraph = (v: number) => isVertex(graph, v);
  const free = (e: number) => usable[e] && !graph.on[e];

  const first = pick(graph.edges.map((_, e) => e).filter((e) => free(e) && graph.edges[e].some(inGraph)));
  if (first === undefined) return null;
  let [start, v] = graph.edges[first];
  if (!inGraph(start)) [start, v] = [v, start];

  const path = [first];
  const visited = new Set([start, v]);
  while (!inGraph(v)) {
    const onward = graph.edgesAt[v].filter((e) => free(e) && !visited.has(otherEnd(graph, e, v)));
    const rejoining = onward.filter((e) => inGraph(otherEnd(graph, e, v)));
    const next = pick(rejoining.length ? rejoining : onward);
    if (next === undefined || path.length >= 4) return null;
    path.push(next);
    v = otherEnd(graph, next, v);
    visited.add(v);
  }
  return { edges: path, slide: null };
}

// ---------------------------------------------------------------------------------------------
// Changes that slide a vertex

/** The corners opposite edge u-v in the two triangles either side of it. */
function apexes(graph: Graph, edge: number): number[] {
  const [u, v] = graph.edges[edge];
  return graph.trianglesAt[edge].map((t) => graph.triangles[t].corners.find((corner) => corner !== u && corner !== v)!);
}

/** Is the triangle with these corners part of the flat drawing? (A sliding vertex sweeps across it.) */
function sweepable(graph: Graph, drawable: Drawable, a: number, b: number, c: number): boolean {
  const triangle = graph.trianglesAt[edgeBetween(graph, a, b)].find((t) => graph.triangles[t].corners.includes(c))!;
  return drawable.drawn[triangle];
}

/**
 * Subdivide: replace an edge u-w by the path u-v-w, where v is an unused point that forms a
 * triangle with u and w. Smooth: the reverse, for a vertex v whose only two edges are u-v, v-w.
 */
function proposeSubdivision(graph: Graph, drawable: Drawable, keep: number, kind: 'subdivide' | 'smooth'): Change | null {
  const options: Slide[] = [];
  graph.edges.forEach(([u, w], edge) => {
    for (const v of apexes(graph, edge)) {
      const halves = [edgeBetween(graph, u, v), edgeBetween(graph, v, w)];
      const all = [edge, ...halves];
      if (all.includes(keep) || !all.every((e) => drawable.usable[e]) || !sweepable(graph, drawable, u, w, v)) continue;

      const degree = liveEdgesAt(graph, v).length;
      const possible =
        kind === 'subdivide'
          ? graph.on[edge] && degree === 0
          : !graph.on[edge] && degree === 2 && halves.every((e) => graph.on[e]);
      if (possible) options.push({ kind, vertex: v, anchor: [u, w], merged: [edge], spread: halves });
    }
  });

  // Either way, the edge and the two halves all change over.
  const slide = pick(options);
  return slide ? { edges: [...slide.merged, ...slide.spread], slide } : null;
}

/**
 * Contract the edge u-v: v merges into u, and each of v's other edges, v-w, becomes u-w. In a
 * triangulation that is only possible when every such w is one of the two corners opposite
 * u-v, and then v slides into u across the triangles u-v-w, crossing nothing. (If u-w is
 * already an edge, v-w simply merges into it.)
 */
function proposeContraction(graph: Graph, drawable: Drawable, keep: number): Change | null {
  const options: Slide[] = [];
  for (const edge of liveEdges(graph)) {
    for (const [u, v] of [graph.edges[edge], [graph.edges[edge][1], graph.edges[edge][0]]]) {
      const own = liveEdgesAt(graph, v); // v's edges: u-v and the ones to its other neighbours
      const others = own.map((e) => otherEnd(graph, e, v)).filter((w) => w !== u);
      const corners = apexes(graph, edge);
      if (own.includes(keep) || !others.length || !others.every((w) => corners.includes(w))) continue;
      if (!others.every((w) => drawable.usable[edgeBetween(graph, u, w)] && sweepable(graph, drawable, u, v, w))) continue;
      const merged = others.map((w) => edgeBetween(graph, u, w)).filter((e) => !graph.on[e]);
      options.push({ kind: 'contract', vertex: v, anchor: [u], merged, spread: own });
    }
  }
  const slide = pick(options);
  return slide ? { edges: [...slide.merged, ...slide.spread], slide } : null;
}

/**
 * Split a vertex u, the reverse of a contraction: a new vertex v slides out of u, taking with it
 * the two edges from u to the corners opposite u-v, and staying joined to u.
 */
function proposeSplit(graph: Graph, drawable: Drawable, keep: number): Change | null {
  const options: Slide[] = [];
  graph.edges.forEach(([a, b], edge) => {
    for (const [u, v] of [[a, b], [b, a]]) {
      if (!isVertex(graph, u) || isVertex(graph, v) || edge === keep || !drawable.usable[edge]) continue;
      const corners = apexes(graph, edge);
      const taken = corners.map((w) => edgeBetween(graph, u, w));
      const given = corners.map((w) => edgeBetween(graph, v, w));
      if (!taken.every((e) => graph.on[e] && e !== keep) || !given.every((e) => drawable.usable[e])) continue;
      if (!corners.every((w) => sweepable(graph, drawable, u, v, w))) continue;
      options.push({ kind: 'split', vertex: v, anchor: [u], merged: taken, spread: [edge, ...given] });
    }
  });
  const slide = pick(options);
  return slide ? { edges: [...slide.merged, ...slide.spread], slide } : null;
}