// Minimal vector helpers. A rotation is a 3x3 matrix stored row by row.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Mat3 = number[];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

/** The angle between two unit vectors: their distance apart on the sphere. */
export const angle = (a: Vec3, b: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** The point a fraction t of the way along the great-circle arc from a to b. */
export function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  const between = angle(a, b);
  if (between < 1e-6) return a;
  const s = Math.sin(between);
  return add(scale(a, Math.sin((1 - t) * between) / s), scale(b, Math.sin(t * between) / s));
}

/** The point a fraction t of the way along the straight line from a to b. */
export const blend = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Rotation by `angle` radians about the unit vector `axis` (Rodrigues' formula). */
export function rotation(axis: Vec3, angle: number): Mat3 {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    t * x * x + c,     t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c,     t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

/** Matrix product a·b: apply b first, then a. */
export function multiply(a: Mat3, b: Mat3): Mat3 {
  const m = new Array<number>(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      m[row * 3 + col] = a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col];
    }
  }
  return m;
}

/** The inverse of a rotation: its transpose. */
export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** The axis and angle of a rotation matrix: the reverse of rotation(). */
export function axisAngle(m: Mat3): { axis: Vec3; angle: number } {
  const angle = Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2)));
  if (angle < 1e-9) return { axis: [1, 0, 0], angle: 0 };
  if (Math.PI - angle > 1e-4) {
    // The axis is in the antisymmetric part of the matrix.
    return { axis: normalize([m[7] - m[5], m[2] - m[6], m[3] - m[1]]), angle };
  }
  // A half turn has no antisymmetric part; the axis is then in the symmetric part, m = 2 a a^T - I.
  const x = Math.sqrt(Math.max(0, (m[0] + 1) / 2));
  const y = Math.sqrt(Math.max(0, (m[4] + 1) / 2));
  const z = Math.sqrt(Math.max(0, (m[8] + 1) / 2));
  if (x >= y && x >= z) return { axis: normalize([x, m[1] / (2 * x), m[2] / (2 * x)]), angle };
  if (y >= z) return { axis: normalize([m[1] / (2 * y), y, m[5] / (2 * y)]), angle };
  return { axis: normalize([m[2] / (2 * z), m[5] / (2 * z), z]), angle };
}

export const transform = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

// Scalar helpers shared by the animation and the drawing code.

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));

export function smoothstep(from: number, to: number, x: number): number {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** Slow start, slow finish. */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
