// The minimum spanning tree of the graph on the sphere: the edges that join every vertex to every
// other, with no loops, for the least length in all. Each edge's length is its length on the
// sphere - the great-circle arc it is drawn as - so the tree is the one the eye would pick out.
//
// It is found Kruskal's way: take the edges from shortest to longest, keeping each one that joins
// two pieces not yet joined, and passing over each one that would close a loop. The order is
// kept as well, since the animation follows it: small trees start up all over the sphere, grow,
// and join into one.

import { type Graph, liveEdges } from './graph';
import { angle } from './vec';

export interface SpanningTree {
  order: number[]; // the edges of the graph, shortest first
  kept: boolean[]; // kept[e]: edge e is in the tree
}

export function spanningTree(graph: Graph): SpanningTree {
  const length = (e: number) => angle(graph.points[graph.edges[e][0]], graph.points[graph.edges[e][1]]);
  const order = liveEdges(graph).sort((a, b) => length(a) - length(b));

  // Which piece each vertex is in: each points towards another vertex of its piece, until one
  // points to itself, which stands for the whole piece. (Along the way the pointers are
  // shortened, so that following them stays quick.)
  const towards = graph.points.map((_, v) => v);
  const pieceOf = (v: number): number => {
    while (towards[v] !== v) v = towards[v] = towards[towards[v]];
    return v;
  };

  const kept = graph.edges.map(() => false);
  for (const e of order) {
    const [a, b] = graph.edges[e].map(pieceOf);
    if (a === b) continue; // already joined: this edge would close a loop
    towards[a] = b;
    kept[e] = true;
  }
  return { order, kept };
}
