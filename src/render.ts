// Drawing the graph for one frame, over the halftone backdrop.
//
// Every point drawn has two homes: its place on the sphere and its place in the planar drawing.
// As the sphere unfolds we slide between the two (in chart coordinates) and hand the result to
// place(), which puts it on the unfolding surface. So an edge is a great-circle arc on the
// sphere, a straight line in the plane, and something in between along the way.
//
// Things are drawn in two layers: first whatever faces away from us (the far side of the
// sphere, seen through it), then whatever faces us. On the closed sphere three more things can
// be drawn: a colouring of the faces, which goes between the layers, the dual graph, which goes
// on top, and a spanning tree, picked out along the graph's own edges. Everything takes its colours from the current plate (see plates.ts).

import type { Graph } from './graph';
import type { Faces } from './faces';
import { type Plate, type Colour, css, inkAt, mix } from './plates';
import { type Vec2, type Vec3, add, angle, blend, dot, normalize, slerp, lerp, smoothstep, ease } from './vec';
import { type View, type Spot, chart, place, onSphere, silhouette, tearFacing, project, visiblePart, SPHERE_OUTLINE } from './view';

export interface Scene {
  graph: Graph;
  view: View;
  plate: Plate;
  flat: Vec2[]; // flat[v]: where point v sits in the planar drawing
  grow: Float32Array; // per edge, 0..1: how much of the edge is drawn
  fresh: Float32Array; // per edge, 0..1: how recently the edge changed (it glows, then fades back)
  pulls: Map<number, Pull>;
  chosenEdge: number; // the highlighted edge, or -1
  highlight: number; // 0..1: strength of the highlight
  dual: DualLayer | null;
  colours: ColourLayer | null;
  tree: TreeLayer | null;
  fade: number; // 0..1: the whole drawing fades out while the ball is a globe
}

/**
 * A vertex sliding out of place, or into it (see Slide in graph.ts): out of the point halfway
 * between its anchors, or back into it.
 */
export interface Pull {
  anchor: number[];
  amount: number; // 0 = at the anchor, 1 = at its own position
  direction: 1 | -1; // sliding out or sliding in
  merged: number[]; // the edges shown once it has slid in...
  spread: number[]; // ...and while it is out
}

/** The dual graph. Each dual edge grows out of the middle of the edge it crosses, both ways at once. */
export interface DualLayer {
  curves: (Vec3[] | null)[]; // curves[e]: the dual edge of edge e, as points along it
  centres: Vec3[]; // centres[f]: the dual vertex in face f
  sides: number[][]; // sides[f]: the edges around face f, whose dual edges meet at that vertex
  grow: Float32Array; // per edge, 0..1: how much of the dual edge is drawn
  show: Float32Array; // per face, 0..1: size of the dual vertex
}

/** A colouring of the faces. */
export interface ColourLayer {
  faces: Faces;
  colour: number[]; // colour[f]: which of the four colours face f has
  show: Float32Array; // per face, 0..1: how far its colour has faded in
}

/** A spanning tree: its edges are lit in the accent, from the middle out, and the rest step back. */
export interface TreeLayer {
  kept: boolean[]; // kept[e]: edge e is in the tree
  lit: Float32Array; // per edge, 0..1: how much of a tree edge is lit
  dim: Float32Array; // per edge, 0..1: how far an edge left out of the tree has stepped back
  strength: number; // 0..1: the whole tree fades with this
}

/** A vertex of the graph, ready to be drawn. */
interface Vertex {
  v: number;
  at: Spot;
  size: number; // 0..1: it appears along with its edges
  ink: number; // 0..1: and is inked like them
}

// Lines are drawn in a fixed number of strengths (as opacities), so that all the pieces of
// line of one strength can go in one path. Parts of the graph on the far side of the sphere
// are drawn fainter.
const LEVELS = 16;
const levelOf = (strength: number) => Math.round(Math.max(0, Math.min(1, strength)) * (LEVELS - 1));

const FAR_SIDE = 0.22; // strength of lines on the far side
const GHOST = 0.24; // strength of the graph while its dual is showing

const MAX_STEP = Math.cos(0.12); // on the sphere, edges are drawn in steps of at most 0.12 radians
const MAX_BEND = 0.3; // ...and split further while a step bends by more than this many pixels
const FILL_STEP = 0.08; // the sides of a filled face are drawn in steps of at most this many radians
const TAU = Math.PI * 2;

/** Line strength on the closed sphere, given which way the surface faces there. */
const nearness = (facing: number) => lerp(FAR_SIDE, 1, smoothstep(-0.1, 0.3, facing));

