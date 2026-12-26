// The animation loop.
//
// The page has three scenes, one above another, and scrolling (or the arrow keys, or on a phone
// the scene word) moves between them: a map of one region of the globe at the top, the globe of photographs in
// the middle, which the page opens on, and below it the graph. All live on the same ball.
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
//   globe        the globe turns, with a preview beside each major place's pin that faces us
//   fromGlobe    back to the graph
//
// The map:
//
//   toMap        the spin coasts to a stop as the globe turns the region to face us, north up,
//                then zooms in until the region fills the stage, seen through a window that
//                opens from the globe's round outline into the map's plate; the region's own
//                pins rise as the globe's major ones sink
//   map          the map holds still, with a preview for each of its pins
//   fromMap      back out to the turning globe (and on to the graph, if that is where we are going)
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
import { type GlobeLayer, LENS_BOUNDS, PHOTOS, drawGlobe, facingPlace, globeLayer, onGlobe, pinHead, preloadThumbs } from './globe';
import { type NamePath, DRUM_ROOM, drawDrum, drawNamesAlong, inDrum, middleRow, nameAt, newDrum, rollDrum, roundDrum, WEST_TO_EAST, rowFacing, rowOf } from './names';
import { type Window, createBackdrop } from './backdrop';
import { onSwipe, openPhoto, photoOpen, preloadPhoto } from './lightbox';
import { spanningTree } from './tree';
import { drawSummits, mapViewAt } from './terrain';
import { inMinutes, onEarth } from './coordinates';
import { type View as Mode, type Colour, COLOURS_RED, PLATES, blendTowards, copyPlate, css, mix, sunColour } from './plates';
import { type View, CENTRE_ZOOM, SPHERE_OUTLINE, makeFrame, reach, mirrorThrough } from './view';
import {
  type Vec2, type Vec3, type Mat3,
  add, angle, axisAngle, cross, normalize, rotation, multiply, transform, transpose, lerp, clamp01, smoothstep, ease, IDENTITY,
} from './vec';

type Phase =
  | 'sphere' | 'choose' | 'unfold' | 'planar' | 'fold'
  | 'toDual' | 'dual' | 'fromDual' | 'toColours' | 'colours' | 'fromColours'
  | 'toTree' | 'tree' | 'fromTree'
  | 'toGlobe' | 'globe' | 'fromGlobe'
  | 'toMap' | 'map' | 'fromMap';
type Chapter = 'graph' | 'photos' | 'map';
// The map above the globe is not shown for now: the page is the globe and, below it, the graph.
// (All of the map is still here - in development, debug.goTo('map') goes to it - and setting
// this brings it back as the top of the page.)
const MAP_SCENE = false;
const CHAPTERS: Chapter[] = MAP_SCENE ? ['map', 'photos', 'graph'] : ['photos', 'graph']; // top to bottom

const CYCLE: Phase[] = [
  'sphere', 'choose', 'unfold', 'planar', 'fold',
  'sphere', 'toDual', 'dual', 'fromDual',
  'sphere', 'toColours', 'colours', 'fromColours',
  'sphere', 'toTree', 'tree', 'fromTree',
];
// (The plain sphere between the views is kept short, so that the cycle is mostly the views themselves.)
const SECONDS: Record<Phase, number> = {
  sphere: 2.5, choose: 2.8, unfold: 3.8, planar: 7, fold: 3.4,
  toDual: 3.2, dual: 5.6, fromDual: 3.2,
  toColours: 3, colours: 5.6, fromColours: 2.6,
  toTree: 7, tree: 4.8, fromTree: 2.6,
  toGlobe: 2.8, globe: Infinity, fromGlobe: 2.2,
  toMap: 1.6, map: Infinity, fromMap: 1.2,
};
/** Which view each phase belongs to: it lights that label and sets the plate. */
const MODE: Record<Phase, Mode> = {
  sphere: 'sphere', choose: 'sphere', unfold: 'planar', planar: 'planar', fold: 'sphere',
  toDual: 'dual', dual: 'dual', fromDual: 'sphere',
  toColours: 'colours', colours: 'colours', fromColours: 'sphere',
  toTree: 'tree', tree: 'tree', fromTree: 'sphere',
  toGlobe: 'globe', globe: 'globe', fromGlobe: 'sphere',
  toMap: 'globe', map: 'globe', fromMap: 'globe',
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
  fade: 0, // the page opens on the globe
};
// The spanning tree's edges, shortest first (the order they are taken in), while it shows.
let treeOrder: number[] = [];
const globe: GlobeLayer = globeLayer(PHOTOS.length, IDENTITY);
// Which pins are up (per photo, 0..1): every one on the globe, the region's on its map.
const pinned = new Float32Array(PHOTOS.length).fill(1);
const PIN_SECONDS = 0.45; // for a pin to rise or sink as the globe and the map trade places
// The drum of place names beside the globe (see names.ts), and what has hold of it.
const drum = newDrum();
let drumSet = false; // whether it has been set to the globe yet (the first time, it does not turn there: it is there)
let drumTouched = false; // on a touch screen, whether the last tap was on it (there is no pointer to rest on it)
let drumDrag: { id: number; x: number; y: number; moved: number } | null = null; // the press rolling it round
let drumDragged = false; // whether the press under way (or just over) has rolled it: then it is not a click
let chosenBefore = -1; // the place chosen by name in the last frame
// On a small screen there is no room for a preview beside every place, so the globe does not
// spin: it holds still with one place turned towards us, and only that place's photograph shows
// (see GlobeLayer.featured). Spinning the globe round by hand, rolling the drum of names, or
// tapping one, turns it to another. (A touch screen of any size holds the globe still like this.)
let compact = false; // whether the page is laid out for a small screen (set as it is drawn)
// A touch screen (a tablet) holds the globe still too, whatever its size: with nothing to point
// with, a globe turning by itself, and previews that grow under a pointer, would not work.
const noHover = window.matchMedia('(hover: none)');
const focus = { photo: -1, speed: 0 }; // the place turned towards us (-1 until the globe first settles), and how fast it is turning there
const FOCUS_SPEED = 0.9; // radians a second at most, turning from one place to another
// While it holds still, the globe can be spun round by hand, and it comes to rest at a place.
// The press that has hold of it, and how fast it is turning it (radians a second)...
let spin: { id: number; x: number; y: number; at: number; moved: number; speed: number } | null = null;
let spun = false; // ...whether the press under way (or just over) has turned it: then it is not a click
const FLING = 0.3; // seconds: let go while turning it, the globe goes on as far as it would turn in this long, and on to the nearest place
let ballRadius = 0; // the globe's radius on the page, as last drawn (CSS pixels)
// (To try out: the names in a strip under the globe, rather than round a frame about it.)
const NAMES_STRIP = new URLSearchParams(location.search).get('names') === 'strip';
const feature = { photo: -1, show: 0 }; // the photograph shown, fading over to the focus's
const LENS_REACH = (17 * Math.PI) / 180; // how far the map's lens sees from its middle to its rim, over the ground
let lensWindow: Window | null = null; // the lens as last drawn
let lensScale = 1; // CSS pixels to a radian of ground in the middle of it
// Dragging the map: the press that is doing it, and how fast the map glides on once let go (degrees a second).
let drag: { id: number; x: number; y: number; at: number; moved: number } | null = null;
let dragged = false; // whether the press under way (or just over) has dragged the map: then it is not a click
const glide = { lon: 0, lat: 0 };

