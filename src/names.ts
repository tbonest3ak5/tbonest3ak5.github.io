// The index of places: every photograph's place by name, on a drum beside the globe.
//
// The drum is the globe's own turning, set in type. The names run round it from west to east,
// and it turns as the globe does, at the globe's own steady pace: one turn of the drum to one
// of the globe. The names of places facing us are bright; the rest, round the back, are faint,
// but all of them are there.
//
// It works the other way too. Pointing at a name stops the globe and turns it to bring that
// place to the front, with a ring round its pin and its photograph beside it (see main.ts);
// rolling the drum under the pointer rolls the world with it. Pressing a name opens its
// photograph.
//
// The places are far from evenly spread - six of them within a few degrees of Toronto, and
// none in the whole Pacific but Maui - while the names are a row apart all round the drum. So
// a place's name is not exactly in the middle of the drum as the place faces us; the drum is
// set so that, over all the places, it is as near to that as it can be.

import { type Plate, css, mix } from './plates';
import { PHOTOS } from './globe';
import { lerp, smoothstep } from './vec';

type Box = { x: number; y: number; width: number; height: number };

const COUNT = PHOTOS.length;
/** The photographs from west to east, and each one's place in that order. */
export const WEST_TO_EAST = PHOTOS.map((_, i) => i).sort((a, b) => PHOTOS[a].lon - PHOTOS[b].lon);
const ROW = new Array<number>(COUNT);
WEST_TO_EAST.forEach((photo, row) => (ROW[photo] = row));

const FACE = 1.3; // how far round the drum can be seen from its middle, in radians (short of a quarter turn)
/** The room the names want to the right of the globe, in CSS pixels, to be set at their full size. */
export const DRUM_ROOM = { wide: 236, narrow: 170 };
const FONT = (size: number) => `500 ${size}px ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace`;
const TAU = Math.PI * 2;

/** The shortest way round the drum from one row to another, in rows. */
export const roundDrum = (rows: number): number => ((((rows + COUNT / 2) % COUNT) + COUNT) % COUNT) - COUNT / 2;

// How far round the drum is set from the globe: whatever leaves the places' names, over all of
// them, nearest the middle of the drum as their places face us.
const turned = (lon: number) => (COUNT * lon) / 360;
let SET = 0;
{
  const off = (set: number) => PHOTOS.reduce((sum, photo, i) => sum + roundDrum(ROW[i] - turned(photo.lon) - set) ** 2, 0);
  for (let set = 0; set < COUNT; set += 0.05) if (off(set) < off(SET)) SET = set;
}

/** Which row of the drum is nearest us when the globe has the given longitude facing us (the rows go round: row COUNT is row 0). */
export const rowFacing = (lon: number): number => turned(lon) + SET;

/** A photograph's row on the drum. */
export const rowOf = (photo: number): number => ROW[photo];

/** The photograph whose row is nearest the middle of the drum. */
export const middleRow = (at: number): number => WEST_TO_EAST[((Math.round(at) % COUNT) + COUNT) % COUNT];

export interface Drum {
  show: number; // 0..1: fading in beside the globe
  at: number; // the row nearest us (rows go round)
  held: boolean; // whether the pointer has hold of it: then the globe follows the drum, not the drum the globe
  line: number; // 0..1: the ring round the chosen place's pin fading in
  rows: { photo: number; box: Box; seen: number }[]; // the names as last drawn, to be pointed at
  boxes: Box[]; // where it can be taken hold of, as last drawn (on the drum, the whole of it)
  pitch: number; // CSS pixels from one row to the next, in the middle
  // Laid out along a path instead (see drawNamesAlong): the path, and where each name's middle
  // is along it, in the drum's order, and the length of the whole loop of names (CSS pixels).
  path: NamePath | null;
  centres: number[];
  length: number;
}

export const newDrum = (): Drum => ({ show: 0, at: 0, held: false, line: 0, rows: [], boxes: [], pitch: 20, path: null, centres: [], length: 1 });

const widths = new Map<string, number[]>(); // each name's width, per font