/**
 * The same for the dual graph, which is only drawn on the side facing us: with the graph still
 * faintly there, a second dual showing through from the back would be too much.
 */
const dualNearness = (facing: number) => smoothstep(-0.05, 0.3, facing);

/** One path per strength, ready to be filled with pieces of line. */
const levels = () => Array.from({ length: LEVELS }, () => new Path2D());

/** Stroke a set of paths made by levels() in one colour, faintest first. */
function strokeLevels(ctx: CanvasRenderingContext2D, paths: Path2D[], colour: Colour, width: number): void {
  ctx.lineWidth = width;
  paths.forEach((path, level) => {
    if (level === 0) return;
    ctx.strokeStyle = css(colour, level / (LEVELS - 1));
    ctx.stroke(path);
  });
}

/**
 * Stroke a line that glows: a wide, faint stroke under the line itself. (Much cheaper than the
 * canvas's own shadow blur, which is slow on phones.)
 */
function glowLine(ctx: CanvasRenderingContext2D, path: Path2D, colour: Colour, strength: number, width: number): void {
  ctx.strokeStyle = css(colour, 0.18 * strength);
  ctx.lineWidth = width + 5;
  ctx.stroke(path);
  ctx.strokeStyle = css(colour, strength);
  ctx.lineWidth = width;
  ctx.stroke(path);
}

