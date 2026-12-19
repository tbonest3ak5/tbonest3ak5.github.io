// The photographs: the ball as a globe, with a pin wherever a photograph was taken, and below it
// the same globe zoomed in to a map of one region.
//
// The globe is drawn over the same lit ball as the graph (the backdrop draws the ball, and its
// land). Here we add faint lines of latitude and longitude, and the pins: each rises out of the
// surface on a short stem.
//
// On the turning globe every photograph has a pin, but only the major places have previews, each
// just beyond its pin, on the side away from the middle of the globe: always in the same place
// beside its pin, so nothing jostles as the globe turns. On a small screen there is no room for
// them: the globe holds still with one place towards us (see main.ts), and only that place has a
// preview, always in the same spot beside the globe (see GlobeLayer.featured).
//
// The map is the globe turned to face the region, north up, and zoomed in until the region
// fills the stage, showing through a window that opens from the globe's round outline into a
// rectangular plate. There every photograph of the region has its pin. The map holds still, so
// its previews are laid out once, fanned out where the pins crowd, and then stay put.

import { type Plate, type Colour, css, mix } from './plates';
import { type View, CENTRE_ZOOM, onSphere, project } from './view';
import type { Window } from './backdrop';
import { type Vec3, type Mat3, cross, ease, lerp, smoothstep, transform, normalize } from './vec';

export type Region = 'america';

export interface Photo {
  file: string; // in public/photos: <file>.webp, <file>-1200.webp and <file>-thumb.webp (see scripts/photos.py)
  place: string;
  year?: string; // when it was taken, from the camera, where known
  lat: number; // degrees north
  lon: number; // degrees east
  major?: boolean; // shown with its preview on the turning globe (every photograph has a pin there)
  region?: Region; // pinned, with its preview, on that region's map
}