// Type drawn straight onto the page is set on whole pixels, so a name moving slowly would go in
// little jumps, each name at its own moments. So each name is drawn once, onto a picture of its
// own, and the picture is what moves: by any fraction of a pixel, smoothly.
const pictures = new Map<string, HTMLCanvasElement>();
const PAD = 3; // CSS pixels of margin round a name in its picture
function picture(name: string, font: string, size: number, width: number, colour: string, pixelRatio: number): HTMLCanvasElement {
  const key = [name, font, colour, pixelRatio].join('|');
  let kept = pictures.get(key);
  if (!kept) {
    if (pictures.size > 6 * COUNT) pictures.clear(); // (the plate's colour, or the size of the page, has moved on)
    kept = document.createElement('canvas');
    kept.width = Math.ceil((width + 2 * PAD) * pixelRatio);
    kept.height = Math.ceil((size * 1.6 + 2 * PAD) * pixelRatio);
    const own = kept.getContext('2d')!;
    own.scale(pixelRatio, pixelRatio);
    own.font = font;
    own.letterSpacing = '0.06em';
    own.textBaseline = 'middle';
    own.fillStyle = colour;
    own.fillText(name, PAD, kept.height / pixelRatio / 2);
    pictures.set(key, kept);
  }
  return kept;
}

/**
 * Draw the drum: its right edge at `right`, its middle at height `y`, with `room` to its left
 * for the names (they shrink to fit). `facing` says how squarely a photograph's place faces us
 * (below 0: round the back). `chosen` is the photograph pointed at - by its name here, or by
 * its preview on the globe - or -1, and `pin` where its pin's head is on the page.
 */
export function drawDrum(
  ctx: CanvasRenderingContext2D,
  plate: Plate,
  drum: Drum,
  where: { right: number; y: number; radius: number; room: number; wide: boolean; mark: boolean },
  facing: (photo: number) => number,
  chosen: number,
  pin: { head: [number, number]; facing: number } | null,
  time: number,
): void {
  const { right, y: middle, radius } = where;
  const names = PHOTOS.map((photo) => photo.place.toUpperCase());
  ctx.save();
  ctx.letterSpacing = '0.06em';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1;

  // The type: as large as the longest name has room for.
  const measure = (font: string) => {
    let kept = widths.get(font);
    if (!kept) {
      ctx.font = font;
      kept = names.map((name) => ctx.measureText(name).width);
      widths.set(font, kept);
    }
    return kept;
  };
  const full = where.wide ? 12.5 : 10;
  const longest = Math.max(...measure(FONT(full)));
  const size = Math.max(8, Math.min(full, Math.floor(((full * (where.room - 22)) / longest) * 2) / 2));
  const font = FONT(size);
  const width = measure(font);
  ctx.font = font;
  const pixelRatio = ctx.getTransform().a;
  ctx.imageSmoothingQuality = 'high';
  drum.pitch = size * 1.8;
  const edge = right - 16; // where the names end; the scale runs down the right of them
  const reach = radius * Math.sin(FACE);

  // The scale: a hairline down the drum's side, fading out at its ends.
  const fade = ctx.createLinearGradient(0, middle - reach, 0, middle + reach);
  fade.addColorStop(0, css(plate.line, 0));
  fade.addColorStop(0.3, css(plate.line, 0.3 * drum.show));
  fade.addColorStop(0.7, css(plate.line, 0.3 * drum.show));
  fade.addColorStop(1, css(plate.line, 0));
  ctx.strokeStyle = fade;
  ctx.beginPath();
  ctx.moveTo(right + 0.5, middle - reach);
  ctx.lineTo(right + 0.5, middle + reach);
  ctx.stroke();
  // On a small screen, where the name in the middle is the place the globe is showing, a mark
  // points to it, like the index of a dial.
  if (where.mark) {
    ctx.fillStyle = css(plate.accent, 0.9 * drum.show);
    ctx.beginPath();
    ctx.moveTo(right + 4, middle);
    ctx.lineTo(right + 10, middle - 3.5);
    ctx.lineTo(right + 10, middle + 3.5);
    ctx.fill();
  }

  // The names, each where the drum's turning has carried it: closer together and flatter
  // towards the top and the bottom, where the drum curves away from us.
  drum.rows = [];
  for (let photo = 0; photo < COUNT; photo++) {
    const round = (roundDrum(ROW[photo] - drum.at) * drum.pitch) / radius; // how far round from the middle, in radians
    if (Math.abs(round) >= FACE) continue;
    const y = middle + radius * Math.sin(round);
    const flat = Math.cos(round);
    const seen = (1 - smoothstep(0.55, FACE, Math.abs(round))) * drum.show;
    const lit = smoothstep(0, 0.5, facing(photo));
    const isChosen = photo === chosen;
    // Its mark on the scale: longer for the places whose photographs show on the globe.
    ctx.strokeStyle = css(isChosen ? plate.accent : plate.line, (isChosen ? 1 : 0.2 + 0.4 * lit) * seen);
    ctx.beginPath();
    ctx.moveTo(right - (PHOTOS[photo].major ? 8 : 4), y);
    ctx.lineTo(right, y);
    ctx.stroke();
    const image = picture(names[photo], font, size, width[photo], css(isChosen ? plate.accent : plate.line), pixelRatio);
    const [w, h] = [image.width / pixelRatio, image.height / pixelRatio];
    ctx.globalAlpha = isChosen ? seen : lerp(0.26, 0.95, lit) * seen;
    ctx.drawImage(image, edge + PAD - w, y - (h * flat) / 2, w, h * flat);
    ctx.globalAlpha = 1;
    const half = (drum.pitch * flat) / 2;
    // (Anywhere along its row.)
    drum.rows.push({ photo, box: { x: edge - Math.max(...width) - 14, y: y - half, width: Math.max(...width) + 30, height: 2 * half }, seen });
  }
  drum.path = null;
  drum.boxes = [{ x: edge - Math.max(...width) - 14, y: middle - reach - 6, width: right + 14 - (edge - Math.max(...width) - 14), height: 2 * reach + 12 }];

  ringPin(ctx, plate, drum, chosen, pin, time);
  ctx.restore();
}

