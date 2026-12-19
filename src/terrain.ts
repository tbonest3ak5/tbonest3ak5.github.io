// The map behind everything: the tour the view takes over it, and its summits.
//
// The view follows a planned loop over the main peaks of the White Mountains, as if flying over
// them, never stopping: down the Presidential Range, round the Carters, over the Willey Range,
// the Twins and Franconia Ridge, across the Bonds to Carrigain and back. The point of the route
// it is passing over is held where the page is clearest - away from the ball (at its largest, so
// that the map keeps its own course whatever the drawing does), the text and the edges.
//
// So that there is nearly always a summit to see, the tour is planned for the page it is on:
// for each stretch of the route we work out whether any summit would be in a clear part of the
// page, and the tour goes unhurried where one would and quicker where none would, blending
// smoothly between the two. The summits are marked faintly, with their names and heights, as a
// map would mark them - something to notice, not to read - each name on whichever side of its
// mark has room.

import { type Summit, SUMMITS, TERRAIN } from './terrain-data';
import { type Colour, css } from './plates';
import { smoothstep } from './vec';

/** Which part of the map is in view: its middle (metres east and north of the map's middle), how far it is turned, and its scale. */
export interface MapView {
  x: number;
  y: number;
  angle: number; // radians, anticlockwise
  metresPerPixel: number; // metres of ground across one CSS pixel
}

/** The parts of the page to keep clear: a circle (the drawing), and boxes (the text) - CSS pixels. */
export interface Obstacles {
  circle: { x: number; y: number; radius: number };
  boxes: { x: number; y: number; width: number; height: number }[];
}

type Side = 'left' | 'right';

// The peaks the route passes over, in order. The peaks of the White Mountains fall in two
// groups - the Presidentials and Carters in the east, the Twins, Franconia Ridge and the Bonds in
// the west - so the route follows the ridges of each, crossing between them by the Willey Range
// on the way out and back. (A few peaks are passed twice.)
const ROUTE = [
  'Mt Washington', 'Mt Jefferson', 'Mt Adams', 'Mt Madison', 'Middle Carter', 'South Carter',
  'Carter Dome', 'Wildcat A', 'Mt Isolation', 'Mt Eisenhower', 'Mt Pierce', 'Mt Jackson',
  'Mt Willey', 'Mt Field', 'Mt Tom', 'Mt Hale', 'North Twin', 'South Twin', 'Galehead Mtn',
  'Mt Garfield', 'Mt Lafayette', 'Mt Lincoln', 'Mt Liberty', 'Mt Flume', 'Owls Head', 'Mt Bond',
  'Bondcliff', 'Mt Hancock', 'Mt Carrigain', 'Mt Willey', 'Mt Jackson', 'Mt Monroe',
];
// On a phone the page is too small to fly so far afield, so there the tour stays close in over
// the Presidentials around Washington, and goes more slowly: south along the ridge to Isolation,
// back over Washington, and on north to Madison.
const CLOSE_ROUTE = [
  'Mt Washington', 'Mt Monroe', 'Mt Eisenhower', 'Mt Isolation', 'Mt Washington', 'Mt Jefferson',
  'Mt Adams', 'Mt Madison',
];
const SMALL_PAGE = 600; // CSS pixels: a page whose shorter side is less than this (a phone) takes the close tour
const SWAY = 0.1; // radians the view turns either way as it goes
const LABEL_ROOM = 150; // CSS pixels a summit's name takes beside its mark

// The route as a smooth closed curve through the peaks (a Catmull-Rom spline), cut into steps of
// equal length - and then smoothed a little more, so that where it turns sharply at a peak the
// view will swing round rather than turn on the spot.
const STEP = 100; // metres, roughly, from one step to the next
const STAGE = 20; // steps in a stage of the plan (below)
function pathThrough(route: string[]): [number, number][] {
  const stops: Summit[] = route.map((name) => SUMMITS.find((summit) => summit.name === name)!);
  const curve: [number, number][] = [];
  for (let leg = 0; leg < stops.length; leg++) {
    const at = (k: number) => stops[(leg + k + stops.length) % stops.length];
    const [a, b, c, d] = [at(-1), at(0), at(1), at(2)];
    for (let i = 0; i < 100; i++) {
      const u = i / 100;
      const spline = (p0: number, p1: number, p2: number, p3: number) =>
        0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
      curve.push([spline(a.x, b.x, c.x, d.x), spline(a.y, b.y, c.y, d.y)]);
    }
  }
  return blend(evenly(curve), STAGE);
}