/** Move the middle of the lens by some degrees, as far as it may go. */
function moveLens(lon: number, lat: number): void {
  const bounds = LENS_BOUNDS[globe.region];
  globe.lens.lon = Math.min(bounds.east, Math.max(bounds.west, globe.lens.lon + lon));
  globe.lens.lat = Math.min(bounds.north, Math.max(bounds.south, globe.lens.lat + lat));
}
const ZOOM_SECONDS = 1.15; // for the globe to zoom into the map, or back out
const GROW_SECONDS = 0.18; // for a preview to grow when hovered over, or shrink back
let zooming = 0; // 0..1: how far it has zoomed in, before easing (globe.map is this, eased)
// The turn into the map: on top of the coasting spin, whatever takes the globe from where the
// spin would leave it to facing the region (see enter and mapTurning).
let mapTurn: { from: Mat3; speed: number; axis: Vec3; angle: number } = { from: IDENTITY, speed: 0, axis: [1, 0, 0], angle: 0 };
// The turn back out of it: the map left the globe's north pointing wherever suited the region, so
// as the spin gets up to speed again the globe is stood back up on its stand - its north tipped
// back onto the axis it spins about (see enter and righting).
let upright: { from: Mat3; axis: Vec3; angle: number; spun: number } = { from: IDENTITY, axis: [1, 0, 0], angle: 0, spun: 0 };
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
const pointer = { x: 0, y: 0, strength: 0, active: false, touch: false };

// Where the text sits on the page: the panel, the index of views, the scene word and the map's
// legend (the summit marks keep clear of all of them). Measured at the start, whenever the window changes size, whenever any of them does,
// and whenever the page switches between its wide and tall layouts (see render).
type Box = { x: number; y: number; width: number; height: number };
const texts = [...document.querySelectorAll<HTMLElement>('.panel, #modes, #chapters, .legend')];

// On a phone: the preview's width and the gap before it, as shares of the globe's radius (as they
// look on a phone the size of an iPhone 14); how far the frame of names stands out from the globe,
// and the room kept clear above and below it (CSS pixels).
const PHONE = { preview: 1.76, gap: 0.26, frame: 24, clear: 10 };

/**
 * On a phone, the room for the globe and its frame of names: the height of its middle, and the
 * largest stage size (see SPHERE_SIZE) that still fits the frame between the scene word and the text.
 */
function phoneRoom(): { middle: number; size: number } {
  // (From the text's boxes as last measured: see measureText.)
  const word = textBoxes[texts.findIndex((element) => element.id === 'chapters')];
  const panel = textBoxes[texts.findIndex((element) => element.classList.contains('panel'))];
  const top = (word ? word.y + word.height : 0) + PHONE.clear;
  const bottom = (panel ? panel.y : window.innerHeight * 0.35) - PHONE.clear;
  const text = 6; // (half the height of a line of the names)
  const ball = (bottom - top) / 2 - PHONE.frame - text;
  return { middle: (top + bottom) / 2, size: (ball * reach(0, Math.PI)) / (SPHERE_SIZE * SPHERE_OUTLINE) };
}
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

let chapter: Chapter = 'photos'; // the scene asked for (the page opens on the globe)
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
  } else if (phase === 'toMap') {
    const speed = SPIN_SPEED * ease(spinning);
    const atRest = multiply(rotation(SPIN_AXIS, speed * SECONDS.toMap * coasted(1)), view.rot);
    mapTurn = { from: view.rot, speed, ...axisAngle(multiply(facingMap(), transpose(atRest))) };
    spinning = 0; // (and once back out, the spin gets up to speed again)
  } else if (phase === 'map') {
    view.rot = facingMap();
  } else if (phase === 'fromMap') {
    const north = transform(view.rot, transform(globe.frame, [0, 1, 0])); // where the globe's north points now
    const axis = cross(north, SPIN_AXIS);
    upright = { from: view.rot, axis: Math.hypot(...axis) > 1e-6 ? normalize(axis) : [1, 0, 0], angle: angle(north, SPIN_AXIS), spun: 0 };
  }

  // A sweep starts from the point of the sphere nearest to us.
  seed = [view.rot[6], view.rot[7], view.rot[8]];
}