export function draw(ctx: CanvasRenderingContext2D, scene: Scene, viewportSize: number): void {
  const { graph, view, pulls, dual, colours, tree, plate } = scene;
  const unfold = view.unfold;

  // Where each point sits in the planar drawing right now (one may be sliding).
  const flat = scene.flat.map((position, v): Vec2 => {
    const pull = pulls.get(v);
    if (!pull) return position;
    const from = [0, 1].map((i) => pull.anchor.reduce((sum, a) => sum + scene.flat[a][i], 0) / pull.anchor.length);
    const t = ease(pull.amount);
    return [lerp(from[0], position[0], t), lerp(from[1], position[1], t)];
  });

  /** Screen position of something that lives at p on the sphere and at f in the plane. */
  const spot = (p: Vec3, f: Vec2): Spot => {
    if (unfold === 0) return onSphere(view, p);
    if (unfold === 1) return place(view, f[0], f[1]);
    const q = chart(view.frame, p);
    return place(view, lerp(q[0], f[0], unfold), lerp(q[1], f[1], unfold));
  };

  /** How strong to make a line, given which way the surface faces there. */
  const strength = (facing: number) => lerp(nearness(facing), 1, unfold);

  // The graph steps back behind its dual. Over coloured faces it becomes a fine, muted keyline.
  // So do the edges left out of a spanning tree.
  const edgeInk = graph.edges.map((_, e) => (dual ? lerp(1, GHOST, dual.grow[e]) : 1) * (tree ? lerp(1, GHOST, tree.dim[e]) : 1));
  const edgeKey = graph.edges.map((_, e) => {
    if (!colours) return 0;
    const [s, t] = graph.trianglesAt[e].map((triangle) => colours.faces.of[triangle]);
    return smoothstep(0.3, 1, (colours.show[s] + colours.show[t]) / 2);
  });

  // --- Sorting everything into the two layers ------------------------------------------------
  const newLayer = () => ({
    lines: levels(),
    keylines: levels(),
    chosen: new Path2D(),
    glows: [] as { path: Path2D; strength: number }[], // edges that changed a moment ago
    tree: new Path2D(), // the lit part of the spanning tree
    vertices: [] as Vertex[],
  });
  const layers = [newLayer(), newLayer()]; // facing away from us, facing us
  const layerOf = (facing: number) => layers[facing < 0 ? 0 : 1];

  // The edge being traced: its strength, how much of a keyline it is, and whether it is the
  // chosen edge or a glowing one.
  let ink = 1;
  let key = 0;
  let isChosen = false;
  let glow: Path2D[] | null = null; // one path for each layer
  let treeOnly = false; // tracing the lit part of a tree edge, which goes in the tree's path alone

  // Trace an edge from a to b (each given as sphere point, plane point and screen spot),
  // halving it until every piece is short and looks straight on screen.
  const trace = (a: Vec3, fa: Vec2, sa: Spot, b: Vec3, fb: Vec2, sb: Spot, depth: number): void => {
    const mid = normalize(add(a, b));
    const fm: Vec2 = [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2];
    const sm = spot(mid, fm);
    const bend = Math.hypot(sm.x - (sa.x + sb.x) / 2, sm.y - (sa.y + sb.y) / 2);
    const long = unfold < 1 && dot(a, b) < MAX_STEP;

    if (depth < 9 && (bend > MAX_BEND || long)) {
      trace(a, fa, sa, mid, fm, sm, depth + 1);
      trace(mid, fm, sm, b, fb, sb, depth + 1);
      return;
    }
    const layer = layerOf(sm.facing);
    const front = layer === layers[1];
    if (treeOnly) {
      layer.tree.moveTo(sa.x, sa.y);
      layer.tree.lineTo(sb.x, sb.y);
      return;
    }
    const lineStrength = strength(sm.facing) * ink;
    const keyed = front ? key : 0; // round the back there is no colour to sit on
    const paths = [layer.lines[levelOf(lineStrength * (1 - keyed))], layer.keylines[levelOf(lineStrength * keyed)]];
    if (isChosen) paths.push(layer.chosen);
    if (glow) paths.push(glow[front ? 1 : 0]);
    for (const path of paths) {
      path.moveTo(sa.x, sa.y);
      path.lineTo(sb.x, sb.y);
    }
  };

  graph.edges.forEach(([i, j], e) => {
    const grown = smoothstep(0, 1, scene.grow[e]);
    if (grown < 0.01) return;
    // An edge that is appearing or disappearing is drawn only part of the way along.
    const a = graph.points[i];
    const b = grown < 1 ? slerp(a, graph.points[j], grown) : graph.points[j];
    const fa = flat[i];
    const fb: Vec2 = [lerp(fa[0], flat[j][0], grown), lerp(fa[1], flat[j][1], grown)];
    ink = edgeInk[e];
    key = edgeKey[e];
    isChosen = e === scene.chosenEdge;
    glow = null;
    if (!isChosen && scene.fresh[e] > 0) {
      glow = layers.map((layer) => {
        const path = new Path2D();
        layer.glows.push({ path, strength: smoothstep(0, 1, scene.fresh[e]) });
        return path;
      });
    }
    trace(a, fa, spot(a, fa), b, fb, spot(b, fb), 0);

    // An edge of a spanning tree is lit from its middle out.
    const lit = tree?.kept[e] ? tree.lit[e] : 0;
    if (lit > 0.005 && grown >= 1) {
      const [u0, u1] = [0.5 - lit / 2, 0.5 + lit / 2];
      const [p0, p1] = [slerp(a, b, u0), slerp(a, b, u1)];
      const f0: Vec2 = [lerp(fa[0], fb[0], u0), lerp(fa[1], fb[1], u0)];
      const f1: Vec2 = [lerp(fa[0], fb[0], u1), lerp(fa[1], fb[1], u1)];
      treeOnly = true;
      trace(p0, f0, spot(p0, f0), p1, f1, spot(p1, f1), 0);
      treeOnly = false;
    }
  });

  graph.points.forEach((p, v) => {
    const size = smoothstep(0, 1, Math.max(...graph.edgesAt[v].map((e) => scene.grow[e]))); // a vertex appears with its edges
    if (size < 0.02) return;
    const at = spot(p, flat[v]);
    const live = graph.edgesAt[v].filter((e) => graph.on[e]);
    const ink = live.length ? live.reduce((sum, e) => sum + edgeInk[e], 0) / live.length : 1; // ...and is inked like them
    layerOf(at.facing).vertices.push({ v, at, size, ink });
  });

  // --- Putting it on the canvas --------------------------------------------------------------
  const baseRadius = Math.max(2.4, Math.min(3.8, viewportSize * 0.004));
  const chosenEnds: number[] = scene.chosenEdge >= 0 ? graph.edges[scene.chosenEdge] : [];
  const keyAt = (v: number) => Math.max(0, ...graph.edgesAt[v].filter((e) => graph.on[e]).map((e) => edgeKey[e]));

  const drawVertex = ({ v, at, size, ink }: Vertex, front: boolean): void => {
    const near = strength(at.facing);
    // Round the back, a vertex too faint to make out is left out: drawn, it would only be a speck.
    if (!front && near * ink < 0.12) return;
    const pull = pulls.get(v);
    const isNew = pull ? 1 - smoothstep(0.6, 1, pull.amount) : 0; // a sliding vertex glows with its edges
    const emphasis = chosenEnds.includes(v) ? scene.highlight : isNew;
    const steppedBack = dual ? (1 - ink) / (1 - GHOST) : 0; // behind the dual, vertices shrink a little too
    // Over the colours the vertices give way, leaving just the keylines between the faces.
    const keyed = front ? keyAt(v) : 0;
    const shown = (1 - keyed) * size;
    if (shown < 0.02) return;
    const radius = baseRadius * shown * lerp(0.65, 1, near) * (1 - 0.3 * steppedBack) * (1 + 0.45 * emphasis);
    const visible = lerp(near * ink, 1, emphasis);

    // In front, a ring of the darkest ink keeps the vertex clear of the lines running into it
    // (printers call this a trap). It fades with the vertex: a faded vertex keeping its full
    // ring would be a dark blot. Round the back there is no ring at all, for the same reason.
    if (front) {
      ctx.beginPath();
      ctx.arc(at.x, at.y, radius + 1.6 * shown, 0, TAU);
      ctx.fillStyle = css(plate.inks[0], 0.9 * visible);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, TAU);
    ctx.fillStyle = css(mix(plate.line, plate.accent, emphasis), front ? visible : near * ink);
    ctx.fill();
  };

  const drawLayer = (layer: (typeof layers)[number], front: boolean): void => {
    strokeLevels(ctx, layer.lines, plate.line, 1.4);
    strokeLevels(ctx, layer.keylines, mix(plate.line, plate.inks[0], 0.45), 1);

    // Accents glow, as if lit from behind.
    for (const { path, strength } of layer.glows) glowLine(ctx, path, plate.accent, strength, 1.5 + 0.9 * strength);
    if (scene.highlight > 0) glowLine(ctx, layer.chosen, plate.accent, scene.highlight, 1.5 + 2 * scene.highlight);
    // The spanning tree, in the accent: fainter round the back, as everything is.
    if (tree && tree.strength > 0) glowLine(ctx, layer.tree, plate.accent, tree.strength * (front ? 1 : 0.3), 2.2);

    layer.vertices.sort((a, b) => a.at.facing - b.at.facing).forEach((vertex) => drawVertex(vertex, front));
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = scene.fade;
  drawSurface(ctx, view, plate);
  drawLayer(layers[0], unfold > 0); // once the sphere opens, nothing is round the back any more
  if (colours) drawColours(ctx, graph, view, colours, plate, scene.fade);
  drawLayer(layers[1], true);
  if (dual) drawDual(ctx, view, dual, plate, baseRadius);
  ctx.globalAlpha = 1;
}

/**
 * While the sphere opens, the outline of the bowl it becomes and the rim of the tear, as fine
 * lines. (The closed sphere itself is part of the backdrop.)
 */
function drawSurface(ctx: CanvasRenderingContext2D, view: View, plate: Plate): void {
  const presence = smoothstep(0, 0.08, view.unfold) * (1 - smoothstep(0.3, 0.85, view.unfold));
  if (presence <= 0) return;
  const { outline, tear } = silhouette(view.unfold, tearFacing(view));
  ctx.lineWidth = 1;
  ctx.strokeStyle = css(plate.line, 0.28 * presence);
  for (const radius of tear < outline ? [outline, tear] : [outline]) {
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, view.scale * radius, 0, TAU);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------------------------
// The dual graph

function drawDual(ctx: CanvasRenderingContext2D, view: View, dual: DualLayer, plate: Plate, baseRadius: number): void {
  // Edges. One that is still growing is drawn only so far either side of its middle.
  const paths = levels();
  dual.curves.forEach((curve, e) => {
    const grown = dual.grow[e];
    if (!curve || grown < 0.01) return;
    const middle = (curve.length - 1) / 2;
    const from = middle * (1 - grown);
    const to = middle * (1 + grown);
    const points = [along(curve, from), ...curve.slice(Math.ceil(from), Math.floor(to) + 1), along(curve, to)];
    const spots = points.map((p) => onSphere(view, p));
    for (let i = 0; i + 1 < spots.length; i++) {
      const path = paths[levelOf(dualNearness((spots[i].facing + spots[i + 1].facing) / 2))];
      path.moveTo(spots[i].x, spots[i].y);
      path.lineTo(spots[i + 1].x, spots[i + 1].y);
    }
  });

  // A faint wide stroke under each line makes it glow.
  paths.forEach((path, level) => {
    if (level === 0) return;
    ctx.strokeStyle = css(plate.accent, (0.16 * level) / (LEVELS - 1));
    ctx.lineWidth = 6;
    ctx.stroke(path);
  });
  strokeLevels(ctx, paths, plate.accent, 1.5);

  // Vertices: one in the middle of every face.
  dual.centres.forEach((centre, f) => {
    const size = dual.show[f];
    const at = onSphere(view, centre);
    const near = dualNearness(at.facing);
    if (size < 0.02 || levelOf(near) === 0) return;

    const radius = baseRadius * size * lerp(0.65, 1.1, near);
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius + 1.6 * size, 0, TAU);
    ctx.fillStyle = css(plate.inks[0], 0.9 * near);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, TAU);
    ctx.fillStyle = css(plate.accent, near);
    ctx.fill();
  });
}

