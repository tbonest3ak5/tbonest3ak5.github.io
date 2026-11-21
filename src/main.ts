// The animation loop.
//
// The page has two scenes, and scrolling (or swiping, or the arrow keys) moves between them:
// the graph, and the globe of photographs. Both live on the same ball.
//
// The graph is shown five ways, named by the labels in the corner, and one cycle visits them
// all, returning to the plain spinning sphere in between:
//
//   sphere       the graph sits on a slowly turning sphere
//   choose       a random edge facing us lights up; the spin coasts to a stop while the sphere
//                swings round to hold one of the two faces beside that edge straight towards us
//   unfold       the sphere tears open inside that face and flattens out, leaving a straight-line
//                planar drawing with the edge on the outer face - lying flat along the bottom
//   planar       the drawing holds while the graph changes in several places at once: edges,
//                ears and vertices are removed or added, edges are subdivided or contracted
//   fold         the plane wraps back onto the sphere
//
//   toDual       the dual graph grows: a vertex in every face, and across every edge a dual edge
//   dual         the dual graph holds
//   fromDual     the dual graph shrinks away again
//
//   toColours    the faces fade into four colours, no two neighbours alike
//   colours      the colouring holds
//   fromColours  the colours fade away
//
//   toTree       the minimum spanning tree is found, its edges taken shortest first by their
//                length on the sphere: each one that joins two pieces lights up, from its middle
//                out, and each one that would close a loop steps back
//   tree         the tree holds
//   fromTree     the tree fades away, and the rest of the graph comes back
//
// The globe:
//
//   toGlobe      the graph fades away and the ball, still turning, becomes a globe: the axis it
//                turns about becomes the globe's, its land appears, and a pin rises at each photograph
//   globe        the globe turns, with a small preview beside each pin that faces us
//   fromGlobe    back to the graph
//
// Each view is printed in its own plate of inks (plates.ts), and the page fades from one plate
// to the next as the views change.

import './style.css';
import { keepInside, onScrollingPanel } from './fit';
import { createGraph, liveEdges, mutateMany, retarget } from './graph';
import { type Faces, describeOnce, findFaces } from './faces';
import { dualEdge } from './dual';
import { fourColour } from './colouring';
import { type Layout, layOut } from './layout';
import { type Scene, draw } from './render';
import { type GlobeLayer, PHOTOS, drawGlobe } from './globe';
import { createBackdrop } from './backdrop';
import { spanningTree } from './tree';
import { drawSummits, mapViewAt } from './terrain';
import { inMinutes, onEarth } from './coordinates';
import { type View as Mode, type Colour, COLOURS_RED, PLATES, blendTowards, copyPlate, css, mix, sunColour } from './plates';
import { type View, makeFrame, reach, mirrorThrough } from './view';
import {
  type Vec2, type Vec3, type Mat3,
  add, angle, axisAngle, cross, normalize, rotation, multiply, transform, transpose, lerp, clamp01, smoothstep, ease, IDENTITY,
} from './vec';

type Phase =
  | 'sphere' | 'choose' | 'unfold' | 'planar' | 'fold'
  | 'toDual' | 'dual' | 'fromDual' | 'toColours' | 'colours' | 'fromColours'
  | 'toTree' | 'tree' | 'fromTree'
  | 'toGlobe' | 'globe' | 'fromGlobe';
type Chapter = 'graph' | 'photos';

const CYCLE: Phase[] = [
  'sphere', 'choose', 'unfold', 'planar', 'fold',
  'sphere', 'toDual', 'dual', 'fromDual',
  'sphere', 'toColours', 'colours', 'fromColours',
  'sphere', 'toTree', 'tree', 'fromTree',
];
const SECONDS: Record<Phase, number> = {
  sphere: 6, choose: 2.8, unfold: 3.8, planar: 7, fold: 3.4,
  toDual: 3.2, dual: 7, fromDual: 3.2,
  toColours: 3, colours: 7, fromColours: 2.6,
  toTree: 7, tree: 6, fromTree: 2.6,
  toGlobe: 2.8, globe: Infinity, fromGlobe: 2.2,
};
/** Which view each phase belongs to: it lights that label and sets the plate. */
const MODE: Record<Phase, Mode> = {
  sphere: 'sphere', choose: 'sphere', unfold: 'planar', planar: 'planar', fold: 'sphere',
  toDual: 'dual', dual: 'dual', fromDual: 'sphere',
  toColours: 'colours', colours: 'colours', fromColours: 'sphere',
  toTree: 'tree', tree: 'tree', fromTree: 'sphere',
  toGlobe: 'globe', globe: 'globe', fromGlobe: 'sphere',
};