/** A ring round the chosen place's pin, slowly breathing. */
function ringPin(ctx: CanvasRenderingContext2D, plate: Plate, drum: Drum, chosen: number, pin: { head: [number, number]; facing: number } | null, time: number): void {
  if (chosen < 0 || !pin || pin.facing <= 0) return;
  ctx.lineWidth = 1;
  ctx.strokeStyle = css(plate.accent, 0.9 * drum.show * smoothstep(0, 0.2, pin.facing) * drum.line);
  ctx.beginPath();
  ctx.arc(pin.head[0], pin.head[1], 7 + 1.2 * Math.sin(time * 2.6), 0, TAU);
  ctx.stroke();
}

// --- On a small screen: the names along a path ---------------------------------------------------
// There the names run round a frame about the globe, like the news running round a ticker: close
// together, letter by letter, and rolled round it either way under a finger - west to east going
// anticlockwise, so that along the bottom it is left to right, as on the globe. The place in
// focus is in the middle of the bottom, under a mark. Each letter stands with its foot towards
// the frame's edge, so the names turn the (rounded) corners as a band would, and run upside down
// along the top. Not all the names fit round at once: they go in and come out at the middle of
// the top.
//
// (Or, to try out, they run in a straight strip under the globe instead, rolled from side to
// side: ?names=strip in the address.)

export type NamePath =
  | { kind: 'strip'; x: number; y: number; halfWidth: number } // the middle of the strip, and half its width
  | { kind: 'frame'; left: number; top: number; right: number; bottom: number }; // the names' middle lines; the focus is at the middle of the bottom
const GAP = 18; // CSS pixels between neighbouring names on the strip
const TICKER_GAP = 2; // letters' widths between neighbouring names round the frame (a faint dot in the middle)
const CORNER = 16; // the radius of the frame's corners, CSS pixels
const SEAM = 8; // how far either side of the middle of the top the names go in
const BAND = 13; // how far either side of the path a finger takes hold of it

/** How far along the loop of names (CSS pixels) a row of the drum is, rows with fractions included. */
function alongLoop(drum: Drum, at: number): number {
  const r = ((at % COUNT) + COUNT) % COUNT;
  const i = Math.floor(r);
  const next = i + 1 < COUNT ? drum.centres[i + 1] : drum.centres[0] + drum.length;
  return drum.centres[i] + (next - drum.centres[i]) * (r - i);
}

/** The row of the drum (with a fraction) at some distance along the loop of names. */
function rowAlong(drum: Drum, distance: number): number {
  let d = ((distance % drum.length) + drum.length) % drum.length;
  if (d < drum.centres[0]) d += drum.length;
  let i = COUNT - 1;
  while (i > 0 && drum.centres[i] > d) i--;
  const next = i + 1 < COUNT ? drum.centres[i + 1] : drum.centres[0] + drum.length;
  return i + (d - drum.centres[i]) / (next - drum.centres[i]);
}

/** Half the way round the frame: from the focus, at the middle of the bottom, to the middle of the top. */
function halfRound(path: NamePath & { kind: 'frame' }): number {
  const [w, h] = [path.right - path.left - 2 * CORNER, path.bottom - path.top - 2 * CORNER];
  return w + h + (Math.PI / 2) * CORNER;
}

/**
 * The point of the frame some distance round it from the focus (anticlockwise, for d > 0), and
 * the way along it there - the way the letters face.
 */