/** The point at a fractional index along a list of points on the sphere. */
function along(points: Vec3[], index: number): Vec3 {
  const i = Math.min(Math.floor(index), points.length - 2);
  return normalize(blend(points[i], points[i + 1], index - i));
}

// ---------------------------------------------------------------------------------------------
// The colouring
//
// The four colours are four tints of one ink, the way a printer gets several tones out of a
// single colour: the plate's accent, printed as a screen of dots at four different coverages,
// on the dark paper of the page. (A plate may give one of them - the third - a second ink: its hint.)

const TINTS = [0.15, 0.35, 0.6, 0.85]; // how much of the paper each colour's dots cover
const SCREEN_PITCH = 4; // CSS pixels between dots

let screenCache: { key: string; patterns: CanvasPattern[] } | null = null;

/**
 * The four tint screens, as repeating patterns. They are made again only when the ink or the
 * screen's pixel density changes.
 */
function tintScreens(ctx: CanvasRenderingContext2D, ink: Colour, hint: Colour, paper: Colour): CanvasPattern[] {
  const pixelRatio = ctx.getTransform().a;
  const key = `${pixelRatio} ${css(ink)} ${css(hint)} ${css(paper)}`;
  if (screenCache?.key === key) return screenCache.patterns;
  const size = Math.max(3, Math.round(SCREEN_PITCH * pixelRatio));
  const patterns = TINTS.map((coverage, i) => {
    const tile = document.createElement('canvas');
    tile.width = tile.height = size;
    const tileCtx = tile.getContext('2d')!;
    tileCtx.fillStyle = css(paper);
    tileCtx.fillRect(0, 0, size, size);
    // A dot whose area is the coverage (past about 78% neighbouring dots run into each other,
    // as they do in print, so the dot is drawn clipped to its cell).
    tileCtx.fillStyle = css(i === 2 ? hint : ink);
    tileCtx.beginPath();
    tileCtx.arc(size / 2, size / 2, Math.sqrt(coverage / Math.PI) * size, 0, TAU);
    tileCtx.fill();
    const pattern = ctx.createPattern(tile, 'repeat')!;
    pattern.setTransform(new DOMMatrix().rotateSelf(45).scaleSelf(1 / pixelRatio));
    return pattern;
  });
  screenCache = { key, patterns };
  return patterns;
}

