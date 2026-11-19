// The second scene: the ball as a globe, with a pin wherever a photograph was taken.
//
// The globe is drawn over the same lit ball as the graph (the backdrop draws the ball, and its
// land). Here we add faint lines of latitude and longitude, and the pins: each rises out of the
// surface on a short stem, with a small boxed preview of its photograph beside it while it
// faces us.

import { type Plate, type Colour, css } from './plates';
import { type View, onSphere, project } from './view';
import { type Vec3, type Mat3, smoothstep, transform } from './vec';

export interface Photo {
  place: string;
  year: string;
  lat: number; // degrees north
  lon: number; // degrees east
}

/** Placeholders, to be swapped for real photographs. */
export const PHOTOS: Photo[] = [
  { place: 'Reykjavík', year: '2025', lat: 64.1, lon: -21.9 },
  { place: 'Lisbon', year: '2024', lat: 38.7, lon: -9.1 },
  { place: 'Marrakesh', year: '2023', lat: 31.6, lon: -8.0 },
  { place: 'Cape Town', year: '2022', lat: -33.9, lon: 18.4 },
  { place: 'Istanbul', year: '2024', lat: 41.0, lon: 29.0 },
  { place: 'Kyoto', year: '2023', lat: 35.0, lon: 135.8 },
  { place: 'Hanoi', year: '2022', lat: 21.0, lon: 105.8 },
  { place: 'Queenstown', year: '2025', lat: -45.0, lon: 168.7 },
  { place: 'Vancouver', year: '2024', lat: 49.3, lon: -123.1 },
  { place: 'Mexico City', year: '2023', lat: 19.4, lon: -99.1 },
  { place: 'Cusco', year: '2022', lat: -13.5, lon: -72.0 },
];

/** The point of the globe at a latitude and longitude, in the globe's own frame (north is +y). */
export function onGlobe(lat: number, lon: number): Vec3 {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lon * Math.PI) / 180;
  return [Math.cos(phi) * Math.sin(lambda), Math.sin(phi), Math.cos(phi) * Math.cos(lambda)];
}