/** What comes after the current phase. */
function nextPhase(): void {
  if (phase === 'toGlobe') return enter(chapter === 'map' ? 'toMap' : 'globe');
  if (phase === 'toMap') return enter('map');
  if (phase === 'fromMap') view.rot = righting(1); // (exactly upright, to spin true from here on)
  if (phase === 'fromMap') return enter(chapter === 'graph' ? 'fromGlobe' : chapter === 'map' ? 'toMap' : 'globe');
  if (phase === 'fromGlobe' || (phase === 'fold' && chapter === 'graph' && CYCLE[step] !== 'fold')) {
    step = 0;
    return enter('sphere');
  }
  if (phase === 'fold' && chapter !== 'graph') return enter('toGlobe');
  step = (step + 1) % CYCLE.length;
  enter(CYCLE[step]);
}

const ON_GLOBE: Phase[] = ['toGlobe', 'globe', 'toMap', 'map', 'fromMap'];

/** Move to another scene, from wherever we are. */
function goTo(next: Chapter): void {
  if (next === chapter) return;
  chapter = next;
  document.body.dataset.chapter = next;
  sceneButton?.setAttribute('aria-pressed', String(next !== 'graph'));
  if (next === 'graph') {
    // Out of the map first, then the globe becomes the graph again (see nextPhase).
    if (phase === 'toMap' || phase === 'map') enter('fromMap');
    else if (phase === 'toGlobe' || phase === 'globe') enter('fromGlobe');
  } else if (!ON_GLOBE.includes(phase)) {
    // An open drawing folds up first; the sphere then becomes the globe (and, for the map, zooms in).
    if (phase === 'unfold' || phase === 'planar') enter('fold');
    else if (phase !== 'fold') enter('toGlobe');
  } else if (next === 'map' && (phase === 'globe' || phase === 'fromMap')) {
    enter('toMap');
  } else if (next === 'photos' && (phase === 'toMap' || phase === 'map')) {
    enter('fromMap');
  }
}

/** One scene up (-1) or down (1). */
function move(by: -1 | 1): void {
  const at = CHAPTERS.indexOf(chapter) + by;
  if (at >= 0 && at < CHAPTERS.length) goTo(CHAPTERS[at]);
}

/** How far the globe has to turn about its axis (radians) to bring a photograph's place as near to us as it comes. */
function turnTowards(photo: number): number {
  const place = transform(multiply(view.rot, globe.frame), onGlobe(PHOTOS[photo].lat, PHOTOS[photo].lon));
  // Both the place and the direction towards us, flattened onto the plane the globe turns in.
  const flatten = (v: Vec3): Vec3 => {
    const along = v[0] * SPIN_AXIS[0] + v[1] * SPIN_AXIS[1] + v[2] * SPIN_AXIS[2];
    return [v[0] - along * SPIN_AXIS[0], v[1] - along * SPIN_AXIS[1], v[2] - along * SPIN_AXIS[2]];
  };
  const from = flatten(place);
  const to = flatten([0, 0, 1]);
  const across = cross(from, to);
  return Math.atan2(
    across[0] * SPIN_AXIS[0] + across[1] * SPIN_AXIS[1] + across[2] * SPIN_AXIS[2],
    from[0] * to[0] + from[1] * to[1] + from[2] * to[2],
  );
}

/**
 * The drum of names: it shows beside the turning globe, and turns with it - unless the pointer
 * has hold of it, when the globe follows the drum instead (see the spin, in update).
 */
function turnDrum(dt: number): void {
  const wanted = chapter === 'photos' && (phase === 'globe' || phase === 'toGlobe') && globe.show > 0.6;
  drum.show = clamp01(drum.show + (wanted ? dt / 0.9 : -dt / 0.25));
  // (Holding still, the globe is held by a finger on the drum only while it is rolling it.)
  const overIt = pointer.touch ? drumTouched && !holding() : pointer.active && inDrum(drum, pointer.x, pointer.y);
  drum.held = wanted && (overIt || drumDrag !== null);
  if (drum.held) {
    // The names move under a pointer that is resting on them: the one under it now is the one chosen
    // (or, rolled by a finger, the one in the middle, as on any such wheel).
    if (!pointer.touch) globe.hover = nameAt(drum, pointer.x, pointer.y) ?? globe.hover;
    else if (drumDrag) globe.hover = middleRow(drum.at);
  } else {
    // The drum turns with the globe - or, holding still, to the place it is turned to.
    const behind = roundDrum((holding() && focus.photo >= 0 ? rowOf(focus.photo) : rowFacing(facingLongitude())) - drum.at);
    drum.at += behind * (drumSet ? 1 - Math.exp(-dt * 5) : 1);
    drumSet = true;
  }
  if (holding() && drum.held && globe.hover >= 0) {
    focus.photo = globe.hover;
    focus.speed = 0;
  }
  // The ring round the chosen place's pin fades in afresh for each place.
  const chosen = holding() ? focus.photo : drum.held ? globe.hover : -1;
  drum.line = chosen === chosenBefore ? Math.min(1, drum.line + dt / 0.35) : 0;
  chosenBefore = chosen;
  // (Held still on a large screen, the place in focus has its preview beside its pin, grown, as
  // a name pointed at has; on a small one it has the one preview, off the globe: see render.)
  const besidePin = holding() && !compact;
  globe.only = besidePin ? focus.photo : -1;
  if (besidePin) globe.hover = focus.photo;
  globe.named = holding() && compact ? -1 : chosen;
}