/** A tour: its route (in steps of equal length), where it starts, how close in it looks, and how fast it goes. */
interface Tour {
  path: [number, number][]; // metres east and north of the map's middle
  start: string; // the peak the tour is at when the page opens
  across: number; // metres of ground across the shorter side of the page
  slow: number; // metres of ground a second, while a summit is in view...
  fast: number; // ...and while none would be
}
// (The wide tour starts at Galehead, just before Franconia Ridge.)
const WIDE: Tour = { path: pathThrough(ROUTE), start: 'Galehead Mtn', across: 7000, slow: 170, fast: 450 };
const CLOSE: Tour = { path: pathThrough(CLOSE_ROUTE), start: 'Mt Washington', across: 5000, slow: 80, fast: 180 };
const tourFor = (width: number, height: number) => (Math.min(width, height) < SMALL_PAGE ? CLOSE : WIDE);

/** Points along a closed curve (given by many points close together) at equal distances apart: a whole number of stages of them. */
function evenly(points: [number, number][]): [number, number][] {
  const lengths = [0];
  for (let i = 1; i <= points.length; i++) {
    const [a, b] = [points[i - 1], points[i % points.length]];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[points.length];
  const count = Math.round(total / STEP / STAGE) * STAGE;
  const even: [number, number][] = [];
  let i = 0;
  for (let n = 0; n < count; n++) {
    const length = (n / count) * total;
    while (lengths[i + 1] < length) i++;
    const share = (length - lengths[i]) / (lengths[i + 1] - lengths[i]);
    const [a, b] = [points[i], points[(i + 1) % points.length]];
    even.push([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]);
  }
  return even;
}

// The step of a route nearest a summit.
const stepNear = (path: [number, number][], summit: Summit) =>
  path.reduce((best, [x, y], step) => (Math.hypot(x - summit.x, y - summit.y) < Math.hypot(path[best][0] - summit.x, path[best][1] - summit.y) ? step : best), 0);

// --- Room on the page --------------------------------------------------------------------------

/**
 * How much room a summit's mark has at a point of the page (CSS pixels), with its name on the
 * given side: how far the mark is from the nearest obstacle or edge. Negative if it overlaps one.
 */
function roomOn(side: Side, x: number, y: number, width: number, height: number, avoid: Obstacles, whole = false): number {
  const [left, right] = side === 'right' ? [x - 6, x + LABEL_ROOM] : [x - LABEL_ROOM, x + 6];
  const [top, bottom] = [y - MARK_HALF_HEIGHT, y + MARK_HALF_HEIGHT];
  let room = Math.min(left, top, width - right, height - bottom);
  // (Drawing a mark, from the nearest point of the whole of it, its name included: else a name
  // can reach over the ball from a cross just clear of it. Planning the tour, from the cross.)
  const { circle } = avoid;
  const nearest = whole ? [Math.max(left, Math.min(right, circle.x)), Math.max(top, Math.min(bottom, circle.y))] : [x, y];
  room = Math.min(room, Math.hypot(nearest[0] - circle.x, nearest[1] - circle.y) - circle.radius);
  for (const box of avoid.boxes) {
    room = Math.min(room, Math.max(box.x - right, left - box.x - box.width, box.y - bottom, top - box.y - box.height));
  }
  return room;
}

/** The room a mark has at a point, on whichever side suits it better. */
const roomAt = (x: number, y: number, width: number, height: number, avoid: Obstacles) =>
  Math.max(roomOn('right', x, y, width, height, avoid), roomOn('left', x, y, width, height, avoid));

/** The clearest place on the page to show a summit: the point with the most room. Found by trying a grid of points. */
function clearestSpot(width: number, height: number, avoid: Obstacles): [number, number] {
  let best: [number, number] = [width / 2, height / 2];
  let bestRoom = -Infinity;
  for (let i = 1; i < 24; i++) {
    for (let j = 1; j < 16; j++) {
      const [x, y] = [(i / 24) * width, (j / 16) * height];
      const room = roomAt(x, y, width, height, avoid);
      if (room > bestRoom) {
        best = [x, y];
        bestRoom = room;
      }
    }
  }
  return best;
}

// --- Planning the tour for the page -------------------------------------------------------------

/**
 * For one page: where the middle of the page is over the map at each step of the route (metres),
 * when the tour reaches each step (seconds from the route's start), and how long the loop takes.
 */
interface Plan {
  tour: Tour;
  key: string;
  centres: [number, number][];
  reached: number[];
  loop: number;
}

/** Average a list round a loop over `reach` places either way, so that it changes only gradually. */
function blend<T extends number[]>(values: T[], reach: number): T[] {
  return values.map((_, i) => {
    const sum = values[0].map(() => 0);
    for (let k = -reach; k <= reach; k++) values[(i + k + values.length) % values.length].forEach((v, j) => (sum[j] += v));
    return sum.map((v) => v / (2 * reach + 1)) as T;
  });
}

/**
 * Plan the tour for a page.
 *
 * Where to hold it: the route is taken in stages of a few hundred metres. For each stage and each
 * clear spot on the page, count the summits that would be in a clear place all through the stage
 * if the tour's point were held there. Then choose a spot for every stage so as to see as many
 * summits as possible over the whole route, while moving between spots as little as possible
 * (each pixel moved costs a little), and draw the view gently from one spot to the next.
 *
 * The spot may drift across the page at most half as fast as the route runs under it. Otherwise,
 * where the two went the same way, they would cancel out and the map would all but stop - the
 * map's own motion, which is what is seen, has to keep going.
 *
 * How fast to go: slowly where a summit is in view, quickly where none is, the speed blended so
 * that it never changes suddenly - and measured along the path the view itself takes.
 */
function planFor(tour: Tour, key: string, width: number, height: number, frame: Obstacles, labels: Obstacles): Plan {
  const { path } = tour;
  const metresPerPixel = tour.across / Math.min(width, height);
  const spots: [number, number][] = [];
  for (let i = 1; i < 16; i++) {
    for (let j = 1; j < 10; j++) {
      const [x, y] = [(i / 16) * width, (j / 10) * height];
      if (roomAt(x, y, width, height, frame) > 10) spots.push([x, y]);
    }
  }
  if (!spots.length) spots.push(clearestSpot(width, height, frame));

  // seen[k][s]: how well summits are in view through stage k with the tour's point held at spot s
  // - at a few points of the stage, one for having a summit in view and a little more for a second,
  // added up. (Only summits within a page's reach can be in view, so only those are tried.)
  const stages = path.length / STAGE;
  const reach = Math.hypot(width, height) * metresPerPixel;
  const seen = Array.from({ length: stages }, (_, k) =>
    spots.map(([fx, fy]) => {
      let count = 0;
      for (let step = k * STAGE; step < (k + 1) * STAGE; step += STAGE / 4) {
        const [px, py] = path[step];
        const inView = SUMMITS.filter(
          (summit) =>
            Math.hypot(summit.x - px, summit.y - py) < reach &&
            roomAt(fx + (summit.x - px) / metresPerPixel, fy - (summit.y - py) / metresPerPixel, width, height, labels) > 15,
        ).length;
        count += inView === 0 ? 0 : inView === 1 ? 1 : 1.3;
      }
      return count;
    }),
  );

  // How far the route runs across the page in each stage (pixels), and so how far the spot may move.
  const runs = Array.from({ length: stages }, (_, k) => {
    let run = 0;
    for (let step = k * STAGE; step < (k + 1) * STAGE; step++) {
      const [a, b] = [path[step], path[(step + 1) % path.length]];
      run += Math.hypot(b[0] - a[0], b[1] - a[1]) / metresPerPixel;
    }
    return run;
  });

  // The best spot for each stage, all the way round (the Viterbi method: for each stage and spot,
  // the best score of any way of getting there that moves no faster than allowed; then trace the
  // best way back). It is run twice: once to find a good spot to start from, and again starting
  // and ending at that spot, so that the loop joins up.
  const MOVE_COST = 1 / 200; // a summit's worth for every 200 pixels moved
  const distance = spots.map((a) => spots.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])));
  const bestWay = (start: number | null): number[] => {
    let score = seen[0].map((count, s) => (start === null || s === start ? count : -Infinity));
    const from: number[][] = [];
    for (let k = 1; k <= stages; k++) {
      const gain = seen[k % stages];
      const came = spots.map((_, s) => {
        let best = -1;
        let bestScore = -Infinity;
        for (let r = 0; r < spots.length; r++) {
          if (distance[r][s] > runs[k - 1] / 2) continue;
          const value = score[r] - distance[r][s] * MOVE_COST;
          if (value > bestScore) [best, bestScore] = [r, value];
        }
        return best;
      });
      from.push(came);
      score = spots.map((_, s) => (came[s] < 0 ? -Infinity : score[came[s]] - distance[came[s]][s] * MOVE_COST + gain[s]));
    }
    // (Stage `stages` is stage 0 again, round the loop.)
    let at = start ?? score.indexOf(Math.max(...score));
    const choice = new Array<number>(stages);
    for (let k = stages; k > 0; k--) {
      at = from[k - 1][at];
      choice[k - 1] = at;
    }
    return choice;
  };
  const choice = bestWay(bestWay(null)[0]);

  // Where to hold the point at each step: from one stage's spot towards the next, eased.
  const holds = blend(
    path.map((_, step) => {
      const k = Math.floor(step / STAGE);
      const [a, b] = [spots[choice[k]], spots[choice[(k + 1) % stages]]];
      const share = (step % STAGE) / STAGE;
      return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share] as [number, number];
    }),
    STAGE / 2,
  );

  // The view's own path over the map: the middle of the page at each step (leaving out its slight turning).
  const centres = path.map(
    ([px, py], step) => [px - (holds[step][0] - width / 2) * metresPerPixel, py - (height / 2 - holds[step][1]) * metresPerPixel] as [number, number],
  );

  // Whether a summit will be in view at each step, and so how fast to go there.
  const speed = blend(
    centres.map(([cx, cy]) => {
      const inView = SUMMITS.some(
        (summit) =>
          Math.hypot(summit.x - cx, summit.y - cy) < reach &&
          roomAt(width / 2 + (summit.x - cx) / metresPerPixel, height / 2 - (summit.y - cy) / metresPerPixel, width, height, labels) > 15,
      );
      return [inView ? tour.slow : tour.fast] as [number];
    }),
    STAGE,
  ).map(([v]) => v);
  const reached = [0];
  for (let step = 1; step <= path.length; step++) {
    const [a, b] = [centres[step - 1], centres[step % path.length]];
    reached.push(reached[step - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]) / speed[step - 1]);
  }
  return { tour, key, centres, reached, loop: reached[path.length] };
}

