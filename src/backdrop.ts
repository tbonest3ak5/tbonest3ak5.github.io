// The backdrop, printed as a halftone. Drawn on the graphics card (WebGL): every pixel works out
// how bright the picture is there, then which part of a halftone dot it falls in.
//
// The picture is two curved sheets lying over one another, a little brighter along their edges
// and casting soft shadows on whatever lies beneath - plus, while the sphere is closed, the
// sphere itself as a softly lit ball. When the ball is a globe its land is printed on it too:
// the sea a little darker, the land lighter the higher it is, and its dots taking the accent
// ink more and more towards the mountains, with the highest peaks and the ice paler still.
//
// Brightness is turned into colour along the plate's four inks, and then printed through a
// screen of dots turned 45 degrees: each dot is a little lighter than the ink around it and
// grows with the brightness, which is what gives the print its texture. Each dot is very
// slightly off in size, and there is a fine grain over everything.

import type { Plate } from './plates';
import type { Mat3 } from './vec';
import { EARTH_HEIGHT, EARTH_WIDTH, earthCells } from './earth';

export interface BackdropFrame {
  width: number; // in CSS pixels
  height: number;
  pixelRatio: number;
  time: number; // seconds
  plate: Plate;
  ball: { x: number; y: number; scale: number; show: number }; // centre (CSS pixels from the top left), pixels per sphere radius, 0..1
  globe: { show: number; turn: Mat3 }; // how much of the globe's land to print, and the turn from the globe's frame to the world
  light: [number, number]; // where the light comes from, across the screen (x right, y up)
  stage: number; // 0..1: how much to dim around the drawing, to give the flat drawing a quiet ground
}

export type Backdrop = (frame: BackdropFrame) => void;

const DOT_PITCH = 5; // CSS pixels between neighbouring halftone dots

const VERTEX = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`;

const FRAGMENT = `
precision highp float;

const float CAMERA = 7.0;  // the camera's distance from the centre of the sphere, in its radii (as in view.ts)
const float PI = 3.14159265;

uniform vec2 size;         // device pixels
uniform float pitch;       // device pixels between dots
uniform float time;
uniform vec3 ink0, ink1, ink2, ink3, accent;
uniform vec3 ball;         // centre x, y (device pixels, from the bottom left), and pixels per sphere radius
uniform float ballShow;
uniform float globeShow;
uniform mat3 toGlobe;      // from the world to the globe's own frame (north is +y)
uniform sampler2D earth;   // height of land and depth of sea, by longitude and latitude (see earth.ts)
uniform vec2 light;
uniform float stage;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// Brightness 0..1 to colour, along the four inks.
vec3 inks(float x) {
  x = clamp(x, 0.0, 1.0) * 3.0;
  vec3 c = mix(ink0, ink1, clamp(x, 0.0, 1.0));
  c = mix(c, ink2, clamp(x - 1.0, 0.0, 1.0));
  return mix(c, ink3, clamp(x - 2.0, 0.0, 1.0));
}

// How far p is above the curved edge of a sheet (negative: below it, where the sheet is not).
float aboveEdge(vec2 p, float turn, float offset, float wave, float waves, float phase) {
  vec2 q = vec2(cos(turn) * p.x + sin(turn) * p.y, -sin(turn) * p.x + cos(turn) * p.y);
  float slope = wave * waves * cos(waves * q.x + phase);
  return (q.y - offset - wave * sin(waves * q.x + phase)) / sqrt(1.0 + slope * slope);
}

// Lay a sheet over what is there. Like a fold of paper, it is a little brighter just inside its
// edge, with a broad, quiet sheen falling away from there; and it throws a soft shadow over
// whatever lies beneath it.
float laySheet(float under, float d, float body, float edgeWidth) {
  float covered = smoothstep(-edgeWidth, edgeWidth, d);
  float shadow = 1.0 - 0.5 * exp(min(d, 0.0) / 0.25);
  float inside = max(d, 0.0);
  float lit = body + 0.26 * exp(-inside / 0.4) * smoothstep(0.0, 0.12, inside);
  return mix(under * shadow, lit, covered);
}