/** The place nearest the front of the globe, about the axis it turns on. */
function nearestPlace(): number {
  const away = PHOTOS.map((_, i) => Math.abs(turnTowards(i)));
  return away.indexOf(Math.min(...away));
}

/**
 * How far (radians) a finger moving by (dx, dy) turns the globe: so that the ground under it, in
 * the middle of the globe, goes along with it. Turning about the axis, the front of the globe
 * moves across the page along (axis x front) - mostly sideways, as the axis is mostly upright.
 */
function spinBy(dx: number, dy: number): number {
  const across = Math.hypot(SPIN_AXIS[0], SPIN_AXIS[1]); // the front's distance from the axis
  const perRadian = view.scale * CENTRE_ZOOM * across; // CSS pixels the front moves per radian
  return (dx * SPIN_AXIS[1] + dy * SPIN_AXIS[0]) / across / perRadian; // (the page's y runs down)
}

/** Whether a point of the page is on the globe, while it is held still and can be spun by hand. */
const onBall = (x: number, y: number): boolean => holding() && Math.hypot(x - view.cx, y - view.cy) < ballRadius * 1.1;

/** The longitude nearest us on the globe, in degrees. */
function facingLongitude(): number {
  const turn = multiply(view.rot, globe.frame);
  return (Math.atan2(turn[6], turn[8]) * 180) / Math.PI;
}

/** Whether the globe is holding still with one place towards us, rather than spinning (see focus)... */
const resting = (): boolean => (compact || noHover.matches) && chapter === 'photos' && (phase === 'globe' || phase === 'toGlobe');
/** ...and its names are there to choose from. */
const holding = (): boolean => resting() && drum.show > 0.6;
/** The place the page opens on, turned towards us. */
const OPENING = Math.max(0, PHOTOS.findIndex((photo) => photo.file === 'toronto-1'));
let opened = false; // whether the globe has yet come to rest anywhere (the first time, it is at OPENING)

/** Turn the globe round to the place in focus, and hold it there. */
function turnToFocus(dt: number): void {
  if (focus.photo < 0) {
    // Taking over from the spin, at the spin's own speed: it comes to rest at the next place it
    // was turning towards (or, as the page opens, stays at the place it opens on).
    focus.speed = SPIN_SPEED * ease(spinning);
    const ahead = (photo: number) => (turnTowards(photo) + 2 * Math.PI) % (2 * Math.PI);
    focus.photo = opened ? PHOTOS.reduce((best, _, i) => (ahead(i) < ahead(best) ? i : best), 0) : OPENING;
    opened = true;
  }
  spinning = 0; // (and once it lets go, the spin gets up to speed again)
  const away = turnTowards(focus.photo);
  const wanted = Math.sign(away) * Math.min(FOCUS_SPEED, 2.2 * Math.abs(away));
  focus.speed += (wanted - focus.speed) * (1 - Math.exp(-dt * 3));
  view.rot = multiply(rotation(SPIN_AXIS, focus.speed * dt), view.rot);
}

/** Where the ball turns to for the map: the place in the middle of the lens facing us, north up. */
const facingMap = (): Mat3 => multiply(facingPlace(globe.lens.lat, globe.lens.lon), transpose(globe.frame));

/** The globe's orientation a fraction t of the way through turning into the map. */
function mapTurning(t: number): Mat3 {
  const spun = multiply(rotation(SPIN_AXIS, mapTurn.speed * SECONDS.toMap * coasted(t)), mapTurn.from);
  return multiply(rotation(mapTurn.axis, mapTurn.angle * ease(t)), spun);
}

/**
 * The globe's orientation a fraction t of the way back out of the map: its north tipped back
 * onto the axis it spins about, and then (so that north stays put) the spin so far.
 */
