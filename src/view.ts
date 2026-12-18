// The unfolding itself: a surface that morphs from the unit sphere (unfold = 0) into a flat
// plane (unfold = 1), and a camera looking at it.
//
// Choose a pole: the point where the sphere tears open. Around the pole's antipode we lay a
// "chart" - flat polar coordinates in which a point of the sphere sits at distance theta (its
// angle from the antipode) in the direction it lies around the pole's axis.
//
// At any moment the surface is a spherical cap of curvature k = 1 - unfold (so radius 1/k), and
// the chart point q sits on it at arc length |q| along the meridian in direction q:
//
//   k = 1   the cap is the whole sphere, and every point is where it started
//   k -> 0  the cap flattens out, and the chart itself becomes the picture
//
// The pole is the one point with no place in the chart: it is stretched out to infinity, which
// is why the face containing it becomes the outer face.

import { type Vec2, type Vec3, type Mat3, cross, normalize } from './vec';

const CAMERA = 7; // distance of the camera from the origin, in sphere radii

/** Radius of the sphere's outline on screen, in sphere radii (perspective makes it a little over 1). */
/** How much larger than view.scale the sphere is drawn at its nearest point, in the middle. */
export const CENTRE_ZOOM = CAMERA / (CAMERA - 1);
export const SPHERE_OUTLINE = CAMERA / Math.sqrt(CAMERA * CAMERA - 1);

/** Where the sphere opens, and the two axes of the plane it flattens into. */
export interface Frame {
  pole: Vec3;
  e1: Vec3;
  e2: Vec3;
}

export interface View {
  rot: Mat3; // orientation of the sphere
  frame: Frame;
  unfold: number; // 0 = sphere, 1 = flat
  scale: number; // pixels per unit length
  cx: number; // screen centre
  cy: number;
}

/** A position on screen. `facing` is 1 where the outside of the surface faces the camera, -1 where we see its inside. */
export interface Spot {
  x: number;
  y: number;
  facing: number;
}