// A globe on a tilted stand: leaning a little to the side, and with its north pole tipped about
// 23 degrees towards us (the Earth's own tilt), so that we look down on the northern lands.
const SPIN_AXIS = normalize([0.2, 1, 0.42]);
const SPIN_SPEED = 0.4; // radians per second
const SPIN_UP = 2; // seconds to get up to speed
const SPHERE_SIZE = 0.3; // radius of the sphere, as a fraction of the shorter side of the stage
const FLAT_SIZE = 0.42; // radius of the planar drawing, likewise


const CHANGES = [12, 16]; // each time the graph lies flat it changes in this many places (or thereabouts), all at once...
const CHANGE_AT = 1.4; // ...this many seconds in
const EDGE_GROW_SECONDS = 1.6; // slow enough to follow, with a dozen changes happening at once
const GLOW_SECONDS = 2; // how long a changed edge takes to fade from the accent back to the line colour
const SLIDE_SECONDS = 1.8;
const PLATE_SECONDS = 0.9; // how quickly one plate fades into the next (the time to get most of the way)
// The colouring takes turns between two plates, green and then red: this counts its rounds.
let colourings = 0;
const BACKGROUND_BUDGET = 2; // milliseconds a frame that work done ahead of time may take

// The dual and the colours arrive as a sweep that starts on the side facing us and travels round
// to the back. SPREAD is how long the sweep takes to get there, compared with how long it takes
// to pass over any one place.
const SPREAD = 1;
// The spanning tree's edges are taken over this much of the phase that finds it (the rest is
// for the last of them to light up).
const TREE_TAKING = 0.82;

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const backdrop = createBackdrop(document.getElementById('backdrop') as HTMLCanvasElement);
const labels = [...document.querySelectorAll<HTMLElement>('#modes li')];

const graph = createGraph();
const middles = graph.edges.map(([a, b]) => normalize(add(graph.points[a], graph.points[b])));
const view: View = { rot: IDENTITY, frame: makeFrame([0, 0, 1]), unfold: 0, scale: 1, cx: 0, cy: 0 };
const scene: Scene = {
  graph,
  view,
  plate: copyPlate(PLATES.sphere),
  flat: graph.points.map((): Vec2 => [0, 0]),
  grow: new Float32Array(graph.edges.length), // starts at 0, so the graph draws itself in
  fresh: new Float32Array(graph.edges.length),
  pulls: new Map(),
  chosenEdge: -1,
  highlight: 0,
  dual: null,
  colours: null,
  tree: null,
  fade: 1,
};
// The spanning tree's edges, shortest first (the order they are taken in), while it shows.
let treeOrder: number[] = [];
const globe: GlobeLayer = { show: 0, rise: new Float32Array(PHOTOS.length), frame: IDENTITY, previews: [] };
// Behind the photographs, the map is lit by a sun that rises and sets on a loop (see
// backdrop.ts). The loop is a day with most of its time at either end of it, where the colour
// is: a short night, a long dawn, a short day, and a long sunset. These are the moments it
// passes through - how far through the evening it is then (0 by day, 1 at night) and where the
// sun is (degrees clockwise from north) - and it glides smoothly through them. The sun keeps
// going round: rising in the east-north-east, swinging through the south during the day, and
// setting in the west-north-west, as it does in the White Mountains in summer.
const SKY_DAY = [
  { at: 0, dusk: 1, bearing: 25 }, // night (the sun round in the north, out of sight)
  { at: 3, dusk: 0.92, bearing: 45 }, // first light
  { at: 28, dusk: 0.18, bearing: 120 }, // the sun up, and the light down to the valleys
  { at: 34, dusk: 0.18, bearing: 240 }, // the end of the day: the sun low in the west
  { at: 62, dusk: 0.92, bearing: 315 }, // set, and only the deep blue left
];
const SKY_LOOP = 66; // seconds for the loop's whole day
// How much that light shows, and the loop's clock: it runs only while the light shows, so each
// visit carries on from the last - the first starting late in the day, just before sunset.
const sky = { show: 0, clock: 31 };

/** The loop's sky at a time of its day: smooth curves through SKY_DAY, round and round. */
function skyAt(clock: number): { dusk: number; bearing: number } {
  const count = SKY_DAY.length;
  // A moment of the loop, before or after this lap (the sun gains a full turn each lap).
  const key = (i: number) => {
    const lap = Math.floor(i / count);
    const k = SKY_DAY[((i % count) + count) % count];
    return { at: k.at + lap * SKY_LOOP, dusk: k.dusk, bearing: k.bearing + lap * 360 };
  };
  const t = ((clock % SKY_LOOP) + SKY_LOOP) % SKY_LOOP;
  let i = count - 1;
  while (key(i).at > t) i--;
  const [a, b] = [key(i), key(i + 1)];
  const span = b.at - a.at;
  const u = (t - a.at) / span;
  // Each value follows a cubic between its neighbours, its slope at each moment set by the moments
  // either side, so that it never jolts to a new speed.
  const glide = (value: (k: { dusk: number; bearing: number }) => number) => {
    const [before, after] = [key(i - 1), key(i + 2)];
    const slopeA = ((value(b) - value(before)) / (b.at - before.at)) * span;
    const slopeB = ((value(after) - value(a)) / (after.at - a.at)) * span;
    const [u2, u3] = [u * u, u * u * u];
    return (2 * u3 - 3 * u2 + 1) * value(a) + (u3 - 2 * u2 + u) * slopeA + (-2 * u3 + 3 * u2) * value(b) + (u3 - u2) * slopeB;
  };
  return { dusk: clamp01(glide((k) => k.dusk)), bearing: glide((k) => k.bearing) };
}
// The pointer: where it is, and how present it is (0..1) - it lights the map like a lamp.
const pointer = { x: 0, y: 0, strength: 0, active: false };

