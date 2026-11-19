// The map behind everything: the tour the view takes over it, and its summits.
//
// The view follows a planned loop over the main peaks of the White Mountains, as if flying from
// summit to summit: down the Presidential Range, over the Willey Range to Carrigain, across the
// Bonds to Franconia Ridge, back by Garfield, the Twins and Hale, round the northern
// Presidentials and the Carters, and home to Washington. It slows over each peak and moves on
// between them. The peak it is passing over is held where the page is clearest - away from the
// ball, the text and the edges - so there is always a summit or two to see. The summits are
// marked faintly, with their names and heights, as a map would mark them: something to notice,
// not to read.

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

const ACROSS = 7000; // metres of ground across the shorter side of the page
// The stops, close enough together (mostly a few kilometres) that some summit is always near.
const ROUTE = [
  'Mt Washington', 'Mt Monroe', 'Mt Eisenhower', 'Mt Pierce', 'Mt Tom', 'Mt Field', 'Mt Willey',
  'Mt Carrigain', 'Mt Hancock', 'Bondcliff', 'Mt Bond', 'Mt Flume', 'Mt Liberty', 'Mt Lincoln',
  'Mt Lafayette', 'Mt Garfield', 'Galehead Mtn', 'South Twin', 'North Twin', 'Mt Hale',
  'Mt Jefferson', 'Mt Adams', 'Mt Madison', 'Carter Dome', 'Wildcat A',
];
const PAUSE = 9; // seconds each leg of the tour takes, at the least...
const PACE = 1.6; // ...plus this many for each kilometre of it (so the long legs go by faster)
const SWAY = 0.1; // radians the view turns either way as it goes
const LABEL_ROOM = 120; // CSS pixels a summit's name takes to its right

const stops: Summit[] = ROUTE.map((name) => SUMMITS.find((summit) => summit.name === name)!);
const legs = stops.map((stop, i) => {
  const next = stops[(i + 1) % stops.length];
  return PAUSE + (PACE * Math.hypot(next.x - stop.x, next.y - stop.y)) / 1000;
});
const loop = legs.reduce((sum, leg) => sum + leg, 0);

/**
 * Where the tour is at a given time (metres east and north of the map's middle): on a smooth
 * curve through the stops (a Catmull-Rom spline), slowing to a near stop at each.
 */
function tourAt(time: number): [number, number] {
  let t = time % loop;
  let leg = 0;
  while (t > legs[leg]) t -= legs[leg++];
  const s = t / legs[leg];
  // Ease in and out twice over ("smootherstep" of itself): the view holds over each summit and
  // glides on to the next.
  const smoother = (x: number) => x * x * x * (x * (6 * x - 15) + 10);
  const u = smoother(smoother(s));
  const at = (k: number) => stops[(leg + k + stops.length) % stops.length];
  const [a, b, c, d] = [at(-1), at(0), at(1), at(2)];
  const spline = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
  return [spline(a.x, b.x, c.x, d.x), spline(a.y, b.y, c.y, d.y)];
}

/**
 * How much room a summit's mark has at a point of the page (CSS pixels): how far its cross and
 * name (which runs to the right) are from the nearest obstacle or edge. Negative if they overlap one.
 */
function roomAt(x: number, y: number, width: number, height: number, avoid: Obstacles): number {
  const [left, right, top, bottom] = [x - 6, x + LABEL_ROOM, y - 12, y + 12];
  let room = Math.min(left, top, width - right, height - bottom);
  room = Math.min(room, Math.hypot(x - avoid.circle.x, y - avoid.circle.y) - avoid.circle.radius);
  for (const box of avoid.boxes) {
    room = Math.min(room, Math.max(box.x - right, left - box.x - box.width, box.y - bottom, top - box.y - box.height));
  }
  return room;
}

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

// Where on the page the tour's current point is held. It glides to a new place when the page's
// layout changes (as the drawing opens out, say) rather than jumping.
let focus: [number, number] | null = null;
let lastTime = 0;