function righting(t: number): Mat3 {
  const stood = multiply(rotation(upright.axis, upright.angle * ease(t)), upright.from);
  return multiply(rotation(SPIN_AXIS, upright.spun), stood);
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
  } else if (phase === 'toMap') {
    view.rot = mapTurning(t);
  } else if (phase === 'map') {
    // The map goes where it is dragged, and glides on a little when let go.
    if (!drag) {
      moveLens(glide.lon * dt, glide.lat * dt);
      const slowing = Math.exp(-dt * 5);
      glide.lon *= slowing;
      glide.lat *= slowing;
    }
    view.rot = facingMap();
  } else if (phase === 'fromMap') {
    spinning = Math.min(1, spinning + dt / SPIN_UP);
    upright.spun += SPIN_SPEED * ease(spinning) * dt;
    view.rot = righting(t);
  } else {
    // Everything else happens on the turning sphere (or globe).
    // (While the drum of names is held, the spin coasts to a stop, and the globe turns - about
    // the same axis, as ever - to bring the place chosen there round to the front.)
    if (resting() && spin) {
      // Spun by hand (see the pointer, below): the place nearest the front is the one in focus.
      spinning = 0;
      if (spun) focus.photo = nearestPlace();
      if (performance.now() - spin.at > 80) spin.speed = 0; // (held still)
    } else if (resting() && !drum.held) turnToFocus(dt);
    else {
      if (!resting()) focus.photo = -1; // (next time, it comes to rest from the spin afresh)
      spinning = drum.held ? Math.max(0, spinning - dt / 0.5) : Math.min(1, spinning + dt / SPIN_UP);
      view.rot = multiply(rotation(SPIN_AXIS, SPIN_SPEED * ease(spinning) * dt), view.rot);
    }
    if (drum.held && globe.hover >= 0) {
      view.rot = multiply(rotation(SPIN_AXIS, turnTowards(globe.hover) * (1 - Math.exp(-dt * 4.5))), view.rot);
    }
  }
  turnDrum(dt);
  // The one preview on a small screen fades out, and back in as the next place's.
  const featuring = holding() ? focus.photo : -1;
  if (feature.photo !== featuring) {
    feature.show = Math.max(0, feature.show - dt / 0.2);
    if (feature.show === 0) feature.photo = featuring;
  } else feature.show = Math.min(1, feature.show + dt / 0.35);

  // The graph and the globe hand the ball over to each other: one fades out, then the other in.
  const onGlobe = ON_GLOBE.includes(phase);
  scene.fade = clamp01(scene.fade + (onGlobe ? -dt / 0.9 : globe.show < 0.3 ? dt / 1.2 : 0));
  globe.show = clamp01(globe.show + (onGlobe ? (scene.fade < 0.4 ? dt / 1.4 : 0) : -dt / 0.8));
  // Into the map (once the turn is under way) and back out; and its previews, once it is still.
  const zoomTo = phase === 'map' || (phase === 'toMap' && t > 0.12) ? 1 : 0;
  zooming = zoomTo ? Math.min(1, zooming + dt / ZOOM_SECONDS) : Math.max(0, zooming - dt / ZOOM_SECONDS);
  globe.map = zooming === 1 ? 1 : ease(zooming); // (exactly 1 once there: the map lays out its previews then)
  const previewsTo = phase === 'map' && zooming === 1 ? 1 : 0;
  globe.mapPreviews = previewsTo ? Math.min(1, globe.mapPreviews + dt / 0.35) : Math.max(0, globe.mapPreviews - dt / 0.2);
  globe.grow.forEach((g, i) => {
    globe.grow[i] = globe.hover === i ? Math.min(1, g + dt / GROW_SECONDS) : Math.max(0, g - dt / GROW_SECONDS);
  });
  // The pins rise one after another, in the order listed, the last just as the globe is fully
  // in; and on the map, only its own pins stay up.
  globe.rise.forEach((_, i) => {
    const photo = PHOTOS[i];
    const wanted = zooming > 0.5 ? photo.region === globe.region : true;
    pinned[i] = wanted ? Math.min(1, pinned[i] + dt / PIN_SECONDS) : Math.max(0, pinned[i] - dt / PIN_SECONDS);
    const start = 0.45 + (0.25 * i) / Math.max(1, PHOTOS.length - 1);
    globe.rise[i] = smoothstep(start, start + 0.3, globe.show) * smoothstep(0, 1, pinned[i]);
  });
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
  // (A finger is not a lamp held over the page: on a touch screen the light stays where it is.)
  pointer.strength += ((pointer.active && !pointer.touch ? 1 : 0) - pointer.strength) * Math.min(1, dt * 3);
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
  // Then, with the page up, fetch the photographs' thumbnails, so each is there before its preview is wanted.
  setTimeout(preloadThumbs, 300);
}

let mapShow = 0; // how far the map behind everything has faded in, as the backdrop last drew it
let lastMap: unknown = null; // the view of the map last drawn, and what it kept clear of (for looking at in development)