// Where the text sits on the page: the panel, the index of views, the scene word and the map's
// legend (the summit marks keep clear of all of them). Measured at the start, whenever the window changes size, whenever any of them does,
// and whenever the page switches between its wide and tall layouts (see render).
type Box = { x: number; y: number; width: number; height: number };
const texts = [...document.querySelectorAll<HTMLElement>('.panel, #modes, #chapters, .legend')];
let textBoxes: Box[] = [];
const boxOf = (element: HTMLElement): Box => {
  const box = element.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
};
const measureText = () => {
  textBoxes = texts.map(boxOf);
};
const watchSizes = new ResizeObserver(measureText);
texts.forEach((element) => watchSizes.observe(element));
window.addEventListener('resize', measureText);
measureText();
let wasWide: boolean | null = null;

let chapter: Chapter = 'graph'; // the scene asked for
let step = 0; // where we are in the graph's cycle
let phase: Phase = CYCLE[0];
let clock = 0; // seconds since the phase began
let time = 0; // seconds since the page loaded
let spinning = 0; // 0..1: how far the spin has got up to speed
let layout: Layout | null = null;
let changed = false; // whether the graph has had its changes this time it lies flat
let graphVersion = 0; // goes up with every change to the graph
let turn: { from: Mat3; axis: Vec3; angle: number } = { from: IDENTITY, axis: [1, 0, 0], angle: 0 };
let foldFrom = 1; // how far unfolded the drawing was when it began to fold up
let seed: Vec3 = [0, 0, 1]; // where the current sweep started

// --- Work done ahead of time ---------------------------------------------------------------------
// Working out the dual takes a few milliseconds - too long for one frame on a slow phone. So
// while the sphere turns it is worked out a little each frame, ready for when it is needed.

let ahead: { version: number; faces: Faces; curves: (Vec3[] | null)[] } | null = null;
let job: Generator<void, void> | null = null;

function* prepareDual(): Generator<void, void> {
  const version = graphVersion;
  for (const face of findFaces(graph)!.list) {
    describeOnce(graph, face.triangles, true); // kept, so the findFaces below is quick
    yield;
  }
  const faces = findFaces(graph, true)!;
  const curves: (Vec3[] | null)[] = [];
  for (let e = 0; e < graph.edges.length; e++) {
    curves.push(dualEdge(graph, faces, e));
    if (e % 6 === 5) yield;
  }
  ahead = { version, faces, curves };
}

function workAhead(): void {
  const start = performance.now();
  while (job && performance.now() - start < BACKGROUND_BUDGET) {
    if (job.next().done) job = null;
  }
}

/** The faces and the dual, from the work done ahead if that is still up to date. */
function dualNow(): { faces: Faces; curves: (Vec3[] | null)[] } {
  if (ahead?.version !== graphVersion) {
    job = prepareDual();
    while (job && !job.next().done);
    job = null;
  }
  return ahead!;
}

// --- The phases ----------------------------------------------------------------------------------