/** The view of the map at a given time, for a page of the given size (CSS pixels), keeping clear of `avoid`. */
export function mapViewAt(time: number, width: number, height: number, avoid: Obstacles): MapView {
  const target = clearestSpot(width, height, avoid);
  const glide = focus ? 1 - Math.exp(-Math.max(0, time - lastTime) / 1.5) : 1;
  focus = [focus ? focus[0] + (target[0] - focus[0]) * glide : target[0], focus ? focus[1] + (target[1] - focus[1]) * glide : target[1]];
  lastTime = time;

  const metresPerPixel = ACROSS / Math.min(width, height);
  const angle = SWAY * Math.sin((2 * Math.PI * time) / 233);
  const [px, py] = tourAt(time);

  // Place the map so that the tour's point is at the focus: work out where the middle of the
  // page falls on the map.
  const u = (focus[0] - width / 2) * metresPerPixel;
  const v = (height / 2 - focus[1]) * metresPerPixel;
  let x = px - (Math.cos(angle) * u - Math.sin(angle) * v);
  let y = py - (Math.sin(angle) * u + Math.cos(angle) * v);

  // ...but never so far that the page would show past the map's edges.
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

/**
 * Mark the summits: a small cross, and the name and height in small type. Marks fade out near
 * the obstacles (the ball and the text) and the page's edges.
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
  show: number,
  avoid: Obstacles,
): void {
  if (show <= 0) return;
  for (const summit of SUMMITS) {
    const [x, y] = onPage(view, summit.x, summit.y, width, height);
    const alpha = 0.45 * show * smoothstep(0, 30, roomAt(x, y, width, height, avoid));
    if (alpha < 0.01) continue;
    const mark = markFor(summit, ink, ctx.getTransform().a);
    ctx.globalAlpha = alpha;
    ctx.drawImage(mark.image, x - MARK_ORIGIN[0], y - MARK_ORIGIN[1], mark.width, MARK_HEIGHT);
  }
  ctx.globalAlpha = 1;
}

// --- The marks, drawn once each -------------------------------------------------------------------

const MARK_FONT = '500 9px ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace';
const MARK_HEIGHT = 24; // CSS pixels
const MARK_ORIGIN = [5, 12]; // where the summit itself is within a mark (CSS pixels from its top left)

let marks = new Map<string, { image: HTMLCanvasElement; width: number }>();
let marksKey = '';

/** A summit's mark, in the given ink, at the screen's pixel density: made the first time it is needed. */
function markFor(summit: Summit, ink: Colour, pixelRatio: number): { image: HTMLCanvasElement; width: number } {
  // The marks are made again when the ink changes (as one plate fades into the next) or the
  // pixel density does.
  const key = `${css(ink)} ${pixelRatio}`;
  if (key !== marksKey) {
    marks = new Map();
    marksKey = key;
  }
  let mark = marks.get(summit.name);
  if (!mark) {
    const name = summit.name.toUpperCase();
    const feet = `${summit.feet.toLocaleString('en-US')} FT`;
    const image = document.createElement('canvas');
    const draw = image.getContext('2d')!;
    draw.font = MARK_FONT;
    const width = Math.ceil(MARK_ORIGIN[0] + 7 + Math.max(draw.measureText(name).width, draw.measureText(feet).width) + 2);
    image.width = Math.ceil(width * pixelRatio);
    image.height = Math.ceil(MARK_HEIGHT * pixelRatio);
    draw.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); // (resizing the canvas reset its settings)
    draw.font = MARK_FONT;
    draw.textBaseline = 'middle';
    draw.strokeStyle = draw.fillStyle = css(ink);
    draw.lineWidth = 1;
    const [cx, cy] = MARK_ORIGIN;
    draw.beginPath();
    draw.moveTo(cx - 3, cy);
    draw.lineTo(cx + 3, cy);
    draw.moveTo(cx, cy - 3);
    draw.lineTo(cx, cy + 3);
    draw.stroke();
    draw.fillText(name, cx + 7, cy - 5);
    draw.fillStyle = css(ink, 0.7);
    draw.fillText(feet, cx + 7, cy + 6);
    mark = { image, width };
    marks.set(summit.name, mark);
  }
  return mark;
}