/** Where each photograph was taken, west to east within each part of the world. */
export const PHOTOS: Photo[] = [
  // North America
  { file: 'maui-1', place: 'Maui', year: '2026', lat: 20.8, lon: -156.3, major: true },
  { file: 'vancouver-1', place: 'Vancouver', year: '2026', lat: 49.28, lon: -123.12, region: 'america' },
  { file: 'seattle-1', place: 'Seattle', year: '2026', lat: 47.61, lon: -122.33, major: true, region: 'america' },
  { file: 'sf-1', place: 'San Francisco', year: '2025', lat: 37.77, lon: -122.42, major: true, region: 'america' },
  { file: 'calgary-1', place: 'Calgary', year: '2023', lat: 51.05, lon: -114.07, region: 'america' },
  { file: 'boulder-1', place: 'Boulder', year: '2026', lat: 40.01, lon: -105.27, major: true, region: 'america' },
  { file: 'minneapolis-1', place: 'Minneapolis', year: '2026', lat: 44.98, lon: -93.27, region: 'america' },
  { file: 'chicago-1', place: 'Chicago', year: '2026', lat: 41.88, lon: -87.63, major: true, region: 'america' },
  { file: 'toronto-1', place: 'Toronto', year: '2023', lat: 43.65, lon: -79.38, region: 'america' },
  { file: 'buffalo-1', place: 'Buffalo', year: '2026', lat: 42.94, lon: -78.85, region: 'america' },
  { file: 'algonquin-1', place: 'Algonquin Park', year: '2025', lat: 45.58, lon: -78.36, region: 'america' },
  { file: 'letchworth-1', place: 'Letchworth State Park', year: '2023', lat: 42.58, lon: -78.05, region: 'america' },
  { file: 'beacon-1', place: 'Mt. Beacon', year: '2026', lat: 41.48, lon: -73.94, region: 'america' },
  { file: 'whiteface-1', place: 'Whiteface Mtn', year: '2026', lat: 44.37, lon: -73.91, region: 'america' },
  { file: 'montreal-1', place: 'Montréal', year: '2023', lat: 45.5, lon: -73.57, major: true, region: 'america' },
  { file: 'huntington-1', place: 'Huntington Ravine', year: '2026', lat: 44.28, lon: -71.29, region: 'america' },
  { file: 'quebec-1', place: 'Québec City', year: '2021', lat: 46.81, lon: -71.21, region: 'america' },
  { file: 'acadia-1', place: 'Acadia', year: '2025', lat: 44.34, lon: -68.27, region: 'america' },
  { file: 'bonaventure-1', place: 'Île Bonaventure', year: '2022', lat: 48.5, lon: -64.16, region: 'america' },
  // South America
  { file: 'lima-1', place: 'Lima', year: '2017', lat: -12.05, lon: -77.04 },
  { file: 'cusco-1', place: 'Cusco', year: '2017', lat: -13.53, lon: -71.97, major: true },
  // Europe and the Middle East
  { file: 'granada-1', place: 'Granada', year: '2023', lat: 37.18, lon: -3.6, major: true },
  { file: 'london-1', place: 'London', year: '2026', lat: 51.51, lon: -0.13, major: true },
  { file: 'rome-1', place: 'Rome', year: '2026', lat: 41.9, lon: 12.5 },
  { file: 'gran_sasso-1', place: 'Gran Sasso', year: '2026', lat: 42.47, lon: 13.57, major: true },
  { file: 'istanbul-1', place: 'Istanbul', year: '2023', lat: 41.01, lon: 28.98, major: true },
  { file: 'demre-1', place: 'Demre', year: '2023', lat: 36.25, lon: 29.98 },
  { file: 'erbil-1', place: 'Erbil', year: '2023', lat: 36.19, lon: 44.01, major: true },
  // Asia
  { file: 'samarkand-1', place: 'Samarkand', year: '2025', lat: 39.65, lon: 66.96, major: true },
  { file: 'tashkent-1', place: 'Tashkent', year: '2025', lat: 41.3, lon: 69.24 },
  { file: 'assy-1', place: 'Assy Plateau', year: '2025', lat: 43.23, lon: 77.91 },
  { file: 'sayram-1', place: 'Sayram Lake', year: '2025', lat: 44.6, lon: 81.2, major: true },
  { file: 'guilin-1', place: 'Guilin', year: '2018', lat: 25.27, lon: 110.29, major: true },
  { file: 'beijing-1', place: 'Beijing', year: '2023', lat: 39.9, lon: 116.4, major: true },
  { file: 'chengde-1', place: 'Chengde', year: '2023', lat: 40.97, lon: 117.94 },
];

export const REGION_TITLES: Record<Region, string> = { america: 'North America' };

/** The point of the globe at a latitude and longitude, in the globe's own frame (north is +y). */
export function onGlobe(lat: number, lon: number): Vec3 {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lon * Math.PI) / 180;
  return [Math.cos(phi) * Math.sin(lambda), Math.sin(phi), Math.cos(phi) * Math.cos(lambda)];
}

/** The turn from the globe's frame to the world that brings a place straight towards us, with north up. */
export function facingPlace(lat: number, lon: number): Mat3 {
  const towardsUs = onGlobe(lat, lon);
  const north: Vec3 = [0, 1, 0];
  const lift = north[1] * towardsUs[1];
  const up = normalize([-lift * towardsUs[0], 1 - lift * towardsUs[1], -lift * towardsUs[2]]);
  const right = cross(up, towardsUs);
  return [...right, ...up, ...towardsUs];
}

/**
 * How far the map's lens may be dragged (the place at its middle): over the region's
 * photographs, and no further than the sharp picture of the region reaches (see backdrop.ts).
 */