function roundFrame(path: NamePath & { kind: 'frame' }, d: number): { x: number; y: number; angle: number } {
  const { left, top, right, bottom } = path;
  const middle = (left + right) / 2;
  const [w, h] = [right - left - 2 * CORNER, bottom - top - 2 * CORNER];
  const arc = (Math.PI / 2) * CORNER;
  // Worked out for the right half; the left half is its mirror image.
  let q = Math.abs(d);
  let x: number, y: number, tx: number, ty: number;
  if (q < w / 2) [x, y, tx, ty] = [middle + q, bottom, 1, 0];
  else if ((q -= w / 2) < arc) {
    const phi = Math.PI / 2 - q / CORNER; // round the bottom right corner
    [x, y, tx, ty] = [right - CORNER + CORNER * Math.cos(phi), bottom - CORNER + CORNER * Math.sin(phi), Math.sin(phi), -Math.cos(phi)];
  } else if ((q -= arc) < h) [x, y, tx, ty] = [right, bottom - CORNER - q, 0, -1];
  else if ((q -= h) < arc) {
    const phi = -q / CORNER; // round the top right corner
    [x, y, tx, ty] = [right - CORNER + CORNER * Math.cos(phi), top + CORNER + CORNER * Math.sin(phi), Math.sin(phi), -Math.cos(phi)];
  } else [x, y, tx, ty] = [right - CORNER - (q - arc), top, -1, 0];
  if (d < 0) [x, ty] = [2 * middle - x, -ty];
  return { x, y, angle: Math.atan2(ty, tx) };
}

/**
 * Draw the names along a path (see NamePath), the drum's row `drum.at` at the focus. As drawDrum,
 * `facing` says how squarely each place faces us, and `chosen` is the place in focus, its pin at `pin`.
 */