function render(): void {
  // The drawing over the backdrop (names, pins, previews, the graph) is sharp on even the finest
  // screens; the backdrop itself, much the heavier to draw, stops at twice the page's pixels.
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  resize(Math.min(window.devicePixelRatio || 1, 3));
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const stage = stageFor(width, height);
  if (stage.wide !== wasWide) {
    document.body.classList.toggle('wide', stage.wide);
    wasWide = stage.wide;
    measureText(); // the text has just moved
  }
  compact = !stage.wide;
  // On a phone the globe, and the frame of names round it, stand in the room between the scene
  // word at the top and the text below - and the globe is made smaller if they would not fit.
  const room = compact ? phoneRoom() : null;
  let size = room ? Math.min(stage.w, stage.h, room.size) : Math.min(stage.w, stage.h);
  // On a wide screen that is not so very wide (a tablet held sideways), the text on the left reaches
  // into the stage: the ball keeps clear of it, and of the names' room on the right (as little as
  // they can do with), and is made smaller if it must.
  const drumRight = width - (stage.wide ? 44 : 20);
  const panel = textBoxes[texts.findIndex((element) => element.classList.contains('panel'))];
  const textRight = stage.wide && panel ? panel.x + panel.width + 28 : 0;
  const ballPerSize = (SPHERE_SIZE * SPHERE_OUTLINE) / reach(0, Math.PI); // the globe's radius, per unit of size
  if (stage.wide) size = Math.min(size, (drumRight - DRUM_ROOM.narrow - 20 - textRight) / 2 / ballPerSize);

  // Keep the surface in frame: it reaches out to pi on the sphere, to the outer face once flat.
  const rim = lerp(Math.PI, layout ? layout.radius : Math.PI, view.unfold);
  view.scale = (lerp(SPHERE_SIZE, FLAT_SIZE, view.unfold) * size) / reach(view.unfold, rim);
  view.cx = stage.x + stage.w / 2;
  view.cy = room ? room.middle : stage.y + stage.h / 2;
  // The ball stands aside - as far as it can - to leave the drum of names its room beside the
  // globe; and it stands there as the graph's sphere too, so that it does not move when one
  // becomes the other. (Unfolded, the drawing is wider, and has less room to give.)
  const ball = ballPerSize * size;
  ballRadius = ball;
  const short = (stage.wide ? DRUM_ROOM.wide : DRUM_ROOM.narrow) - (drumRight - (view.cx + ball + 20));
  const spare = view.cx - Math.max(ball, lerp(SPHERE_SIZE, FLAT_SIZE, view.unfold) * size) - (stage.wide ? Math.max(stage.x + lerp(8, 44, view.unfold), textRight) : 14);
  // On a phone the names run under the globe instead, and the one preview stands beside it, on
  // the right: the globe and the preview are centred across the page together.
  // (Both in proportion to the globe, so that they look the same on every phone.)
  const previewGap = ball * PHONE.gap;
  // (...though never so wide that it would run into the frame of names on a narrow phone.)
  const previewWidth = Math.min(ball * PHONE.preview, width - 2 * 34 - 2 * ball - previewGap);
  if (compact) view.cx = Math.max((width - (2 * ball + previewGap + previewWidth)) / 2 + ball, Math.max(ball, lerp(SPHERE_SIZE, FLAT_SIZE, view.unfold) * size) + 14);
  // (Short of room on the left, spare is below 0, and the ball moves right instead, off the text.)
  else view.cx -= Math.min(Math.max(0, short), spare);
  const mapWindow = globe.map > 0 ? zoomIntoMap(stage, width, height) : null;
  lensWindow = mapWindow;
  if (compact) {
    const height = previewWidth / 1.5;
    globe.featured = { photo: feature.photo, show: ease(feature.show), slot: { x: view.cx + ball + previewGap, y: view.cy - height / 2, width: previewWidth, height } };
  } else globe.featured = null;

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
  // (The map's plate, when there is one, is kept clear too.)
  const plateBox = mapWindow && {
    x: mapWindow.x - mapWindow.halfWidth - 12,
    y: mapWindow.y - mapWindow.halfHeight - 12,
    width: 2 * mapWindow.halfWidth + 24,
    height: 2 * mapWindow.halfHeight + 24,
  };
  const kept = [...textBoxes, ...(plateBox ? [plateBox] : []), ...(drum.show > 0.5 ? drum.boxes : [])];
  const avoid = { circle: { x: view.cx, y: view.cy, radius: drawing * 1.25 }, boxes: kept };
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
        globe: {
          show: globe.show,
          turn: multiply(view.rot, globe.frame),
          flat: globe.map,
          window: mapWindow,
          detail: chapter === 'map' || globe.map > 0,
        },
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
  // The drum of names stands to the right of the globe, nearly as tall as the
  // globe, and goes under the globe's previews where they meet. On a phone the names run along
  // round a frame about the globe (or under it: see NAMES_STRIP).
  if (drum.show > 0) {
    const turn = multiply(view.rot, globe.frame);
    const facing = (photo: number) => transform(turn, onGlobe(PHOTOS[photo].lat, PHOTOS[photo].lon))[2];
    const chosen = holding() ? focus.photo : globe.hover; // (pointed at by its name, or by its preview on the globe; or in focus)
    const pin = chosen >= 0 ? pinHead(view, globe, chosen) : null;
    if (compact) {
      const path: NamePath = NAMES_STRIP
        ? { kind: 'strip', x: width / 2, y: view.cy + ball + 20, halfWidth: width / 2 - 12 }
        : { kind: 'frame', left: 22, right: width - 22, top: view.cy - ball - PHONE.frame, bottom: view.cy + ball + PHONE.frame };
      drawNamesAlong(ctx, scene.plate, drum, path, facing, chosen, pin, time);
    } else {
      const where = { right: drumRight, y: view.cy, radius: Math.min(230, ball * 0.84), room: drumRight - (view.cx + ball + 20), wide: stage.wide, mark: false };
      drawDrum(ctx, scene.plate, drum, where, facing, chosen, pin, time);
    }
  }
  if (globe.show > 0) drawGlobe(ctx, view, scene.plate, globe, pinRadius(size), light, mapWindow);
}

/** The radius of a pin's head, for a stage whose shorter side is `size`. */
const pinRadius = (size: number): number => Math.max(2.4, Math.min(3.8, size * 0.004));

/**
 * Zoom the view into the map, as far as globe.map says, and give the window it shows through:
 * a round lens, which is the ball's own outline grown to fill the stage (short of the text
 * around it), while the globe inside grows faster, until the lens shows only LENS_REACH of
 * ground from its middle to its rim. The view zooms by equal steps in scale, so that it seems
 * to move in at an even pace.
 */
function zoomIntoMap(stage: ReturnType<typeof stageFor>, width: number, height: number): Window {
  const m = globe.map;
  const room = stage.wide
    ? { left: stage.x + 24, right: width - 96, top: 64, bottom: height - 104 }
    : { left: 16, right: width - 16, top: stage.y, bottom: stage.y + stage.h };
  const centre = [(room.left + room.right) / 2, (room.top + room.bottom) / 2];
  const lens = Math.min(room.right - room.left, room.bottom - room.top) / 2;
  const outline = view.scale * SPHERE_OUTLINE; // the ball's outline, before zooming in
  // (A point LENS_REACH from the middle is drawn this far out, in units of view.scale: see project in view.ts.)
  const reach = (Math.sin(LENS_REACH) * 7) / (7 - Math.cos(LENS_REACH));
  const zoom = Math.max(1, lens / (view.scale * reach));
  const radius = lerp(outline, lens, m);
  view.scale *= zoom ** m;
  view.cx = lerp(view.cx, centre[0], m);
  view.cy = lerp(view.cy, centre[1], m);
  lensScale = view.scale * CENTRE_ZOOM;
  return { x: view.cx, y: view.cy, halfWidth: radius, halfHeight: radius, corner: radius };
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
// The page itself does not scroll. Scrolling, the arrow and page keys, and the scene markers all
// move between the scenes: up towards the map, down towards the graph.

window.addEventListener('pointermove', (event) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;
  pointer.touch = event.pointerType === 'touch';
  if (pointer.touch) return; // (a touch screen has no hovering: see the taps below)
  const preview = previewAt(event.clientX, event.clientY);
  const name = preview === null ? nameAt(drum, event.clientX, event.clientY) : null;
  // (Between two names of the drum, the one chosen stays chosen.)
  if (!(preview === null && name === null && inDrum(drum, event.clientX, event.clientY))) globe.hover = preview ?? name ?? -1;
  const cursor =
    preview !== null ? 'zoom-in'
    : name !== null ? 'pointer'
    : drag || (spin && spun) ? 'grabbing'
    : inLens(event.clientX, event.clientY) || onBall(event.clientX, event.clientY) ? 'grab'
    : '';
  canvas.style.cursor = cursor;
});