export const LENS_BOUNDS: Record<Region, { west: number; east: number; south: number; north: number }> = {
  america: { west: -123, east: -64, south: 36, north: 51 },
};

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
  rise: Float32Array; // per photo, 0..1: how far its pin has risen (0 where it has no pin just now)
  frame: Mat3; // turns the globe's own frame into the sphere's: which way its north points
  previews: Preview[]; // the boxes drawn in the last frame
  region: Region; // the region whose map we zoom into
  map: number; // 0..1: how far zoomed into it, eased
  mapPreviews: number; // 0..1: the map's previews fading in once it has arrived
  lens: { lat: number; lon: number }; // the place at the middle of the map, which can be dragged about
  mapLayout: { key: string; offsets: Map<number, [number, number]> } | null; // where each preview goes from its pin's head, once worked out
  hover: number; // the photograph whose preview the pointer is over (or that was tapped), or -1
  named: number; // the photograph chosen by its name (see names.ts), or -1: its preview grows to the left of its pin
  grow: Float32Array; // per photo, 0..1: how far its preview has grown, from being hovered over
  // On a small screen, the one preview: the photograph of the place the globe has stopped at (or
  // -1), fading in (0..1), always in the same place off the globe, with a hairline to its pin.
  // While this is set, no other previews show on the turning globe.
  featured: { photo: number; show: number; slot: { x: number; y: number; width: number; height: number } } | null;
}

/** The layer's state for the given number of photos, before the globe first shows. */
export function globeLayer(count: number, frame: Mat3): GlobeLayer {
  return {
    show: 0,
    rise: new Float32Array(count),
    frame,
    previews: [],
    region: 'america',
    map: 0,
    mapPreviews: 0,
    lens: { lat: 44.5, lon: -76 }, // (the map opens where the photographs are thickest)
    mapLayout: null,
    hover: -1,
    named: -1,
    grow: new Float32Array(count),
    featured: null,
  };
}

const PIN_HEIGHT = 0.12; // in sphere radii, on the globe...
const MAP_PIN_HEIGHT = 0.035; // ...and on the map, where the zoom would make that a long stem, leaning well over towards the edges

/** How much the previews shrink with the ball on a small screen (baseRadius tops out at 3.8). */
export const previewFit = (baseRadius: number): number => Math.min(1, baseRadius / 3.8);
const PREVIEW = { width: 96, height: 64, gap: 14 }; // CSS pixels, on a large screen (smaller with the ball on a small one)
const MAP_PREVIEW = { width: 90, height: 60 }; // likewise, on the map: to sit right beside its pin
const ENLARGED = { width: 216, height: 144 }; // a preview hovered over, on the globe or the map
const LEVELS = 12;
const TAU = Math.PI * 2;
const TITLE_FONT = '500 11.5px ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace';

// A pin takes the colour of the light where it stands: warm sunlight on the day side of the
// globe, pale moonlight on the night side, and between the two across the dusk.
const DAY: Colour = [255, 206, 138];
const NIGHT: Colour = [146, 170, 255];
const SHADES = 8; // steps between them, so that each preview's halftone can be made once and kept

// Lines of latitude and meridians every 30 degrees, each as points every 3 degrees; and, on the
// map, every 10 degrees as well.
const line = (lat: number | null, lon: number | null, steps: number): Vec3[] =>
  Array.from({ length: steps + 1 }, (_, i) =>
    lat === null ? onGlobe(-90 + (180 * i) / steps, lon!) : onGlobe(lat, (360 * i) / steps),
  );
const GRATICULE: Vec3[][] = [
  ...[-60, -30, 0, 30, 60].map((lat) => line(lat, null, 120)),
  ...Array.from({ length: 12 }, (_, m) => line(null, m * 30, 60)),
];
const FINE_GRATICULE: Vec3[][] = [
  ...[-80, -70, -50, -40, -20, -10, 10, 20, 40, 50, 70, 80].map((lat) => line(lat, null, 180)),
  ...Array.from({ length: 36 }, (_, m) => m * 10).filter((lon) => lon % 30 !== 0).map((lon) => line(null, lon, 90)),
];