export function drawNamesAlong(
  ctx: CanvasRenderingContext2D,
  plate: Plate,
  drum: Drum,
  path: NamePath,
  facing: (photo: number) => number,
  chosen: number,
  pin: { head: [number, number]; facing: number } | null,
  time: number,
): void {
  const names = PHOTOS.map((photo) => photo.place.toUpperCase());
  const size = 9;
  const font = FONT(size);
  ctx.save();
  ctx.font = font;
  ctx.letterSpacing = '0.06em';
  let width = widths.get(font);
  if (!width) {
    width = names.map((name) => ctx.measureText(name).width);
    widths.set(font, width);
  }
  const pixelRatio = ctx.getTransform().a;
  ctx.imageSmoothingQuality = 'high';
  const letter = width[0] / names[0].length; // (the type is monospaced: every letter is as wide)
  const frame = path.kind === 'frame';
  const gap = frame ? TICKER_GAP * letter : GAP;

  // Each name's middle along the loop of them, in the drum's order.
  let run = 0;
  drum.centres = WEST_TO_EAST.map((photo) => {
    const centre = run + width![photo] / 2;
    run += width![photo] + gap;
    return centre;
  });
  drum.length = run;
  drum.path = path;
  drum.pitch = run / COUNT;
  const here = alongLoop(drum, drum.at);
  const reach = frame ? halfRound(path) : path.halfWidth;

  drum.rows = [];
  for (let row = 0; row < COUNT; row++) {
    const photo = WEST_TO_EAST[row];
    let d = drum.centres[row] - here;
    d -= drum.length * Math.round(d / drum.length); // (the shorter way round the loop)
    const w = width[photo];
    if (Math.abs(d) - w / 2 > reach) continue;
    const lit = smoothstep(0, 0.5, facing(photo));
    const isChosen = photo === chosen;
    // (The one chosen in the accent, lifted a touch towards white so that it stands out more.)
    const ink = css(isChosen ? mix(plate.accent, [255, 255, 255], 0.15) : plate.line);
    const strength = (isChosen ? 1 : lerp(0.3, 0.95, lit)) * drum.show;

    if (!frame) {
      // Along the strip: the whole name at once, fading out towards the ends.
      const seen = (1 - smoothstep(reach - 70, reach - w / 2, Math.abs(d))) * drum.show;
      if (seen < 0.01) continue;
      const image = picture(names[photo], font, size, w, ink, pixelRatio);
      const [iw, ih] = [image.width / pixelRatio, image.height / pixelRatio];
      ctx.globalAlpha = (strength / drum.show) * seen;
      ctx.drawImage(image, path.x + d - iw / 2, path.y - ih / 2, iw, ih);
      drum.rows.push({ photo, box: { x: path.x + d - (w + gap) / 2, y: path.y - BAND, width: w + gap, height: 2 * BAND }, seen });
      continue;
    }

    // Round the frame: letter by letter, each going in at the middle of the top.
    const name = names[photo];
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    let seenMost = 0;
    for (let k = 0; k < name.length; k++) {
      const along = d - w / 2 + (k + 0.5) * letter;
      const seen = 1 - smoothstep(reach - SEAM - 14, reach - SEAM, Math.abs(along));
      if (seen < 0.01 || name[k] === ' ') continue;
      const at = roundFrame(path, along);
      const image = picture(name[k], font, size, letter, ink, pixelRatio);
      const [iw, ih] = [image.width / pixelRatio, image.height / pixelRatio];
      const [cos, sin] = [Math.cos(at.angle), Math.sin(at.angle)];
      ctx.setTransform(pixelRatio * cos, pixelRatio * sin, -pixelRatio * sin, pixelRatio * cos, pixelRatio * at.x, pixelRatio * at.y);
      ctx.globalAlpha = strength * seen;
      ctx.drawImage(image, -letter / 2 - PAD, -ih / 2, iw, ih);
      [minX, minY, maxX, maxY] = [Math.min(minX, at.x), Math.min(minY, at.y), Math.max(maxX, at.x), Math.max(maxY, at.y)];
      seenMost = Math.max(seenMost, seen);
    }
    // And a faint dot between it and the next.
    const dot = d + w / 2 + gap / 2;
    if (Math.abs(dot) < reach - SEAM - 6) {
      const at = roundFrame(path, dot);
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.globalAlpha = 0.35 * drum.show;
      ctx.fillStyle = css(plate.line);
      ctx.beginPath();
      ctx.arc(at.x, at.y, 1, 0, TAU);
      ctx.fill();
    }
    if (seenMost > 0) drum.rows.push({ photo, box: { x: minX - 8, y: minY - 8, width: maxX - minX + 16, height: maxY - minY + 16 }, seen: seenMost * drum.show });
  }
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.globalAlpha = 1;

  // The mark over the name in focus.
  const [fx, fy] = frame ? [(path.left + path.right) / 2, path.bottom] : [path.x, path.y];
  ctx.fillStyle = css(plate.accent, 0.9 * drum.show);
  ctx.beginPath();
  ctx.moveTo(fx, fy - 8);
  ctx.lineTo(fx - 3.5, fy - 14);
  ctx.lineTo(fx + 3.5, fy - 14);
  ctx.fill();

  // Where it can be taken hold of: along the strip, or each side of the frame.
  if (!frame) {
    drum.boxes = [{ x: path.x - path.halfWidth, y: path.y - BAND - 6, width: 2 * path.halfWidth, height: 2 * BAND + 6 }];
  } else {
    const { left, top, right, bottom } = path;
    drum.boxes = [
      { x: left - BAND, y: bottom - BAND, width: right - left + 2 * BAND, height: 2 * BAND },
      { x: right - BAND, y: top - BAND, width: 2 * BAND, height: bottom - top + 2 * BAND },
      { x: left - BAND, y: top - BAND, width: right - left + 2 * BAND, height: 2 * BAND },
      { x: left - BAND, y: top - BAND, width: 2 * BAND, height: bottom - top + 2 * BAND },
    ];
  }
  ringPin(ctx, plate, drum, chosen, pin, time);
  ctx.restore();
}

/**
 * Roll the names under a finger that has moved by (dx, dy) to (x, y): on the drum, up and down;
 * along a path, along the edge the finger is on, so that the names stay under it.
 */
export function rollDrum(drum: Drum, x: number, y: number, dx: number, dy: number): void {
  const path = drum.path;
  if (!path) {
    drum.at -= dy / drum.pitch;
    return;
  }
  let moved = dx;
  if (path.kind === 'frame') {
    // Along the edge nearest the finger, in the direction further along the names goes there.
    const distances = [Math.abs(y - path.bottom), Math.abs(x - path.right), Math.abs(y - path.top), Math.abs(x - path.left)];
    const edge = distances.indexOf(Math.min(...distances));
    moved = [dx, -dy, -dx, dy][edge];
  }
  drum.at = rowAlong(drum, alongLoop(drum, drum.at) - moved);
}

/** The photograph whose name is at a point of the page, if any. */
export function nameAt(drum: Drum, x: number, y: number): number | null {
  if (drum.show < 0.5 || !inDrum(drum, x, y)) return null;
  // (Not a name so far round that it has all but faded away.)
  for (const { photo, box, seen } of drum.rows) {
    if (seen > 0.3 && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) return photo;
  }
  return null;
}

/** Whether a point of the page is on the drum (or the names along their path). */
export function inDrum(drum: Drum, x: number, y: number): boolean {
  return drum.show >= 0.5 && drum.boxes.some((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height);
}