/** How far round the route (in steps, with a fraction) the tour is at a time of its plan. */
function progressAt(plan: Plan, t: number): number {
  t = ((t % plan.loop) + plan.loop) % plan.loop;
  let low = 0;
  let high = plan.centres.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (plan.reached[middle] <= t) low = middle;
    else high = middle;
  }
  return low + (t - plan.reached[low]) / (plan.reached[low + 1] - plan.reached[low]);
}

/** The time in a plan at which the tour is a given way round the route. */
function timeAt(plan: Plan, progress: number): number {
  const step = Math.floor(progress);
  return plan.reached[step] + (progress - step) * (plan.reached[step + 1] - plan.reached[step]);
}

/** A value a given way round the route, from a list of one per step (a point, or a place on the page). */
function along(values: [number, number][], progress: number): [number, number] {
  const step = Math.floor(progress) % values.length;
  const [a, b] = [values[step], values[(step + 1) % values.length]];
  const share = progress - Math.floor(progress);
  return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
}

// The plan in use, and how far its clock runs ahead of the page's (set so that the tour starts at
// its first peak, and kept so that it carries on from where it is when a new page size calls for a new plan).
let plan: Plan | null = null;
let ahead = 0;

// When a new plan (the page was resized, say) puts the view somewhere else, the view glides
// there rather than jumping: this is how far it still has to go (metres), shrinking away.
let shift: [number, number] = [0, 0];
let lastTime = 0;