/** The photograph whose preview is at a point of the page (the one drawn on top), if any. */
function previewAt(x: number, y: number): number | null {
  if (!ON_GLOBE.includes(phase) || globe.show < 0.5) return null;
  for (let k = globe.previews.length - 1; k >= 0; k--) {
    const box = globe.previews[k];
    if (x >= box.x - 3 && x <= box.x + box.width + 3 && y >= box.y - 3 && y <= box.y + box.height + 3) return box.photo;
  }
  return null;
}

// Pressing a preview opens its photograph, large (see lightbox.ts). On a touch screen, where
// there is no hovering to grow a preview first, the first tap grows it and the second opens it.
let pressedBy = '';
canvas.addEventListener('pointerdown', (event) => {
  pressedBy = event.pointerType;
  pointer.touch = event.pointerType === 'touch';
  drumDragged = false;
  dragged = false;
  spun = false;
  if (inDrum(drum, event.clientX, event.clientY)) {
    // A press on the drum takes hold of it, to roll it round.
    drumDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
  } else if (onBall(event.clientX, event.clientY)) {
    // A press on the globe, held still, takes hold of it, to spin it round to another place.
    // (A press that does not move is still a tap, on the preview it may be over.)
    spin = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, moved: 0, speed: 0 };
  } else if (inLens(event.clientX, event.clientY)) {
    // On the map, a press inside the lens takes hold of it.
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, moved: 0 };
    glide.lon = glide.lat = 0;
  } else return;
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!drumDrag || event.pointerId !== drumDrag.id) return;
  const [dx, dy] = [event.clientX - drumDrag.x, event.clientY - drumDrag.y];
  [drumDrag.x, drumDrag.y] = [event.clientX, event.clientY];
  drumDrag.moved += Math.hypot(dx, dy);
  if (drumDrag.moved > 6) drumDragged = true; // (less than that is a click with an unsteady hand)
  if (drumDragged) {
    rollDrum(drum, event.clientX, event.clientY, dx, dy); // the names stay under the finger
    if (pointer.touch) drumTouched = true;
  }
});
const letGoOfDrum = (event: PointerEvent) => {
  if (drumDrag && event.pointerId === drumDrag.id) drumDrag = null;
};
canvas.addEventListener('pointerup', letGoOfDrum);
canvas.addEventListener('pointercancel', letGoOfDrum);
canvas.addEventListener('pointermove', (event) => {
  if (!spin || event.pointerId !== spin.id) return;
  const [dx, dy] = [event.clientX - spin.x, event.clientY - spin.y];
  [spin.x, spin.y] = [event.clientX, event.clientY];
  spin.moved += Math.hypot(dx, dy);
  if (spin.moved > 6) spun = true; // (less than that is a tap with an unsteady hand)
  if (!spun || !resting()) return;
  const turn = spinBy(dx, dy);
  view.rot = multiply(rotation(SPIN_AXIS, turn), view.rot);
  // How fast it is turning, to go on at when let go (evened out over the last few moves).
  const seconds = Math.max((event.timeStamp - spin.at) / 1000, 1 / 240);
  spin.speed = lerp(spin.speed, turn / seconds, 0.5);
  spin.at = event.timeStamp;
});
const letGoOfGlobe = (event: PointerEvent) => {
  if (!spin || event.pointerId !== spin.id) return;
  if (spun && resting()) {
    // Flung, it goes on turning as far as it would in FLING seconds, and comes to rest at the
    // place nearest there; let go of still, at the place nearest the front. (It turns on to it
    // from the speed it was let go at: see turnToFocus.)
    const speed = event.type === 'pointerup' && event.timeStamp - spin.at < 80 ? Math.max(-8, Math.min(8, spin.speed)) : 0;
    const past = (photo: number) => Math.abs(((turnTowards(photo) - speed * FLING + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    focus.photo = PHOTOS.reduce((best, _, i) => (past(i) < past(best) ? i : best), 0);
    focus.speed = speed;
  }
  spin = null;
};
canvas.addEventListener('pointerup', letGoOfGlobe);
canvas.addEventListener('pointercancel', letGoOfGlobe);
canvas.addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.id) return;
  const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
  drag.moved += Math.hypot(dx, dy);
  if (drag.moved > 6) dragged = true; // (less than that is a click with an unsteady hand)
  // The ground under the pointer stays under it: so many pixels are so many degrees.
  const parallel = Math.cos((globe.lens.lat * Math.PI) / 180);
  const lon = ((-dx / (lensScale * parallel)) * 180) / Math.PI;
  const lat = ((dy / lensScale) * 180) / Math.PI;
  moveLens(lon, lat);
  // How fast it is going, for it to glide on at when let go (evened out over the last few moves).
  const seconds = Math.max((event.timeStamp - drag.at) / 1000, 1 / 240);
  glide.lon = lerp(glide.lon, lon / seconds, 0.5);
  glide.lat = lerp(glide.lat, lat / seconds, 0.5);
  drag.x = event.clientX;
  drag.y = event.clientY;
  drag.at = event.timeStamp;
});
const letGo = (event: PointerEvent) => {
  if (!drag || event.pointerId !== drag.id) return;
  if (event.timeStamp - drag.at > 80) glide.lon = glide.lat = 0; // (held still before letting go: no glide)
  drag = null;
};
canvas.addEventListener('pointerup', letGo);
canvas.addEventListener('pointercancel', letGo);