function enter(next: Phase): void {
  phase = next;
  clock = 0;
  labels.forEach((label) => label.classList.toggle('current', label.dataset.mode === MODE[phase]));

  if (phase === 'sphere') {
    view.unfold = 0;
    scene.highlight = 0;
    scene.dual = null;
    scene.colours = null;
    scene.tree = null;
    if (ahead?.version !== graphVersion) job = prepareDual();
  } else if (phase === 'choose') {
    chooseEdge();
  } else if (phase === 'unfold') {
    view.rot = presenting(1);
    spinning = 0;
  } else if (phase === 'planar') {
    view.unfold = 1;
    changed = false;
    retarget(graph); // each time, the changes steer towards a different size of graph
  } else if (phase === 'fold') {
    foldFrom = view.unfold;
    scene.highlight = 0;
    // From flat, it folds closed away from us rather than back the way it opened (see mirrorThrough).
    if (foldFrom === 1) view.rot = mirrorThrough(view);
  } else if (phase === 'toDual') {
    const { faces, curves } = dualNow();
    scene.dual = {
      curves,
      centres: faces.list.map((face) => face.centre),
      sides: faces.list.map((face) => face.sides),
      grow: new Float32Array(graph.edges.length),
      show: new Float32Array(faces.list.length),
    };
  } else if (phase === 'dual') {
    scene.dual!.grow.fill(1);
    scene.dual!.show.fill(1);
  } else if (phase === 'toColours') {
    colourings += 1;
    const { faces } = dualNow();
    scene.colours = { faces, colour: fourColour(graph, faces), show: new Float32Array(faces.list.length) };
  } else if (phase === 'colours') {
    scene.colours!.show.fill(1);
  } else if (phase === 'toTree') {
    const { order, kept } = spanningTree(graph);
    treeOrder = order;
    scene.tree = { kept, lit: new Float32Array(graph.edges.length), dim: new Float32Array(graph.edges.length), strength: 1 };
  } else if (phase === 'tree') {
    for (const e of treeOrder) {
      scene.tree!.lit[e] = scene.tree!.kept[e] ? 1 : 0;
      scene.tree!.dim[e] = scene.tree!.kept[e] ? 0 : 1;
    }
  } else if (phase === 'toGlobe') {
    // The globe's north is wherever the axis the ball turns about comes out of it now, so that
    // it carries on turning just as it was - but now about its own axis, like a globe on a desk.
    const north = transform(transpose(view.rot), SPIN_AXIS);
    const axis = cross([0, 1, 0], north);
    globe.frame = rotation(Math.hypot(...axis) > 1e-6 ? normalize(axis) : [1, 0, 0], angle([0, 1, 0], north));
    // If the ball is a mirror image just now, the globe is mirrored back, so the world is the right way round.
    const r = view.rot;
    const handed = r[0] * (r[4] * r[8] - r[5] * r[7]) - r[1] * (r[3] * r[8] - r[5] * r[6]) + r[2] * (r[3] * r[7] - r[4] * r[6]);
    if (handed < 0) globe.frame = multiply(globe.frame, [-1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }

  // A sweep starts from the point of the sphere nearest to us.
  seed = [view.rot[6], view.rot[7], view.rot[8]];
}

/** What comes after the current phase. */
function nextPhase(): void {
  if (phase === 'toGlobe') return enter('globe');
  if (phase === 'fromGlobe' || (phase === 'fold' && chapter === 'graph' && CYCLE[step] !== 'fold')) {
    step = 0;
    return enter('sphere');
  }
  if (phase === 'fold' && chapter === 'photos') return enter('toGlobe');
  step = (step + 1) % CYCLE.length;
  enter(CYCLE[step]);
}

/** Move to the other scene, from wherever we are. */
function goTo(next: Chapter): void {
  if (next === chapter) return;
  chapter = next;
  document.body.dataset.chapter = next;
  sceneButton?.setAttribute('aria-pressed', String(next === 'photos')); // the word is lit in full for the photographs
  if (next === 'photos') {
    // An open drawing folds up first; the sphere then becomes the globe.
    if (phase === 'unfold' || phase === 'planar') enter('fold');
    else if (phase !== 'fold' && phase !== 'toGlobe' && phase !== 'globe') enter('toGlobe');
  } else if (phase === 'toGlobe' || phase === 'globe') {
    enter('fromGlobe');
  }
}

/**
 * Pick a random edge to put on the outer face, and work out the drawing it leads to. The edge
 * comes from the ones facing us - both now, as it lights up, and where the spin will leave the
 * sphere once it has coasted to a stop, which is when the unfolding begins.
 */
function chooseEdge(): void {
  const atRest = multiply(rotation(SPIN_AXIS, SPIN_SPEED * SECONDS.choose * coasted(1)), view.rot);
  const towardsUs = (rot: Mat3, e: number) => transform(rot, middles[e])[2];
  const live = liveEdges(graph);
  const inFront = live.filter((e) => towardsUs(view.rot, e) > 0.3 && towardsUs(atRest, e) > 0.6);
  const chosen = inFront.length
    ? inFront[Math.floor(Math.random() * inFront.length)]
    : live.reduce((best, e) => (towardsUs(atRest, e) > towardsUs(atRest, best) ? e : best));
  scene.chosenEdge = chosen;

  layout = layOut(graph, chosen);
  view.frame = layout.frame;
  scene.flat = layout.flat;

  // Where the sphere should end up: first turned the shortest way to bring the place where it
  // will open straight towards the camera...
  const pole = transform(atRest, layout.frame.pole);
  const facing: Vec3 = [0, 0, 1];
  const towardsCamera = cross(pole, facing);
  let target = multiply(
    rotation(Math.hypot(...towardsCamera) > 1e-6 ? normalize(towardsCamera) : [1, 0, 0], angle(pole, facing)),
    atRest,
  );
  // ...then rolled about the line of sight so that, once flat, the chosen edge - one side of
  // the outer polygon - lies level along the bottom.
  const [u, v] = graph.edges[chosen];
  const { e1, e2 } = layout.frame;
  const [fx, fy] = [0, 1].map((i) => (layout!.flat[u][i] + layout!.flat[v][i]) / 2);
  const side = transform(target, add([e1[0] * fx, e1[1] * fx, e1[2] * fx], [e2[0] * fy, e2[1] * fy, e2[2] * fy]));
  target = multiply(rotation([0, 0, 1], -Math.PI / 2 - Math.atan2(side[1], side[0])), target);

  // On top of the coasting spin, the sphere turns by whatever takes it from there to here.
  turn = { from: view.rot, ...axisAngle(multiply(target, transpose(atRest))) };
}

/** How far the spin has carried the sphere, a fraction t of the way through coasting to a stop (in units of speed x duration). */
const coasted = (t: number): number => (t < 0.5 ? t - t ** 4 : 0.5 - (1 - t) ** 4); // the integral of 1 - ease(t)

/** The sphere's orientation a fraction t of the way through the choose phase. */
function presenting(t: number): Mat3 {
  const spun = multiply(rotation(SPIN_AXIS, SPIN_SPEED * SECONDS.choose * coasted(t)), turn.from);
  return multiply(rotation(turn.axis, turn.angle * ease(t)), spun);
}

/** How far a sweep has got at point p of the sphere (0..1), when the sweep as a whole is a fraction t done. */
const sweep = (p: Vec3, t: number): number => clamp01(t * (1 + SPREAD) - (SPREAD * angle(p, seed)) / Math.PI);

/**
 * The graph changes in several places at once while it lies flat (see mutateMany in graph.ts).
 * Working out a change takes a couple of milliseconds, so they are worked out one a frame -
 * a few hundredths of a second apart, which looks like all at once.
 */
function* changeGraph(): Generator<void, void> {
  const count = CHANGES[0] + Math.floor(Math.random() * (CHANGES[1] - CHANGES[0] + 1));
  for (const { slide } of mutateMany(graph, layout!, scene.chosenEdge, count)) {
    graphVersion++;
    if (slide) {
      // A vertex slides out of place (subdividing, splitting) or into it (smoothing, contracting).
      const out = slide.kind === 'subdivide' || slide.kind === 'split';
      scene.pulls.set(slide.vertex, {
        anchor: slide.anchor,
        amount: out ? 0 : 1,
        direction: out ? 1 : -1,
        merged: slide.merged,
        spread: slide.spread,
      });
    } // (edges switched on or off simply grow in or shrink away)
    yield;
  }
}
let changing: Generator<void, void> | null = null;
let settledFor = 0; // how long the flat drawing has been still since its changes
const SETTLE_SECONDS = 1.2;

function update(dt: number): void {
  time += dt;
  clock += dt;
  if (clock >= SECONDS[phase]) nextPhase();
  const t = clock / SECONDS[phase];

  if (phase === 'choose') {
    view.rot = presenting(t);
    scene.highlight = ease(clamp01(t / 0.5));
  } else if (phase === 'unfold') {
    view.unfold = ease(t);
    scene.highlight = 1 - smoothstep(0.55, 0.95, t); // the edge has made it to the outside: no need to keep pointing at it
  } else if (phase === 'planar') {
    if (!changed && clock >= CHANGE_AT) {
      changing = changeGraph();
      changed = true;
    }
    if (changing?.next().done) changing = null;
    // The highlight has done its job, and is gone before the drawing folds up again.
    scene.highlight = 0;
    // Once every change has played out, hold a moment and move on rather than wait out the clock.
    const settled = changed && !changing && scene.pulls.size === 0 && scene.grow.every((g) => g === 0 || g === 1);
    settledFor = settled ? settledFor + dt : 0;
    if (settledFor > SETTLE_SECONDS) nextPhase();
  } else if (phase === 'fold') {
    view.unfold = foldFrom * (1 - ease(t));
  } else {
    // Everything else happens on the turning sphere (or globe).
    spinning = Math.min(1, spinning + dt / SPIN_UP);
    view.rot = multiply(rotation(SPIN_AXIS, SPIN_SPEED * ease(spinning) * dt), view.rot);
  }

  // The graph and the globe hand the ball over to each other: one fades out, then the other in.
  const onGlobe = phase === 'toGlobe' || phase === 'globe';
  scene.fade = clamp01(scene.fade + (onGlobe ? -dt / 0.9 : globe.show < 0.3 ? dt / 1.2 : 0));
  globe.show = clamp01(globe.show + (onGlobe ? (scene.fade < 0.4 ? dt / 1.4 : 0) : -dt / 0.8));
  globe.rise.forEach((_, i) => (globe.rise[i] = smoothstep(0.45 + 0.04 * i, 0.75 + 0.04 * i, globe.show)));
  sky.show = clamp01(sky.show + (onGlobe ? dt / 2.5 : -dt / 1.5));
  if (sky.show > 0) sky.clock = (sky.clock + dt) % SKY_LOOP;

  const { dual, colours } = scene;
  if (dual && (phase === 'toDual' || phase === 'fromDual')) {
    // Dual edges grow out from the middle as the sweep passes, and shrink back the same way.
    dual.grow.forEach((_, e) => {
      const passed = ease(sweep(middles[e], t));
      dual.grow[e] = phase === 'toDual' ? passed : 1 - passed;
    });
    // A dual vertex appears the moment its first edge reaches it, and goes the moment its last
    // edge starts to leave, so it is never seen on its own.
    dual.sides.forEach((sides, f) => {
      const distances = sides.map((side) => angle(middles[side], seed) / Math.PI);
      if (phase === 'toDual') {
        const arrival = (1 + SPREAD * Math.min(...distances)) / (1 + SPREAD); // when sweep() reaches 1 there
        dual.show[f] = smoothstep(arrival - 0.02, arrival + 0.05, t);
      } else {
        const departure = (SPREAD * Math.max(...distances)) / (1 + SPREAD); // when sweep() leaves 0 there
        dual.show[f] = 1 - smoothstep(departure, departure + 0.05, t);
      }
    });
  }
  if (colours && (phase === 'toColours' || phase === 'fromColours')) {
    // Likewise each face's colour fades in, and out again.
    colours.faces.list.forEach((face, f) => {
      const passed = ease(sweep(face.centre, t));
      colours.show[f] = phase === 'toColours' ? passed : 1 - passed;
    });
  }

  const { tree } = scene;
  if (tree && phase === 'toTree') {
    // The edges are taken one after another, shortest first, through most of the phase; each
    // takes a moment to light up (from its middle out), or to step back.
    treeOrder.forEach((e, k) => {
      const turn = (k / treeOrder.length) * TREE_TAKING;
      const done = ease(clamp01((t - turn) / (1 - TREE_TAKING)));
      tree.lit[e] = tree.kept[e] ? done : 0;
      tree.dim[e] = tree.kept[e] ? 0 : done;
    });
  }
  if (tree && phase === 'fromTree') {
    tree.strength = 1 - ease(t);
    for (const e of treeOrder) tree.dim[e] = tree.kept[e] ? 0 : tree.strength;
  }

  // Edges that were switched on or off grow in or shrink away. An edge glows while it is
  // changing and for a moment afterwards.
  for (let e = 0; e < scene.grow.length; e++) {
    const growth = (graph.on[e] ? 1 : -1) * (dt / EDGE_GROW_SECONDS);
    scene.grow[e] = clamp01(scene.grow[e] + growth);
    const changing = scene.grow[e] > 0 && scene.grow[e] < 1;
    scene.fresh[e] = changing ? 1 : clamp01(scene.fresh[e] - dt / GLOW_SECONDS);
  }
  // Sliding vertices. While a vertex is out (or on its way), its own edges are drawn in full
  // and the ones it merges into are not; once it has slid in, the other way round.
  for (const [vertex, pull] of scene.pulls) {
    pull.amount += (pull.direction * dt) / SLIDE_SECONDS;
    const done = pull.direction > 0 ? pull.amount >= 1 : pull.amount <= 0;
    const spread = pull.direction > 0 || !done;
    for (const e of pull.merged) scene.grow[e] = spread ? 0 : 1;
    for (const e of pull.spread) scene.grow[e] = spread ? 1 : 0;
    for (const e of [...pull.merged, ...pull.spread]) scene.fresh[e] = 1;
    if (done) scene.pulls.delete(vertex);
  }

  const target = MODE[phase] === 'colours' && colourings % 2 === 0 ? COLOURS_RED : PLATES[MODE[phase]];
  blendTowards(scene.plate, target, 1 - Math.exp(-dt / PLATE_SECONDS));
  pointer.strength += ((pointer.active ? 1 : 0) - pointer.strength) * Math.min(1, dt * 3);
  workAhead();
}

// --- Drawing -------------------------------------------------------------------------------------

/**
 * Where the ball goes. On a wide screen it sits on the right, leaving the left for the text;
 * on a tall one it sits at the top, with the text below.
 */
function stageFor(width: number, height: number) {
  const wide = width >= 760 && width > height * 1.1;
  return wide
    ? { wide, x: width * 0.36, y: 0, w: width * 0.64, h: height }
    : { wide, x: 0, y: height * 0.06, w: width, h: height * 0.3 };
}

// On a slow device the backdrop is drawn at a lower resolution: it is the part that grows with
// the size of the screen. `quality` steps down if frames keep taking too long.
let quality = 1;
let slowFrames = 0;
function watchFrameTime(dt: number): void {
  if (document.visibilityState !== 'visible' || dt > 0.1) return; // ignore pauses
  slowFrames = dt > 1 / 40 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
  if (slowFrames > 90 && quality > 0.5) {
    quality -= 0.25;
    slowFrames = 0;
  }
}

function frame(now: number): void {
  // (The first frame's time can be a moment before the page started counting, so never step back.)
  const dt = Math.max(0, (now - lastFrame) / 1000);
  lastFrame = now;
  watchFrameTime(dt);
  update(Math.min(0.05, dt));
  render();
  if (!document.body.classList.contains('ready')) reveal();
  requestAnimationFrame(frame);
}

/**
 * Once the first frame is drawn, the page is ready: the loading screen (see index.html) fades
 * away, and is taken out of the page when it has.
 */
function reveal(): void {
  document.body.classList.add('ready');
  const loading = document.getElementById('loading');
  setTimeout(() => loading?.remove(), 1000);
}

let mapShow = 0; // how far the map behind everything has faded in, as the backdrop last drew it
let lastMap: unknown = null; // the view of the map last drawn, and what it kept clear of (for looking at in development)

function render(): void {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  resize(pixelRatio);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const stage = stageFor(width, height);
  if (stage.wide !== wasWide) {
    document.body.classList.toggle('wide', stage.wide);
    wasWide = stage.wide;
    measureText(); // the text has just moved
  }
  const size = Math.min(stage.w, stage.h);

  // Keep the surface in frame: it reaches out to pi on the sphere, to the outer face once flat.
  const rim = lerp(Math.PI, layout ? layout.radius : Math.PI, view.unfold);
  view.scale = (lerp(SPHERE_SIZE, FLAT_SIZE, view.unfold) * size) / reach(view.unfold, rim);
  view.cx = stage.x + stage.w / 2;
  view.cy = stage.y + stage.h / 2;

  // The light on the ball leans a little towards the pointer.
  const lean = pointer.strength * 1.4;
  const light: [number, number] = [
    -0.55 + (lean * (pointer.x - view.cx)) / size,
    0.6 - (lean * (pointer.y - view.cy)) / size,
  ];
  // The map behind. Its tour holds the current peak clear of the text and of the drawing at its
  // largest - so that the map keeps to its own course, whatever the drawing is doing - while the
  // summit marks give way to the drawing at whatever size it is now.
  // (The tour is planned for the sphere, which is what shows most of the time.)
  const drawing = lerp(SPHERE_SIZE, FLAT_SIZE, view.unfold) * size;
  const frame = { circle: { x: view.cx, y: view.cy, radius: FLAT_SIZE * size * 1.2 }, boxes: textBoxes };
  const planning = { circle: { x: view.cx, y: view.cy, radius: SPHERE_SIZE * size * 1.25 }, boxes: textBoxes };
  const avoid = { circle: { x: view.cx, y: view.cy, radius: drawing * 1.25 }, boxes: textBoxes };
  const map = mapViewAt(time, width, height, frame, planning);
  showWhere(stage.wide ? inMinutes(...onEarth(map.x, map.y)) : null, time);
  const evening = skyAt(sky.clock);
  lastMap = { map, frame, planning, avoid };
  mapShow = backdrop
    ? backdrop({
        width,
        height,
        pixelRatio: pixelRatio * quality,
        time,
        plate: scene.plate,
        ball: { x: view.cx, y: view.cy, scale: view.scale, show: 1 - smoothstep(0, 0.3, view.unfold) },
        globe: { show: globe.show, turn: multiply(view.rot, globe.frame) },
        light,
        pointer: { x: pointer.x, y: pointer.y },
        lamp: pointer.strength,
        stage: view.unfold,
        map,
        sky: { show: smoothstep(0, 1, sky.show), dusk: evening.dusk, bearing: (evening.bearing * Math.PI) / 180 },
      })
    : 0;
  showPlate(mix(scene.plate.accent, sunColour(evening.dusk), smoothstep(0, 1, sky.show)));

  ctx.clearRect(0, 0, width, height);

  drawSummits(ctx, map, width, height, scene.plate.line, scene.plate.inks[0], mapShow, avoid);

  if (scene.fade > 0) draw(ctx, scene, size);
  if (globe.show > 0) drawGlobe(ctx, view, scene.plate, globe, Math.max(2.4, Math.min(3.8, size * 0.004)), light);
}

// The legend's coordinates. On a wide screen they follow the middle of the view as it flies -
// read out once a second, as a hiker's GPS does, so that the last figures tick over steadily
// rather than flicker; on a phone they stay where the page wrote them, the middle of the map.
const where = document.querySelector<HTMLElement>('.legend .where');
const whereAtFirst = where?.textContent ?? '';
let whereShownAt = -Infinity;
function showWhere(text: string | null, time: number): void {
  if (!where) return;
  const shown = text ?? whereAtFirst;
  if (where.textContent === shown || (text && time - whereShownAt < 1)) return;
  where.textContent = shown;
  whereShownAt = time;
}

/** Hand the plate's colours to the page around the canvas (the text and printer's marks). */
let shownPlate = '';
function showPlate(glow: Colour): void {
  const { inks, line, accent } = scene.plate;
  const values = [...inks.map((ink) => css(ink)), css(line), css(accent), css(glow)];
  const key = values.join();
  if (key === shownPlate) return;
  shownPlate = key;
  const style = document.documentElement.style;
  values.forEach((value, i) => style.setProperty(['--ink0', '--ink1', '--ink2', '--ink3', '--line', '--accent', '--glow'][i], value));
}

/**
 * Match the canvas to its size on screen, in device pixels. Checked every frame, since the
 * pixel density can change (dragging the window to another screen, zooming) without a resize.
 */
function resize(pixelRatio: number): void {
  const width = Math.round(canvas.clientWidth * pixelRatio);
  const height = Math.round(canvas.clientHeight * pixelRatio);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width; // (this also resets the drawing state)
  canvas.height = height;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

// --- Input ---------------------------------------------------------------------------------------
// The page itself does not scroll. Scrolling, swiping up or down, the arrow and page keys, and
// the scene markers all move between the two scenes.

window.addEventListener('pointermove', (event) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;
});
document.documentElement.addEventListener('pointerleave', () => (pointer.active = false));

let scrolled = 0; // scrolling builds up until it is enough to move...
let restUntil = 0; // ...and is then ignored for a moment, so one flick moves one scene
window.addEventListener(
  'wheel',
  (event) => {
    if (onScrollingPanel(event)) return; // (on a short screen the text panel scrolls - see fit.ts)
    event.preventDefault();
    if (performance.now() < restUntil) return;
    scrolled += event.deltaY;
    if (Math.abs(scrolled) < 60) return;
    goTo(scrolled > 0 ? 'photos' : 'graph');
    scrolled = 0;
    restUntil = performance.now() + 900;
  },
  { passive: false },
);

// On a touch screen, swiping up and down is for reading (the text panel scrolls, if it needs to),
// so the scenes are changed by swiping across instead: right to left for the photographs, as if
// turning to the next page, and back again for the graphs.
let touchStart: [number, number] = [0, 0];
window.addEventListener('touchstart', (event) => {
  touchStart = [event.touches[0].clientX, event.touches[0].clientY];
}, { passive: true });
window.addEventListener('touchend', (event) => {
  const across = event.changedTouches[0].clientX - touchStart[0];
  const down = event.changedTouches[0].clientY - touchStart[1];
  if (Math.abs(across) > 50 && Math.abs(across) > 2 * Math.abs(down)) goTo(across < 0 ? 'photos' : 'graph');
});

window.addEventListener('keydown', (event) => {
  if (['ArrowDown', 'PageDown', 'ArrowRight'].includes(event.key)) goTo('photos');
  if (['ArrowUp', 'PageUp', 'ArrowLeft'].includes(event.key)) goTo('graph');
});

// The scene word: pressing it moves to the other scene.
const sceneButton = document.querySelector<HTMLButtonElement>('#chapters button');
sceneButton?.addEventListener('click', () => goTo(chapter === 'graph' ? 'photos' : 'graph'));
// ...and so does the arrow under the index of views.
document.querySelector('#turn')?.addEventListener('click', () => goTo(chapter === 'graph' ? 'photos' : 'graph'));

// --- In development, the state can be poked at from the browser console --------------------------
// debug.advance(2) runs the animation forward two seconds; debug.to('planar') runs it to the next
// planar phase; debug.selfTest() puts random graphs through many rounds and checks that nothing
// ever crosses.
if (import.meta.env.DEV) {
  const advance = (seconds: number) => {
    for (let elapsed = 0; elapsed < seconds; elapsed += 1 / 60) update(1 / 60);
    render();
  };
  const to = (target: Phase, extra = 0) => {
    for (let steps = 0; (phase !== target || steps === 0) && steps < 12000; steps++) update(1 / 60);
    advance(extra);
  };
  const selfTest = (graphs?: number, rounds?: number) => import('./selftest').then((test) => test.selfTest(graphs, rounds));
  Object.assign(window, {
    debug: { scene, globe, sky, skyAt, advance, to, goTo, selfTest, layout: () => layout, phase: () => phase, clock: () => clock, mapShow: () => mapShow, map: () => lastMap },
  });
}

document.body.dataset.chapter = chapter;
const textPanel = document.querySelector<HTMLElement>('.panel');
if (textPanel) keepInside(textPanel);
enter(phase);
let lastFrame = performance.now();
requestAnimationFrame(frame);