/**
 * The view of the map at a given time, for a page of the given size (CSS pixels). The tour's
 * point is held clear of `frame`; the plan counts a summit as seen if it is clear of `labels`.
 */
export function mapViewAt(time: number, width: number, height: number, frame: Obstacles, labels: Obstacles): MapView {
  const key = [width, height, frame.circle.radius, labels.circle.radius, ...labels.boxes.flatMap((b) => [b.x, b.y, b.width, b.height])]
    .map(Math.round)
    .join();
  const fade = Math.exp(-Math.max(0, time - lastTime) / 1.5);
  shift = [shift[0] * fade, shift[1] * fade];
  lastTime = time;
  const tour = tourFor(width, height);
  if (plan?.key !== key || plan.tour !== tour) {
    const next = planFor(tour, key, width, height, frame, labels);
    // Carry on from where the tour is - or, starting out or switching to the other tour, from its first peak.
    const going = plan?.tour === tour;
    const progress = going ? progressAt(plan!, time + ahead) : stepNear(tour.path, SUMMITS.find((summit) => summit.name === tour.start)!);
    if (plan && going) {
      const [was, now] = [along(plan.centres, progress), along(next.centres, progress)];
      shift = [shift[0] + was[0] - now[0], shift[1] + was[1] - now[1]];
    }
    ahead = timeAt(next, progress) - time;
    plan = next;
  }
  const [cx, cy] = along(plan.centres, progressAt(plan, time + ahead));
  let x = cx + shift[0];
  let y = cy + shift[1];
  const metresPerPixel = tour.across / Math.min(width, height);
  const angle = SWAY * Math.sin((2 * Math.PI * time) / 233);

  // Never go so far that the page would show past the map's edges.
  const reach = (Math.hypot(width, height) / 2) * metresPerPixel + 300;
  const roomX = Math.max(0, (TERRAIN.width * TERRAIN.texel) / 2 - reach);
  const roomY = Math.max(0, (TERRAIN.height * TERRAIN.texel) / 2 - reach);
  x = Math.max(-roomX, Math.min(roomX, x));
  y = Math.max(-roomY, Math.min(roomY, y));
  return { x, y, angle, metresPerPixel };
}