/** Whether a point of the page is inside the map's lens, while the map is there to be dragged. */
function inLens(x: number, y: number): boolean {
  return phase === 'map' && lensWindow !== null && Math.hypot(x - lensWindow.x, y - lensWindow.y) < lensWindow.halfWidth;
}

canvas.addEventListener('click', (event) => {
  if (drumDragged || dragged || spun) return; // (the end of rolling the drum, spinning the globe or dragging the map: not a click)
  if (holding()) {
    // The one preview is already large enough to see: one tap opens it. A tap on a name turns
    // the globe to that place.
    const preview = previewAt(event.clientX, event.clientY);
    if (preview !== null) return openHeld(preview);
    const name = nameAt(drum, event.clientX, event.clientY);
    if (name !== null) {
      focus.photo = name;
    }
    return;
  }
  const photo = previewAt(event.clientX, event.clientY) ?? nameAt(drum, event.clientX, event.clientY);
  if (pressedBy === 'touch') drumTouched = inDrum(drum, event.clientX, event.clientY);
  if (pressedBy === 'touch' && (photo === null || globe.grow[photo] < 0.9)) {
    globe.hover = photo ?? -1;
    return;
  }
  if (photo !== null) {
    onSwipe(null);
    openPhoto(PHOTOS[photo]);
  }
});
/**
 * On a phone, open the photograph of the place the globe is holding: then a swipe across it goes
 * on to the next place round the names (or back), and the globe, the names and the preview behind
 * follow, while the photograph stays open.
 */
function openHeld(photo: number, from: 1 | -1 | 0 = 0): void {
  focus.photo = photo;
  openPhoto(PHOTOS[photo], from);
  onSwipe((step) => {
    if (!holding()) return;
    openHeld(WEST_TO_EAST[(rowOf(focus.photo) + step + PHOTOS.length) % PHOTOS.length], step);
  });
  // (The ones either side, fetched now, so that a swipe finds them there.)
  for (const step of [1, -1]) preloadPhoto(PHOTOS[WEST_TO_EAST[(rowOf(photo) + step + PHOTOS.length) % PHOTOS.length]]);
}

document.documentElement.addEventListener('pointerleave', () => {
  pointer.active = false;
  globe.hover = -1;
});

let scrolled = 0; // scrolling builds up until it is enough to move...
let restUntil = 0; // ...and is then ignored for a moment, so one flick moves one scene
window.addEventListener(
  'wheel',
  (event) => {
    if (onScrollingPanel(event)) return; // (on a short screen the text panel scrolls - see fit.ts)
    event.preventDefault();
    if (photoOpen()) return; // (a photograph is open over the page)
    if (drum.held) {
      // Over the drum of names, scrolling rolls it (and the globe with it), as it would a list.
      const pixels = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY;
      drum.at += Math.max(-3, Math.min(3, pixels / (2.5 * drum.pitch)));
      return;
    }
    if (compact) return; // (laid out for a phone, only the scene word changes scene, as on a phone itself)
    if (performance.now() < restUntil) return;
    scrolled += event.deltaY;
    if (Math.abs(scrolled) < 60) return;
    // Scrolling up (a wheel rolled away from you) goes up the page, zooming in towards the map;
    // scrolling down goes down, towards the graph.
    move(scrolled > 0 ? 1 : -1);
    scrolled = 0;
    restUntil = performance.now() + 650;
  },
  { passive: false },
);

// On a touch screen, swiping is for reading (the text panel scrolls, if it needs to) and for
// rolling the drum of names: the scenes are changed only by the scene word.

window.addEventListener('keydown', (event) => {
  if (photoOpen()) return;
  if (['ArrowDown', 'PageDown', 'ArrowRight'].includes(event.key)) move(1);
  if (['ArrowUp', 'PageUp', 'ArrowLeft'].includes(event.key)) move(-1);
});

// The scene word: pressing it moves between the graphs and the photographs...
const sceneButton = document.querySelector<HTMLButtonElement>('#chapters button');
sceneButton?.addEventListener('click', () => goTo(chapter === 'graph' ? 'photos' : 'graph'));
// ...and the arrows go up and down the page.
document.querySelector('#up')?.addEventListener('click', () => move(-1));
document.querySelector('#down')?.addEventListener('click', () => move(1));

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
    debug: { scene, globe, drum, pointer, focus, sky, skyAt, advance, to, goTo, selfTest, layout: () => layout, phase: () => phase, clock: () => clock, mapShow: () => mapShow, map: () => lastMap },
  });
}

document.body.dataset.chapter = chapter;
document.body.classList.toggle('no-map', !MAP_SCENE);
sceneButton?.setAttribute('aria-pressed', 'true');
const textPanel = document.querySelector<HTMLElement>('.panel');
if (textPanel) keepInside(textPanel);
enter('toGlobe'); // the page opens on the globe, fading in with its pins rising...
view.rot = multiply(rotation(SPIN_AXIS, turnTowards(OPENING)), view.rot); // ...with Toronto towards us
let lastFrame = performance.now();
requestAnimationFrame(frame);
