// The index of places: every photograph's place by name, on a drum beside the globe.
//
// The drum is the globe's own turning, set in type. The names run round it from west to east,
// and it turns as the globe does: a place's name comes over the top as the place comes round
// the globe's edge, is nearest us while the place is, and goes under as it leaves. The names of
// places facing us are bright; the rest, round the back, are faint, but all of them are there.
//
// It works the other way too. Pointing at a name stops the globe and turns it to bring that
// place to the front, with a line drawn from the name to its pin, and its photograph by the pin
// (see main.ts); rolling the drum under the pointer rolls the world with it. Pressing a name
// opens its photograph.
//
// The places are far from evenly spread - six of them within a few degrees of Toronto, and
// none in the whole Pacific but Maui - so the drum does not turn at the globe's steady pace: it
// turns by a name for every place that passes, each place's passing spread over a good part of
// a turn, so that a crowd's names go by at a pace that can be read.

import { type Plate, css } from './plates';
import { PHOTOS } from './globe';
import { lerp, smoothstep } from './vec';

const COUNT = PHOTOS.length;
/** The photographs from west to east, and each one's place in that order. */
export const WEST_TO_EAST = PHOTOS.map((_, i) => i).sort((a, b) => PHOTOS[a].lon - PHOTOS[b].lon);
const ROW = new Array<number>(COUNT);
WEST_TO_EAST.forEach((photo, row) => (ROW[photo] = row));

const SPREAD = 120; // degrees of turning, either side of a place, over which the drum turns by its row
const FACE = 1.3; // how far round the drum can be seen from its middle, in radians (short of a quarter turn)
/** The room the names want to the right of the globe, in CSS pixels, to be set at their full size. */
export const DRUM_ROOM = { wide: 236, narrow: 170 };
const FONT = (size: number) => `500 ${size}px ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace`;
const TAU = Math.PI * 2;

/** Which row of the drum is nearest us when the globe has the given longitude facing us (the rows go round: row COUNT is row 0). */
export function rowFacing(lon: number): number {
  let rows = 0;
  // (Each place counts once for every turn of the globe: the turn before, this one, and the next.)
  for (const photo of PHOTOS) for (const turn of [-360, 0, 360]) rows += smoothstep(-SPREAD, SPREAD, lon - photo.lon - turn);
  return rows - 0.5;
}

/** The shortest way round the drum from one row to another, in rows. */
export const roundDrum = (rows: number): number => ((((rows + COUNT / 2) % COUNT) + COUNT) % COUNT) - COUNT / 2;

/** The photograph whose row is nearest the middle of the drum. */
export const middleRow = (at: number): number => WEST_TO_EAST[((Math.round(at) % COUNT) + COUNT) % COUNT];

export interface Drum {
  show: number; // 0..1: fading in beside the globe
  at: number; // the row nearest us (rows go round)
  held: boolean; // whether the pointer has hold of it: then the globe follows the drum, not the drum the globe
  line: number; // 0..1: how far the line to the chosen place's pin has been drawn
  rows: { photo: number; y: number; half: number; left: number; seen: number }[]; // the names as last drawn, to be pointed at
  box: { x: number; y: number; width: number; height: number } | null; // the whole of it, as last drawn
  pitch: number; // CSS pixels from one row to the next, in the middle
}

export const newDrum = (): Drum => ({ show: 0, at: 0, held: false, line: 0, rows: [], box: null, pitch: 20 });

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
 * (below 0: round the back). `chosen` is the photograph pointed at, or -1, and `pin` where its
 * pin's head is on the page, if it is in sight.
 */
export function drawDrum(
  ctx: CanvasRenderingContext2D,
  plate: Plate,
  drum: Drum,
  where: { right: number; y: number; radius: number; room: number; wide: boolean },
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

  // The scale: a hairline down the drum's side, fading out at its ends, with a mark at the
  // middle - the row nearest us - like the index of a dial.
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
  ctx.fillStyle = css(plate.accent, 0.9 * drum.show);
  ctx.beginPath();
  ctx.moveTo(right + 4, middle);
  ctx.lineTo(right + 10, middle - 3.5);
  ctx.lineTo(right + 10, middle + 3.5);
  ctx.fill();

  // The names, each where the drum's turning has carried it: closer together and flatter
  // towards the top and the bottom, where the drum curves away from us.
  drum.rows = [];
  let chosenRow: { y: number; left: number; seen: number } | null = null;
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
    ctx.save();
    ctx.translate(0, y);
    ctx.scale(1, flat);
    let left = edge - width[photo];
    if (isChosen && PHOTOS[photo].year) {
      // (The chosen place's year goes before its name.)
      ctx.fillStyle = css(plate.line, 0.6 * seen);
      ctx.fillText(PHOTOS[photo].year!, left - 12, 0);
      left -= 12 + ctx.measureText(PHOTOS[photo].year!).width;
    }
    ctx.restore();
    drum.rows.push({ photo, y, half: (drum.pitch * flat) / 2, left: edge - width[photo], seen });
    if (isChosen) chosenRow = { y, left, seen };
  }
  drum.box = { x: edge - Math.max(...width) - 14, y: middle - reach - 6, width: right + 14 - (edge - Math.max(...width) - 14), height: 2 * reach + 12 };

  // The line from the chosen name to its pin: out level from the name, then straight to the
  // pin, drawn from the name's end; and a ring round the pin, slowly breathing.
  if (chosenRow && pin && pin.facing > 0) {
    const strength = chosenRow.seen * smoothstep(0, 0.2, pin.facing);
    const start: [number, number] = [chosenRow.left - 9, chosenRow.y];
    const ring = 7 + 1.2 * Math.sin(time * 2.6);
    const [dx, dy] = [pin.head[0] - (start[0] - 16), pin.head[1] - start[1]];
    const slope = Math.hypot(dx, dy);
    const stop = Math.max(0, slope - ring); // (the line stops at the ring)
    const length = 16 + stop;
    ctx.strokeStyle = css(plate.accent, 0.85 * strength);
    ctx.setLineDash([length * drum.line, length]);
    ctx.beginPath();
    ctx.moveTo(start[0], start[1]);
    ctx.lineTo(start[0] - 16, start[1]);
    if (slope > 1e-6) ctx.lineTo(start[0] - 16 + (dx * stop) / slope, start[1] + (dy * stop) / slope);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = css(plate.accent, 0.9 * strength * smoothstep(0.8, 1, drum.line));
    ctx.beginPath();
    ctx.arc(pin.head[0], pin.head[1], ring, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/** The photograph whose name is at a point of the page, if any. */
export function nameAt(drum: Drum, x: number, y: number): number | null {
  if (drum.show < 0.5 || !inDrum(drum, x, y)) return null;
  // (Anywhere along its row; but not a name so far round the drum that it has all but faded away.)
  for (const row of drum.rows) if (row.seen > 0.3 && Math.abs(y - row.y) <= row.half) return row.photo;
  return null;
}

/** Whether a point of the page is on the drum. */
export function inDrum(drum: Drum, x: number, y: number): boolean {
  const box = drum.box;
  return drum.show >= 0.5 && box !== null && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}