/** Where a point of the map (metres east and north of its middle) is on the page (CSS pixels). */
function onPage(view: MapView, x: number, y: number, width: number, height: number): [number, number] {
  const [dx, dy] = [x - view.x, y - view.y];
  const cos = Math.cos(view.angle);
  const sin = Math.sin(view.angle);
  // Undo the view's turn, then its scale; the page's y runs downwards.
  return [width / 2 + (cos * dx + sin * dy) / view.metresPerPixel, height / 2 - (-sin * dx + cos * dy) / view.metresPerPixel];
}

// --- Drawing the summits ------------------------------------------------------------------------

// Which side each summit's name is on. A name moves across only when the other side has clearly
// more room, so that it does not flick back and forth.
const sides = new Map<string, Side>();

/**
 * Mark the summits: a small cross, and the name and height in small type, each with a halo of
 * the paper's colour, as on a printed map, so that they stand clear of the dots and contour
 * lines beneath - most of all on the high ground, where the accent ink is printed. Marks fade
 * out near the obstacles (the ball and the text) and the page's edges.
 *
 * The canvas draws text with each letter snapped to the pixel grid, so text drawn afresh every
 * frame at a slowly changing position hops a pixel at a time and shimmers. Instead each mark is
 * drawn once into a small image of its own, and that image is placed at the exact position,
 * which moves smoothly.
 */
export function drawSummits(
  ctx: CanvasRenderingContext2D,
  view: MapView,
  width: number,
  height: number,
  ink: Colour,
  paper: Colour,
  show: number,
  avoid: Obstacles,
): void {
  if (show <= 0) return;
  for (const summit of SUMMITS) {
    const [x, y] = onPage(view, summit.x, summit.y, width, height);
    let side = sides.get(summit.name) ?? 'right';
    const other: Side = side === 'right' ? 'left' : 'right';
    if (roomOn(other, x, y, width, height, avoid, true) > roomOn(side, x, y, width, height, avoid, true) + 20) side = other;
    sides.set(summit.name, side);
    const alpha = show * smoothstep(0, 30, roomOn(side, x, y, width, height, avoid, true));
    if (alpha < 0.01) continue;
    const mark = markFor(summit, side, ink, paper, ctx.getTransform().a);
    ctx.globalAlpha = alpha;
    ctx.drawImage(mark.image, x - mark.originX, y - MARK_HALF_HEIGHT, mark.width, 2 * MARK_HALF_HEIGHT);
  }
  ctx.globalAlpha = 1;
}