function drawColours(ctx: CanvasRenderingContext2D, graph: Graph, view: View, colours: ColourLayer, plate: Plate, fade: number): void {
  const screens = tintScreens(ctx, plate.accent, plate.hint ?? plate.accent, inkAt(plate, 0.08));

  colours.faces.list.forEach((face, f) => {
    if (colours.show[f] < 0.005) return;
    // Only what we can see of each triangle is filled; whatever is round the back is cut off at
    // the horizon. All the face's triangles go into one path, so there are no seams between them.
    const path = new Path2D();
    for (const t of face.triangles) {
      const corners = graph.triangles[t].corners.map((corner) => graph.points[corner]);
      const ring: Vec3[] = [];
      corners.forEach((a, i) => {
        const b = corners[(i + 1) % 3];
        const steps = Math.ceil(angle(a, b) / FILL_STEP);
        for (let step = 0; step < steps; step++) ring.push(slerp(a, b, step / steps));
      });
      const seen = visiblePart(view, ring);
      seen.forEach((p, i) => {
        const [x, y] = project(view, p);
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      });
      if (seen.length) path.closePath();
    }
    ctx.globalAlpha = fade * colours.show[f];
    ctx.fillStyle = screens[colours.colour[f]];
    ctx.fill(path);
  });
  ctx.globalAlpha = fade;

  // Darken the colours a little towards the rim, so the globe keeps its roundness.
  // ('source-atop' paints only over what is already there.)
  const radius = view.scale * SPHERE_OUTLINE;
  const shade = ctx.createRadialGradient(view.cx, view.cy, radius * 0.55, view.cx, view.cy, radius);
  shade.addColorStop(0, css(plate.inks[0], 0));
  shade.addColorStop(1, css(plate.inks[0], 0.4));
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = shade;
  ctx.fillRect(view.cx - radius, view.cy - radius, 2 * radius, 2 * radius);
  ctx.restore();
}