/** Where a photograph's pin has its head on the page, and how squarely its place faces us (not at all, below 0). */
export function pinHead(view: View, globe: GlobeLayer, photo: number): { head: [number, number]; facing: number } {
  const base = transform(globe.frame, onGlobe(PHOTOS[photo].lat, PHOTOS[photo].lon));
  const lift = 1 + lerp(PIN_HEIGHT, MAP_PIN_HEIGHT, globe.map) * globe.rise[photo];
  return { head: project(view, [base[0] * lift, base[1] * lift, base[2] * lift]), facing: onSphere(view, base).facing };
}

export function drawGlobe(
  ctx: CanvasRenderingContext2D,
  view: View,
  plate: Plate,
  globe: GlobeLayer,
  baseRadius: number,
  light: [number, number],
  window: Window | null,
): void {
  const place = (p: Vec3) => transform(globe.frame, p); // from the globe's frame to the sphere's
  // The globe's sun, as the backdrop lights the photograph (see globeSun there), in the world.
  const sun = normalize([1.8 * light[0], 1.8 * light[1], 0.45]);
  ctx.save();
  if (window) {
    ctx.beginPath();
    ctx.roundRect(window.x - window.halfWidth, window.y - window.halfHeight, 2 * window.halfWidth, 2 * window.halfHeight, window.corner);
    ctx.clip();
  }
  ctx.lineCap = 'round';

  // The lines, faint, and only on the side facing us.
  const strokeLines = (lines: Vec3[][], strength: number) => {
    const paths = Array.from({ length: LEVELS }, () => new Path2D());
    for (const points of lines) {
      const spots = points.map((p) => onSphere(view, place(p)));
      for (let i = 0; i + 1 < spots.length; i++) {
        const level = Math.round(smoothstep(-0.05, 0.4, (spots[i].facing + spots[i + 1].facing) / 2) * (LEVELS - 1));
        if (level === 0) continue;
        paths[level].moveTo(spots[i].x, spots[i].y);
        paths[level].lineTo(spots[i + 1].x, spots[i + 1].y);
      }
    }
    ctx.lineWidth = 1;
    paths.forEach((path, level) => {
      ctx.strokeStyle = css(plate.line, (strength * globe.show * level) / (LEVELS - 1));
      ctx.stroke(path);
    });
  };
  strokeLines(GRATICULE, 0.16);
  if (globe.map > 0.01) strokeLines(FINE_GRATICULE, 0.1 * globe.map);

  // The pins, back to front.
  const fit = previewFit(baseRadius);
  const pins = PHOTOS.map((photo, i) => {
    const base = place(onGlobe(photo.lat, photo.lon));
    return { i, base, at: onSphere(view, base) };
  })
    .filter((pin) => pin.at.facing > 0 && globe.rise[pin.i] > 0.01)
    .sort((a, b) => a.at.facing - b.at.facing)
    .map(({ i, base, at }) => {
      const rise = globe.rise[i];
      const { head } = pinHead(view, globe, i);
      const up = transform(view.rot, base);
      const sunlit = smoothstep(-0.1, 0.25, up[0] * sun[0] + up[1] * sun[1] + up[2] * sun[2]);
      const daylight = sunlit + (1 - sunlit) * globe.map; // the map is daylight everywhere
      const shade = mix(NIGHT, DAY, Math.round(daylight * SHADES) / SHADES);
      return { i, at, rise, head, shade };
    });

  // The previews: on the globe, the major places' - and that of a place chosen by name (see
  // names.ts), which grows in - each just beyond its pin while it faces us squarely enough to
  // have room; on the map, every one of its pins', laid out once it is still.
  const globeShows = 1 - smoothstep(0, 0.3, globe.map);
  const width = PREVIEW.width * fit;
  const height = PREVIEW.height * fit;
  const shown: { head: [number, number]; shade: Colour; show: number; box: Preview }[] = [];
  if (globeShows > 0 && !globe.featured) {
    for (const { i, at, rise, head, shade } of pins) {
      if (!PHOTOS[i].major && globe.grow[i] === 0) continue;
      const show = rise * smoothstep(0.25, 0.55, at.facing) * globeShows * (PHOTOS[i].major ? 1 : ease(globe.grow[i]));
      if (show < 0.02) continue;
      const away = Math.atan2(head[1] - view.cy, head[0] - view.cx);
      const grow = 0.75 + 0.25 * show;
      const [w, h] = [width * grow, height * grow];
      const cx = head[0] + Math.cos(away) * (PREVIEW.gap * fit + w / 2);
      const cy = head[1] + Math.sin(away) * (PREVIEW.gap * fit + h / 2);
      shown.push({ head, shade, show, box: { photo: i, x: cx - w / 2, y: cy - h / 2, width: w, height: h } });
    }
  }
  if (globe.mapPreviews > 0 && window) {
    // The map can be dragged about, so each preview keeps its place beside its pin: where that
    // is, is worked out once, for all the region's pins at once, as they lie on a flat map of
    // this scale (true to scale along every parallel).
    const onMap = pins.filter(({ i }) => PHOTOS[i].region === globe.region);
    const [mapWidth, mapHeight] = [MAP_PREVIEW.width * fit, MAP_PREVIEW.height * fit];
    const perDegree = (view.scale * CENTRE_ZOOM * Math.PI) / 180; // CSS pixels to a degree, in the middle of the map
    const key = [perDegree * 10, mapWidth].map(Math.round).join();
    if (globe.map === 1 && globe.mapLayout?.key !== key) {
      const here = PHOTOS.map((photo, i) => ({ photo, i })).filter(({ photo }) => photo.region === globe.region);
      const meridian = here.reduce((sum, { photo }) => sum + photo.lon, 0) / here.length;
      const flat = here.map(({ photo, i }) => ({
        i,
        head: [(photo.lon - meridian) * Math.cos((photo.lat * Math.PI) / 180) * perDegree, -photo.lat * perDegree] as [number, number],
      }));
      globe.mapLayout = { key, offsets: layOutMap(flat, mapWidth, mapHeight, fit) };
    }
    for (const { i, rise, head, shade } of onMap) {
      const offset = globe.mapLayout?.offsets.get(i);
      if (!offset) continue;
      const box = { photo: i, x: head[0] + offset[0], y: head[1] + offset[1], width: mapWidth, height: mapHeight };
      // (Fading away towards the rim of the lens, rather than being cut off by it.)
      const out = Math.hypot(box.x + mapWidth / 2 - window.x, box.y + mapHeight / 2 - window.y) / window.halfWidth;
      const inside = 1 - smoothstep(0.74, 0.96, out);
      if (inside > 0.02) shown.push({ head, shade, show: rise * globe.mapPreviews * inside, box });
    }
  }

  // A preview hovered over grows about its middle (kept inside the lens, or the page), and is
  // drawn over the rest.
  const [pageWidth, pageHeight] = [ctx.canvas.clientWidth, ctx.canvas.clientHeight];
  for (const item of shown) {
    const g = ease(globe.grow[item.box.photo]);
    if (g === 0) continue;
    const { x, y, width: w0, height: h0 } = item.box;
    const [w, h] = [lerp(w0, ENLARGED.width * fit, g), lerp(h0, ENLARGED.height * fit, g)];
    const within = window ? window.halfWidth * 0.74 : 0; // (half the side of a square well inside the lens)
    const [minX, maxX] = window ? [window.x - within, window.x + within] : [8, pageWidth - 8];
    const [minY, maxY] = window ? [window.y - within, window.y + within] : [8, pageHeight - 8];
    // (One chosen by its name stands clear of its pin, on the side away from the names, so that
    // the name, the line from it, the pin and the picture read across in a row.)
    const named = item.box.photo === globe.named;
    const [mx, my] = named
      ? [lerp(x + w0 / 2, item.head[0] - (PREVIEW.gap * fit + 10 + w / 2), g), lerp(y + h0 / 2, item.head[1], g)]
      : [x + w0 / 2, y + h0 / 2];
    const cx = Math.min(maxX - w / 2, Math.max(minX + w / 2, mx));
    const cy = Math.min(maxY - h / 2, Math.max(minY + h / 2, my));
    item.box = { photo: item.box.photo, x: cx - w / 2, y: cy - h / 2, width: w, height: h };
  }
  shown.sort((a, b) => globe.grow[a.box.photo] - globe.grow[b.box.photo]);

  // On a small screen, the one preview, in its own place (see GlobeLayer.featured).
  const featured = globe.featured && globe.featured.photo >= 0 && globeShows > 0 ? globe.featured : null;
  const featuredPin = featured && pins.find((pin) => pin.i === featured.photo);
  const featuredBox: Preview | null = featured && { photo: featured.photo, ...featured.slot };
  const featuredShow = featured ? featured.show * globeShows * globe.show : 0;

  // The leaders first, then the pins, then the previews over them, each back to front: so that
  // no box hides where another's leader starts.
  for (const { head, show, box } of shown) drawLeader(ctx, plate, box, show, head);
  if (featuredBox && featuredPin) {
    drawLeader(ctx, plate, featuredBox, featuredShow * featuredPin.rise * smoothstep(0.1, 0.4, featuredPin.at.facing), featuredPin.head, true);
  }
  for (const { at, rise, head, shade } of pins) {
    const [hx, hy] = head;
    const near = smoothstep(0, 0.35, at.facing);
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
    ctx.fillStyle = css(shade, near);
    ctx.fill();
  }
  for (const { shade, show, box } of shown) drawPreview(ctx, plate, shade, PHOTOS[box.photo], box, show);
  if (featuredBox && featuredShow > 0.01) drawPreview(ctx, plate, featuredPin?.shade ?? DAY, PHOTOS[featuredBox.photo], featuredBox, featuredShow);
  globe.previews = shown.map((pin) => pin.box);
  if (featuredBox && featuredShow > 0.5) globe.previews.push(featuredBox);
  ctx.restore();

  // The map's lens: a hairline round it, as round a plate in an atlas, with a mark at each
  // quarter; and under it, small, the place at its middle.
  if (window && globe.map > 0.5) {
    const strength = smoothstep(0.5, 1, globe.map) * globe.show;
    const { x, y, halfWidth: radius } = window;
    ctx.lineWidth = 1;
    ctx.strokeStyle = css(plate.line, 0.4 * strength);
    ctx.beginPath();
    ctx.arc(x, y, radius + 0.5, 0, TAU);
    for (let k = 0; k < 4; k++) {
      const [dx, dy] = [Math.cos((k / 4) * TAU), Math.sin((k / 4) * TAU)];
      ctx.moveTo(x + dx * (radius + 5), y + dy * (radius + 5));
      ctx.lineTo(x + dx * (radius + 11), y + dy * (radius + 11));
    }
    ctx.stroke();
    const degrees = (value: number, plus: string, minus: string) => `${Math.abs(value).toFixed(1)}\u00b0${value >= 0 ? plus : minus}`;
    ctx.font = TITLE_FONT;
    ctx.letterSpacing = '0.16em';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    ctx.fillStyle = css(plate.line, 0.5 * strength * globe.mapPreviews);
    ctx.fillText(`${degrees(globe.lens.lat, 'N', 'S')}  ${degrees(globe.lens.lon, 'E', 'W')}`, x, y + radius + 22);
    ctx.textAlign = 'start';
    ctx.letterSpacing = '0px';
  }
}