// --- The marks, drawn once each -------------------------------------------------------------------

const MARK_FONT = '500 11.5px ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace';
const MARK_HALF_HEIGHT = 16; // CSS pixels above and below the summit
const MARK_MARGIN = 5; // CSS pixels between the summit and the near edge of its mark
const MARK_INK = 0.5; // how strongly the marks are printed (they are meant to be noticed, not read)...
const MARK_HALO = 0.75; // ...and how strongly their halos clear the ground beneath them
const HALO_WIDTH = 4; // CSS pixels across the halo's outline (half of it either side of the line)

interface Mark {
  image: HTMLCanvasElement;
  width: number; // CSS pixels
  originX: number; // where the summit is, across the mark (CSS pixels from its left)
}

let marks = new Map<string, Mark>();
let marksKey = '';

/** A summit's mark with its name on the given side, in the given inks, at the screen's pixel density: made the first time it is needed. */
function markFor(summit: Summit, side: Side, ink: Colour, paper: Colour, pixelRatio: number): Mark {
  // The marks are made again when the inks change (as one plate fades into the next) or the
  // pixel density does.
  const key = `${css(ink)} ${css(paper)} ${pixelRatio}`;
  if (key !== marksKey) {
    marks = new Map();
    marksKey = key;
  }
  let mark = marks.get(`${summit.name} ${side}`);
  if (!mark) {
    const name = summit.name.toUpperCase();
    const feet = `${summit.feet.toLocaleString('en-US')} FT`;
    const image = document.createElement('canvas');
    const draw = image.getContext('2d')!;
    draw.font = MARK_FONT;
    const textWidth = Math.max(draw.measureText(name).width, draw.measureText(feet).width);
    const width = Math.ceil(MARK_MARGIN + 8 + textWidth + HALO_WIDTH);
    const originX = side === 'right' ? MARK_MARGIN : width - MARK_MARGIN;
    image.width = Math.ceil(width * pixelRatio);
    image.height = Math.ceil(2 * MARK_HALF_HEIGHT * pixelRatio);
    draw.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); // (resizing the canvas reset its settings)
    draw.font = MARK_FONT;
    draw.textBaseline = 'middle';
    draw.textAlign = side === 'right' ? 'left' : 'right';
    draw.lineJoin = 'round';
    const [cx, cy] = [originX, MARK_HALF_HEIGHT];
    const textX = side === 'right' ? cx + 8 : cx - 8;
    const cross = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      c.moveTo(cx - 3, cy);
      c.lineTo(cx + 3, cy);
      c.moveTo(cx, cy - 3);
      c.lineTo(cx, cy + 3);
      c.stroke();
    };

    // First the halo, drawn whole on a canvas of its own and laid down at once, so that it is
    // no stronger where its parts overlap...
    const halo = document.createElement('canvas');
    [halo.width, halo.height] = [image.width, image.height];
    const under = halo.getContext('2d')!;
    under.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    under.font = MARK_FONT;
    under.textBaseline = 'middle';
    under.textAlign = draw.textAlign;
    under.lineJoin = 'round';
    under.strokeStyle = css(paper);
    under.lineWidth = HALO_WIDTH + 1;
    cross(under);
    under.lineWidth = HALO_WIDTH;
    under.strokeText(name, textX, cy - 6.5);
    under.strokeText(feet, textX, cy + 7.5);
    draw.globalAlpha = MARK_HALO;
    draw.drawImage(halo, 0, 0, width, 2 * MARK_HALF_HEIGHT);

    // ...then the mark itself.
    draw.globalAlpha = MARK_INK;
    draw.strokeStyle = draw.fillStyle = css(ink);
    draw.lineWidth = 1;
    cross(draw);
    draw.fillText(name, textX, cy - 6.5);
    draw.fillStyle = css(ink, 0.7);
    draw.fillText(feet, textX, cy + 7.5);
    mark = { image, width, originX };
    marks.set(`${summit.name} ${side}`, mark);
  }
  return mark;
}