export function makeFrame(pole: Vec3): Frame {
  const e1 = normalize(cross(pole, Math.abs(pole[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return { pole, e1, e2: cross(pole, e1) };
}

/** Chart coordinates of the sphere point p. */
export function chart(frame: Frame, p: Vec3): Vec2 {
  const { pole, e1, e2 } = frame;
  const cosTheta = -(p[0] * pole[0] + p[1] * pole[1] + p[2] * pole[2]);
  const theta = Math.acos(Math.max(-1, Math.min(1, cosTheta)));
  const x = p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2];
  const y = p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2];
  const length = Math.hypot(x, y);
  if (length > 1e-12) return [(x / length) * theta, (y / length) * theta];
  // On the axis there is no direction to go in. The antipode is the middle of the chart; the
  // pole itself is the whole of its rim at once, so any direction will do.
  return [theta, 0];
}

/**
 * Where sphere point p appears on screen while the sphere is closed. (The same as going through
 * the chart and place(), but direct - and exact everywhere, including at the pole, where the
 * chart has no direction to offer.)
 */
export function onSphere(view: View, p: Vec3): Spot {
  const r = view.rot;
  const x = r[0] * p[0] + r[1] * p[1] + r[2] * p[2];
  const y = r[3] * p[0] + r[4] * p[1] + r[5] * p[2];
  const z = r[6] * p[0] + r[7] * p[1] + r[8] * p[2];
  const toCamera = CAMERA - z;
  const zoom = (view.scale * CAMERA) / toCamera;
  // The outward normal is p itself.
  return { x: view.cx + x * zoom, y: view.cy - y * zoom, facing: (z * toCamera - x * x - y * y) / Math.hypot(x, y, toCamera) };
}

/** Where the chart point (qx, qy) appears on screen right now. */
export function place(view: View, qx: number, qy: number): Spot {
  const { pole, e1, e2 } = view.frame;
  const k = 1 - view.unfold;
  const flat = k < 1e-4;

  // Unit vector, in space, pointing from the pole's axis out towards the point.
  const length = Math.hypot(qx, qy);
  const ux = length > 1e-9 ? qx / length : 1;
  const uy = length > 1e-9 ? qy / length : 0;
  const dx = ux * e1[0] + uy * e2[0];
  const dy = ux * e1[1] + uy * e2[1];
  const dz = ux * e1[2] + uy * e2[2];

  // Position on the cap: `wrap` is the angle travelled around it, `radial` the distance from
  // the axis, `along` the height along the axis (the cap is kept centred on the origin).
  const wrap = k * length;
  const sinWrap = Math.sin(wrap);
  const cosWrap = Math.cos(wrap);
  const radial = flat ? length : sinWrap / k;
  const along = flat ? 0 : (1 - cosWrap) / k - (1 - Math.cos(k * Math.PI)) / (2 * k);

  // Position and outward normal in the sphere's own frame...
  const bx = radial * dx + along * pole[0];
  const by = radial * dy + along * pole[1];
  const bz = radial * dz + along * pole[2];
  const mx = sinWrap * dx - cosWrap * pole[0];
  const my = sinWrap * dy - cosWrap * pole[1];
  const mz = sinWrap * dz - cosWrap * pole[2];

  // ...then turned into the world, where the camera sits on the +z axis.
  const r = view.rot;
  const wx = r[0] * bx + r[1] * by + r[2] * bz;
  const wy = r[3] * bx + r[4] * by + r[5] * bz;
  const wz = r[6] * bx + r[7] * by + r[8] * bz;
  const nx = r[0] * mx + r[1] * my + r[2] * mz;
  const ny = r[3] * mx + r[4] * my + r[5] * mz;
  const nz = r[6] * mx + r[7] * my + r[8] * mz;

  // Perspective.
  const toCamera = CAMERA - wz;
  const zoom = (view.scale * CAMERA) / toCamera;
  return {
    x: view.cx + wx * zoom,
    y: view.cy - wy * zoom,
    facing: (nz * toCamera - nx * wx - ny * wy) / Math.hypot(wx, wy, toCamera),
  };
}

/**
 * The ball reflected through the plane the drawing lies flat in. Swapped in while the drawing
 * lies flat, it changes nothing on screen - the drawing is its own reflection - but the tear,
 * which faced us, now faces away. So the sphere opens towards us, like a bowl, and folds closed
 * away from us, the middle of the drawing staying in front. (The ball is then its mirror image,
 * which no one can tell; the next unfolding simply starts from that.)
 */
export function mirrorThrough(view: View): Mat3 {
  const [a, b, c] = view.frame.pole;
  const reflect: Mat3 = [1 - 2 * a * a, -2 * a * b, -2 * a * c, -2 * a * b, 1 - 2 * b * b, -2 * b * c, -2 * a * c, -2 * b * c, 1 - 2 * c * c];
  const r = view.rot;
  return [0, 3, 6].flatMap((i) =>
    [0, 1, 2].map((j) => r[i] * reflect[j] + r[i + 1] * reflect[3 + j] + r[i + 2] * reflect[6 + j]),
  ) as unknown as Mat3;
}

/** Whether the tear faces the camera (1) or away from it (-1). */
export const tearFacing = (view: View): number => {
  const { pole } = view.frame;
  const r = view.rot;
  return r[6] * pole[0] + r[7] * pole[1] + r[8] * pole[2] < 0 ? -1 : 1;
};

/**
 * The unfolding surface seen straight down its axis, as it is held while it unfolds or folds.
 * Returns the radius of its outline and of the rim of the tear, both in units of view.scale. On
 * the closed sphere the tear is a point: radius 0. `toward` is which way the tear faces (see
 * tearFacing); facing away, its rim is hidden behind the surface unless it is the outline itself,
 * and is then given as the outline.
 */
export function silhouette(unfold: number, toward: number): { outline: number; tear: number } {
  const k = 1 - unfold;
  if (k < 1e-4) return { outline: Math.PI, tear: Math.PI };

  const away = toward < 0;
  const radius = 1 / k; // of the sphere the cap is part of
  const rimAngle = k * Math.PI; // how far round that sphere the cap reaches
  const rimHeight = (1 - Math.cos(rimAngle)) / (2 * k); // the rim is this far out from the middle, the cap's base as far the other way
  const tear = (CAMERA * Math.sin(rimAngle)) / k / (CAMERA - toward * rimHeight);

  // The outline is where our line of sight grazes that sphere - if the cap reaches round that
  // far. Otherwise the cap is a shallow bowl and its outline is the rim itself.
  const distance = CAMERA - toward * (radius - rimHeight); // from the camera to the sphere's centre
  const graze = Math.acos(Math.min(1, radius / distance)); // where the line of sight grazes, measured from straight towards the camera
  const grazes = distance > radius && (away ? rimAngle >= graze : rimAngle >= Math.PI - graze);
  const outline = grazes ? (CAMERA * radius) / Math.sqrt(distance * distance - radius * radius) : tear;
  return { outline, tear: away && grazes ? outline : tear };
}

// --- Filling in faces on the closed sphere -------------------------------------------------------
//
// From the camera we see the cap of the unit sphere where z, in the world, is above 1 / CAMERA.
// The circle bounding it - the horizon - is what we see as the sphere's outline.

const HORIZON = 1 / CAMERA;

/** Screen position of sphere point p, on the closed sphere. */
export function project(view: View, p: Vec3): Vec2 {
  const r = view.rot;
  const x = r[0] * p[0] + r[1] * p[1] + r[2] * p[2];
  const y = r[3] * p[0] + r[4] * p[1] + r[5] * p[2];
  const z = r[6] * p[0] + r[7] * p[1] + r[8] * p[2];
  const zoom = (view.scale * CAMERA) / (CAMERA - z);
  return [view.cx + x * zoom, view.cy - y * zoom];
}

/**
 * The part of a small convex region of the sphere that we can see, given as points round its
 * outline: the region's own outline where it is in sight, and the horizon where it goes out of
 * sight. Empty if the region is entirely round the back.
 */
export function visiblePart(view: View, outline: Vec3[]): Vec3[] {
  const towardsUs: Vec3 = [view.rot[6], view.rot[7], view.rot[8]]; // the camera's direction, in the sphere's own frame
  const height = (p: Vec3) => towardsUs[0] * p[0] + towardsUs[1] * p[1] + towardsUs[2] * p[2] - HORIZON;

  // Start from a point we can see, so that every exit over the horizon comes before its re-entry.
  const start = outline.findIndex((p) => height(p) >= 0);
  if (start < 0) return [];
  const ring = [...outline.slice(start), ...outline.slice(0, start)];

  const result: Vec3[] = [];
  let exit: Vec3 | null = null;
  ring.forEach((p, i) => {
    const next = ring[(i + 1) % ring.length];
    const seen = height(p) >= 0;
    if (seen) result.push(p);
    if (seen === height(next) >= 0) return;

    // The outline crosses the horizon between p and next: find where, by halving.
    let [above, below] = seen ? [p, next] : [next, p];
    for (let step = 0; step < 20; step++) {
      const middle = normalize([above[0] + below[0], above[1] + below[1], above[2] + below[2]]);
      if (height(middle) >= 0) above = middle;
      else below = middle;
    }
    if (seen) {
      exit = above;
      result.push(above);
    } else if (exit) {
      // Back in sight: follow the horizon from where we left it. (The region is small and
      // convex, so the stretch of horizon inside it is the short way round.)
      result.push(...alongHorizon(towardsUs, exit, above));
      exit = null;
    }
  });
  return result;
}

/** Points along the horizon circle from a to b (both on it), the short way round, ending at b. */
function alongHorizon(towardsUs: Vec3, a: Vec3, b: Vec3): Vec3[] {
  const centre: Vec3 = [towardsUs[0] * HORIZON, towardsUs[1] * HORIZON, towardsUs[2] * HORIZON];
  const radius = Math.sqrt(1 - HORIZON * HORIZON);
  const ua = normalize([a[0] - centre[0], a[1] - centre[1], a[2] - centre[2]]);
  const ub = normalize([b[0] - centre[0], b[1] - centre[1], b[2] - centre[2]]);
  const between = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2])));
  const steps = Math.max(1, Math.ceil(between / 0.04));
  const points: Vec3[] = [];
  for (let i = 1; i <= steps; i++) {
    // Turning ua towards ub in the horizon's plane, by a share of the angle between them.
    const t = i / steps;
    const s = Math.sin(between);
    const wa = s > 1e-9 ? Math.sin((1 - t) * between) / s : 1 - t;
    const wb = s > 1e-9 ? Math.sin(t * between) / s : t;
    points.push([
      centre[0] + radius * (wa * ua[0] + wb * ub[0]),
      centre[1] + radius * (wa * ua[1] + wb * ub[1]),
      centre[2] + radius * (wa * ua[2] + wb * ub[2]),
    ]);
  }
  return points;
}

/**
 * How far the surface reaches from its axis when it carries chart points out to distance `rim`:
 * 1 for the sphere, `rim` once flat. Used to keep the whole thing in frame while it unfolds.
 */
export function reach(unfold: number, rim: number): number {
  const k = 1 - unfold;
  if (k < 1e-4) return rim;
  return k * rim > Math.PI / 2 ? 1 / k : Math.sin(k * rim) / k;
}