/**
 * Where the map's previews go: each right beside its pin, as an offset from the pin's head to the
 * preview's corner. The pins are given as they lie on a flat map; this is worked out once and kept.
 *
 * The pins are taken most crowded first, while there is still room round a crowd. For each,
 * every spot round it is tried - in rings further and further out, every 15 degrees - and a
 * spot is ruled out if its preview would overlap one already placed or cover any pin. Of the spots left, the one chosen is the one in the most open country - the
 * fewest pins and previews near it - whose leader is nearest to a comfortable length: so that
 * every preview stands a little off its pin, a crowd's previews spread into whatever room there
 * is round about, and none goes further than it has to. There are heavy penalties for a leader
 * crossing another, or running under a preview, so that every leader can be followed from its
 * pin to its picture.
 */
function layOutMap(
  pins: { i: number; head: [number, number] }[],
  width: number,
  height: number,
  fit: number,
): Map<number, [number, number]> {
  const heads = pins.map((pin) => pin.head);
  const MARGIN = 6; // CSS pixels between previews (their frames stand 2.5 out, leaving 1 clear)
  const HEAD_ROOM = 7; // between a preview and any pin's head
  const CROSSING = 400; // the cost of a leader crossing another, or running under a preview, in pixels of leader
  const ANGLES = 24;
  const LEADER = 24 * fit; // a comfortable length of leader: a shorter one costs twice what a longer one does
  const REACH = 90 * fit; // how near a pin or a preview has to be to crowd a spot
  const CROWDING = 40; // the cost of each pin or preview right by a spot, in pixels of leader
  const DISTANCES = [6, 14, 24, 36, 50, 66, 84, 104, 128, 156, 190, 230].map((d) => d * fit);
  type Rect = { x: number; y: number; width: number; height: number };
  type Segment = [[number, number], [number, number]];
  const placed: { rect: Rect; leader: Segment }[] = [];
  const nearestOn = (r: Rect, [px, py]: [number, number]): [number, number] => [
    Math.max(r.x - 2.5, Math.min(r.x + r.width + 2.5, px)),
    Math.max(r.y - 2.5, Math.min(r.y + r.height + 2.5, py)),
  ];
  const overlaps = (a: Rect, b: Rect, gap: number) =>
    a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
  const covers = (r: Rect, [px, py]: [number, number], gap: number) =>
    px > r.x - gap && px < r.x + r.width + gap && py > r.y - gap && py < r.y + r.height + gap;
  const turn = (a: [number, number], b: [number, number], c: [number, number]) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const crosses = ([a, b]: Segment, [c, d]: Segment) =>
    turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
  // Whether a segment runs through a rectangle (not merely ending on its edge).
  const through = ([a, b]: Segment, r: Rect) => {
    const inner: Rect = { x: r.x + 1, y: r.y + 1, width: r.width - 2, height: r.height - 2 };
    if (covers(inner, a, 0) || covers(inner, b, 0)) return true;
    const corners: [number, number][] = [
      [inner.x, inner.y], [inner.x + inner.width, inner.y], [inner.x + inner.width, inner.y + inner.height], [inner.x, inner.y + inner.height],
    ];
    return corners.some((corner, k) => crosses([a, b], [corner, corners[(k + 1) % 4]]));
  };

  const crowd = (head: [number, number]) =>
    heads.filter((other) => Math.hypot(other[0] - head[0], other[1] - head[1]) < 90 * fit).length;
  const order = [...pins].sort((a, b) => crowd(b.head) - crowd(a.head));
  // How crowded a spot is: how many pins and previews are near it, each counting for less the further off it is.
  const near = (x: number, y: number, [px, py]: [number, number]) => Math.exp(-((Math.hypot(x - px, y - py) / REACH) ** 2));
  const result = new Map<number, [number, number]>();
  for (const { i, head } of order) {
    let best: { cost: number; rect: Rect; leader: Segment } | null = null;
    for (const distance of DISTANCES) {
      for (let k = 0; k < ANGLES; k++) {
        const angle = (k / ANGLES) * TAU;
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        const cx = head[0] + dx * (distance + width / 2);
        const cy = head[1] + dy * (distance + height / 2);
        const rect: Rect = { x: cx - width / 2, y: cy - height / 2, width, height };
        if (placed.some((other) => overlaps(rect, other.rect, MARGIN))) continue;
        if (heads.some((h) => covers(rect, h, HEAD_ROOM))) continue;
        const leader: Segment = [head, nearestOn(rect, head)];
        const length = Math.hypot(leader[1][0] - head[0], leader[1][1] - head[1]);
        let cost = length < LEADER ? 2 * (LEADER - length) : length - LEADER;
        for (const other of heads) if (other !== head) cost += CROWDING * near(cx, cy, other);
        for (const { rect: r } of placed) cost += CROWDING * near(cx, cy, [r.x + r.width / 2, r.y + r.height / 2]);
        for (const other of placed) {
          if (crosses(leader, other.leader)) cost += CROSSING;
          if (through(leader, other.rect)) cost += CROSSING;
          if (through(other.leader, rect)) cost += CROSSING;
        }
        if (!best || cost < best.cost) best = { cost, rect, leader };
      }
    }
    if (!best) {
      // (Nowhere free. Beside the pin, then.)
      const rect: Rect = { x: head[0] + 8, y: head[1] - height / 2, width, height };
      best = { cost: 0, rect, leader: [head, nearestOn(rect, head)] };
    }
    placed.push({ rect: best.rect, leader: best.leader });
    result.set(i, [best.rect.x - head[0], best.rect.y - head[1]]);
  }
  return result;
}