void main() {
  vec2 pixel = gl_FragCoord.xy;
  float unit = min(size.x, size.y) * 0.5;
  vec2 p = (pixel - size * 0.5) / unit; // -1..1 across the shorter side, y up
  float edgeWidth = 1.2 / unit;
  float t = time;

  // Two sheets, the lower first. They drift very slowly.
  float bright = 0.06 + 0.08 * exp(-dot(p - vec2(1.1, -0.7), p - vec2(1.1, -0.7)));
  bright = laySheet(bright, aboveEdge(p, 0.35, -0.75 + 0.05 * sin(t * 0.07), 0.32, 1.5, t * 0.05), 0.1, edgeWidth);
  bright = laySheet(bright, aboveEdge(p, -0.55, 0.55, 0.26, 2.0, 1.7 + t * 0.04), 0.13, edgeWidth);

  // Darker towards the corners, and quieter around the ball, where the drawing goes.
  vec2 f = (pixel - ball.xy) / unit;
  bright *= 0.75 + 0.25 * smoothstep(1.9, 0.5, length(p));
  bright *= 1.0 - (0.35 + 0.3 * stage) * exp(-dot(f, f) / (0.3 + 0.25 * stage));

  // The ball. Follow the ray from the camera through this pixel to where it meets the sphere,
  // in perspective just as the drawing on top is.
  vec2 s = (pixel - ball.xy) / ball.z;
  float outline = CAMERA / sqrt(CAMERA * CAMERA - 1.0);
  float onBall = (1.0 - smoothstep(outline - 1.5 / ball.z, outline, length(s))) * ballShow;
  vec3 ray = normalize(vec3(s, -CAMERA));
  float b = CAMERA * ray.z;
  float t0 = -b - sqrt(max(0.0, b * b - CAMERA * CAMERA + 1.0));
  vec3 normal = normalize(vec3(0.0, 0.0, CAMERA) + t0 * ray); // the point of the unit sphere, which is its own normal

  vec3 towardsLight = normalize(vec3(light, 0.8));
  float lambert = max(dot(normal, towardsLight), 0.0);
  float rim = pow(1.0 - max(normal.z, 0.0), 2.5);
  float shine = pow(max(dot(reflect(-towardsLight, normal), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
  float ballBright = 0.08 + 0.34 * lambert + 0.12 * rim * (0.35 + 0.65 * (1.0 - lambert)) + 0.12 * shine;

  // The globe's land, looked up by latitude and longitude.
  float tint = 0.0;  // how much of the accent ink the dots take here
  float snow = 0.0;  // ...and how much of the palest
  if (globeShow > 0.0 && onBall > 0.0) {
    vec3 g = toGlobe * normal;
    vec2 where = vec2(atan(g.x, g.z) / (2.0 * PI) + 0.5, asin(clamp(g.y, -1.0, 1.0)) / PI + 0.5);
    float cell = texture2D(earth, where).r * 255.0;
    float land = smoothstep(126.0, 130.0, cell);
    float height = clamp((cell - 128.0) / 127.0, 0.0, 1.0);
    float depth = clamp((127.0 - cell) / 127.0, 0.0, 1.0);
    float sea = ballBright * (0.75 - 0.15 * depth);
    float ground = ballBright * 0.85 + 0.1 + 0.4 * sqrt(height);
    ballBright = mix(ballBright, mix(sea, ground, land), globeShow);
    tint = globeShow * land * (0.3 + 0.7 * smoothstep(0.0, 0.5, height));
    snow = globeShow * land * smoothstep(0.55, 0.85, height);
  }

  float halo = ballShow * 0.06 * exp(-max(length(s) - outline, 0.0) * 4.0) * step(outline, length(s));
  bright = mix(bright + halo, ballBright, onBall);
  tint *= onBall;
  snow *= onBall;

  // The halftone screen. Each dot is a touch lighter than the ink around it.
  vec2 g2 = mat2(0.7071, 0.7071, -0.7071, 0.7071) * pixel / pitch;
  vec2 cell2 = fract(g2) - 0.5;
  float tone = clamp(bright, 0.0, 1.0);
  float radius = 0.56 * sqrt(tone) * (1.0 + 0.1 * (hash(floor(g2)) - 0.5));
  float blur = 0.8 / pitch;
  float inDot = 1.0 - smoothstep(radius - blur, radius + blur, length(cell2));
  vec3 dotInk = mix(mix(inks(tone + 0.1), accent, tint), ink3, snow);
  vec3 colour = mix(inks(tone - 0.08), dotInk, inDot);

  colour += (hash(pixel + fract(t) * 97.0) - 0.5) * 0.02; // grain
  gl_FragColor = vec4(colour, 1.0);
}
`;

/** Set up the backdrop on a canvas. Returns null where WebGL is not available. */
export function createBackdrop(canvas: HTMLCanvasElement): Backdrop | null {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;

  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
    return shader;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  gl.useProgram(program);

  // One triangle big enough to cover the whole screen.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  // The earth, as a one-channel texture, smoothly interpolated between cells. (Its width is not
  // a power of two, so WebGL 1 cannot wrap it round; the seam it leaves is in mid-Pacific.)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, EARTH_WIDTH, EARTH_HEIGHT, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, earthCells());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const at = {
    size: uniform('size'),
    pitch: uniform('pitch'),
    time: uniform('time'),
    inks: [0, 1, 2, 3].map((i) => uniform(`ink${i}`)),
    accent: uniform('accent'),
    ball: uniform('ball'),
    ballShow: uniform('ballShow'),
    globeShow: uniform('globeShow'),
    toGlobe: uniform('toGlobe'),
    light: uniform('light'),
    stage: uniform('stage'),
  };
  gl.uniform1i(uniform('earth'), 0);

  return ({ width, height, pixelRatio, time, plate, ball, globe, light, stage }) => {
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(at.size, w, h);
    gl.uniform1f(at.pitch, DOT_PITCH * pixelRatio);
    gl.uniform1f(at.time, time);
    plate.inks.forEach((ink, i) => gl.uniform3f(at.inks[i], ink[0] / 255, ink[1] / 255, ink[2] / 255));
    gl.uniform3f(at.accent, plate.accent[0] / 255, plate.accent[1] / 255, plate.accent[2] / 255);
    gl.uniform3f(at.ball, ball.x * pixelRatio, h - ball.y * pixelRatio, Math.max(1, ball.scale * pixelRatio));
    gl.uniform1f(at.ballShow, ball.show);
    gl.uniform1f(at.globeShow, globe.show);
    // GLSL reads matrices column by column, so handing it our row-by-row turn from the globe's
    // frame to the world gives it the transpose: the turn from the world to the globe's frame.
    gl.uniformMatrix3fv(at.toGlobe, false, globe.turn);
    gl.uniform2f(at.light, light[0], light[1]);
    gl.uniform1f(at.stage, stage);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