/** Where a preview box was drawn, so that it can later be clicked. */
export interface Preview {
  photo: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GlobeLayer {
  show: number; // 0..1: the globe fading in
  rise: Float32Array; // per photo, 0..1: how far its pin has risen
  frame: Mat3; // turns the globe's own frame into the sphere's: which way its north points
  previews: Preview[]; // the boxes drawn in the last frame
}

const PIN_HEIGHT = 0.12; // in sphere radii
const PREVIEW = { width: 46, height: 31, gap: 16 }; // CSS pixels, on a large screen (smaller with the ball on a small one)
const LEVELS = 12;
const TAU = Math.PI * 2;

// Lines of latitude every 30 degrees, and meridians every 30 degrees, each as points every 3 degrees.
const GRATICULE: Vec3[][] = [
  ...[-60, -30, 0, 30, 60].map((lat) => Array.from({ length: 121 }, (_, i) => onGlobe(lat, i * 3))),
  ...Array.from({ length: 12 }, (_, m) => Array.from({ length: 61 }, (_, i) => onGlobe(-90 + i * 3, m * 30))),
];

export function drawGlobe(ctx: CanvasRenderingContext2D, view: View, plate: Plate, globe: GlobeLayer, baseRadius: number): void {
  const place = (p: Vec3) => transform(globe.frame, p); // from the globe's frame to the sphere's
  ctx.lineCap = 'round';

  // The lines, faint, and only on the side facing us.
  const paths = Array.from({ length: LEVELS }, () => new Path2D());
  for (const line of GRATICULE) {
    const spots = line.map((p) => onSphere(view, place(p)));
    for (let i = 0; i + 1 < spots.length; i++) {
      const level = Math.round(smoothstep(-0.05, 0.4, (spots[i].facing + spots[i + 1].facing) / 2) * (LEVELS - 1));
      if (level === 0) continue;
      paths[level].moveTo(spots[i].x, spots[i].y);
      paths[level].lineTo(spots[i + 1].x, spots[i + 1].y);
    }
  }
  ctx.lineWidth = 1;
  paths.forEach((path, level) => {
    ctx.strokeStyle = css(plate.line, (0.16 * globe.show * level) / (LEVELS - 1));
    ctx.stroke(path);
  });

  // The pins, back to front.
  const pins = PHOTOS.map((photo, i) => {
    const base = place(onGlobe(photo.lat, photo.lon));
    return { i, base, at: onSphere(view, base) };
  })
    .filter((pin) => pin.at.facing > 0 && globe.rise[pin.i] > 0.01)
    .sort((a, b) => a.at.facing - b.at.facing);

  const fit = Math.min(1, baseRadius / 3.8); // previews shrink with the ball on a small screen (baseRadius tops out at 3.8)
  globe.previews = [];
  for (const { i, base, at } of pins) {
    const rise = globe.rise[i];
    const near = smoothstep(0, 0.35, at.facing);
    const lift = 1 + PIN_HEIGHT * rise;
    const [hx, hy] = project(view, [base[0] * lift, base[1] * lift, base[2] * lift]);

    // The stem, and the head.
    ctx.strokeStyle = css(plate.line, 0.7 * near);
    ctx.beginPath();
    ctx.moveTo(at.x, at.y);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    const radius = baseRadius * rise;
    ctx.beginPath();
    ctx.arc(hx, hy, radius + 1.6, 0, TAU);
    ctx.fillStyle = css(plate.inks[0], 0.9 * near);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(hx, hy, radius, 0, TAU);
    ctx.fillStyle = css(plate.accent, near);
    ctx.fill();

    // The preview: a small box out beyond the head, away from the middle of the globe, shown
    // only while the pin faces us squarely enough to have room for it.
    const show = rise * smoothstep(0.25, 0.55, at.facing);
    if (show < 0.02) continue;
    const away = Math.atan2(hy - view.cy, hx - view.cx);
    const grow = (0.75 + 0.25 * show) * fit;
    const width = PREVIEW.width * grow;
    const height = PREVIEW.height * grow;
    const cx = hx + Math.cos(away) * (PREVIEW.gap * fit + width / 2);
    const cy = hy + Math.sin(away) * (PREVIEW.gap * fit + height / 2);
    const box = { photo: i, x: cx - width / 2, y: cy - height / 2, width, height };
    drawPreview(ctx, plate, box, show, [hx, hy]);
    globe.previews.push(box);
  }
}

/** A placeholder preview: a little print in the accent ink, with a hairline frame and a leader to its pin. */
function drawPreview(ctx: CanvasRenderingContext2D, plate: Plate, box: Preview, show: number, pin: [number, number]): void {
  const { x, y, width, height } = box;
  const nearest: [number, number] = [Math.max(x, Math.min(x + width, pin[0])), Math.max(y, Math.min(y + height, pin[1]))];
  ctx.strokeStyle = css(plate.line, 0.35 * show);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pin[0], pin[1]);
  ctx.lineTo(nearest[0], nearest[1]);
  ctx.stroke();

  ctx.globalAlpha = show;
  ctx.fillStyle = css(plate.inks[1]);
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = dots(ctx, plate.accent);
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = css(plate.line, 0.55);
  ctx.strokeRect(x - 2.5, y - 2.5, width + 5, height + 5);
  ctx.globalAlpha = 1;
}

let dotCache: { key: string; pattern: CanvasPattern } | null = null;

/** A fine halftone of the given ink, fading from full on one side to nothing on the other. */
function dots(ctx: CanvasRenderingContext2D, ink: Colour): CanvasPattern {
  const pixelRatio = ctx.getTransform().a;
  const key = `${pixelRatio} ${css(ink)}`;
  if (dotCache?.key === key) return dotCache.pattern;
  const pitch = Math.round(3.5 * pixelRatio);
  const tile = document.createElement('canvas');
  tile.width = tile.height = pitch * 16;
  const tileCtx = tile.getContext('2d')!;
  tileCtx.fillStyle = css(ink);
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 16; col++) {
      const tone = 0.15 + 0.7 * ((col + row) / 30); // a diagonal ramp, as a stand-in for a picture
      tileCtx.beginPath();
      tileCtx.arc((col + 0.5) * pitch, (row + 0.5) * pitch, Math.sqrt(tone / Math.PI) * pitch, 0, TAU);
      tileCtx.fill();
    }
  }
  const pattern = ctx.createPattern(tile, 'repeat')!;
  pattern.setTransform(new DOMMatrix().scaleSelf(1 / pixelRatio));
  dotCache = { key, pattern };
  return pattern;
}