// The thumbnails, each loaded the first time its preview is wanted.
const thumbs = new Map<string, HTMLImageElement>();
function thumb(photo: Photo): HTMLImageElement | null {
  let image = thumbs.get(photo.file);
  if (!image) {
    image = new Image();
    image.decoding = 'async';
    image.src = `${import.meta.env.BASE_URL}photos/${photo.file}-thumb.webp`;
    thumbs.set(photo.file, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : null;
}

/** The leader from a pin's head to the nearest point of its preview's frame. */
function drawLeader(ctx: CanvasRenderingContext2D, plate: Plate, box: Preview, show: number, pin: [number, number], towardsMiddle = false): void {
  const x = box.x - 2.5;
  const y = box.y - 2.5;
  let nearest = [Math.max(x, Math.min(x + box.width + 5, pin[0])), Math.max(y, Math.min(y + box.height + 5, pin[1]))];
  if (towardsMiddle) {
    // Aimed at the middle of the box, ending where it meets the frame.
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const [dx, dy] = [pin[0] - cx, pin[1] - cy];
    const scale = Math.min((box.width / 2 + 2.5) / Math.max(Math.abs(dx), 1e-6), (box.height / 2 + 2.5) / Math.max(Math.abs(dy), 1e-6));
    if (scale >= 1) return; // (the pin is under the box)
    nearest = [cx + dx * scale, cy + dy * scale];
  }
  ctx.strokeStyle = css(plate.line, 0.45 * show);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pin[0], pin[1]);
  ctx.lineTo(nearest[0], nearest[1]);
  ctx.stroke();
}

/**
 * A preview: the photograph, small, with a hairline frame. Until the picture has loaded, a
 * little halftone print in its pin's colour stands in for it.
 */
function drawPreview(ctx: CanvasRenderingContext2D, plate: Plate, ink: Colour, photo: Photo, box: Preview, show: number): void {
  const { x, y, width, height } = box;
  ctx.globalAlpha = show;
  const image = thumb(photo);
  if (image) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, x, y, width, height);
  } else {
    ctx.fillStyle = css(plate.inks[1]);
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = dots(ctx, ink);
    ctx.fillRect(x, y, width, height);
  }
  ctx.strokeStyle = css(plate.line, 0.55);
  ctx.strokeRect(x - 2.5, y - 2.5, width + 5, height + 5);
  ctx.globalAlpha = 1;
}

const dotCache = new Map<string, CanvasPattern>(); // one per shade of pin

/** A fine halftone of the given ink, fading from full on one side to nothing on the other. */
function dots(ctx: CanvasRenderingContext2D, ink: Colour): CanvasPattern {
  const pixelRatio = ctx.getTransform().a;
  const key = `${pixelRatio} ${css(ink)}`;
  const kept = dotCache.get(key);
  if (kept) return kept;
  if (dotCache.size > 4 * (SHADES + 1)) dotCache.clear(); // (the screen's pixel ratio changed)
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
  dotCache.set(key, pattern);
  return pattern;
}
