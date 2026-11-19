// The backdrop, printed as a halftone. Drawn on the graphics card (WebGL): every pixel works out
// how bright the picture is there, then which part of a halftone dot it falls in.
//
// The picture is a map: the White Mountains of New Hampshire, seen from
// above as the view tours its main peaks (see terrain.ts). The ground is lit like a relief model, fine
// contour lines follow its heights as on a printed map, and a second screen of dots in the
// accent ink, turned to 15 degrees as the second colour of a two-colour print would be, marks
// the ground above the treeline.
//
// Until the map has loaded, and should it fail to, a slow, continuous flow stands in for it,
// made by warping the plane: every point is pushed sideways by a sine of where it is, five
// times over at finer and finer scales, each push drifting slowly with time. It is marbled,
// like ink stirred on water, and the pointer stirs it as it passes.
//
// All of this stays quiet around the ball, where the drawing goes, and behind the text.
//
// Then, while the sphere is closed, the sphere itself as a softly lit ball. When the ball is a
// globe it is printed in the Earth's own colours instead, from NASA's Blue Marble photograph:
// blue sea, green and brown land, white ice - the one thing in colour against the map.
//
// Brightness is turned into colour along the plate's four inks, and then printed through a
// screen of dots turned 45 degrees: each dot is a little lighter than the ink around it and
// grows with the brightness, which is what gives the print its texture. Each dot is very
// slightly off in size, and there is a fine grain over everything.

import type { Plate } from './plates';
import type { Mat3 } from './vec';
import { TERRAIN } from './terrain-data';
import type { MapView } from './terrain';

export interface BackdropFrame {
  width: number; // in CSS pixels
  height: number;
  pixelRatio: number;
  time: number; // seconds
  plate: Plate;
  ball: { x: number; y: number; scale: number; show: number }; // centre (CSS pixels from the top left), pixels per sphere radius, 0..1
  globe: { show: number; turn: Mat3 }; // how much of the globe's land to print, and the turn from the globe's frame to the world
  light: [number, number]; // where the light comes from, across the screen (x right, y up)
  stir: { x: number; y: number; vx: number; vy: number }; // the pointer (CSS pixels from the top left) and its velocity (CSS pixels a second)
  text: { x: number; y: number; width: number; height: number }; // where the text sits (CSS pixels): the flow is quieter there
  stage: number; // 0..1: how much to dim around the drawing, to give the flat drawing a quiet ground
  map: MapView; // which part of the map is in view
}

/** Draws a frame of the backdrop, and says how far the map has faded in (0..1). */
export type Backdrop = (frame: BackdropFrame) => number;

const FADE_IN = 2; // seconds for the map, or the Earth's photograph, to fade in once it has loaded
const EARTH_PHOTO = 'earth/blue-marble.jpg'; // NASA's Blue Marble...
const EARTH_PHOTO_WIDTH = 2048; // ...and its width in pixels

const DOT_PITCH = 5; // CSS pixels between neighbouring halftone dots

const VERTEX = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`;

// Two things WebGL 1 offers only as extensions, which nearly every device has: knowing how fast
// a value changes from one pixel to the next (for the contour lines), and choosing how blurred a
// copy of a picture to read (for printing the globe dot by dot). Without them, there are no
// contour lines, and the globe is printed pixel by pixel.
const FRAGMENT = (derivatives: boolean, textureLod: boolean) => `
${derivatives ? '#extension GL_OES_standard_derivatives : enable\n#define CONTOURS' : ''}
${textureLod ? '#extension GL_EXT_shader_texture_lod : enable\n#define CELL_LOOKUP' : ''}
precision highp float;

const float CAMERA = 7.0;  // the camera's distance from the centre of the sphere, in its radii (as in view.ts)
const float PI = 3.14159265;
const float EARTH_TEXELS = ${EARTH_PHOTO_WIDTH.toFixed(1)}; // the photograph's width in pixels

uniform vec2 size;         // device pixels
uniform float pitch;       // device pixels between dots
uniform float time;
uniform vec3 ink0, ink1, ink2, ink3, accent;
uniform vec3 ball;         // centre x, y (device pixels, from the bottom left), and pixels per sphere radius
uniform float ballShow;
uniform float globeShow;
uniform mat3 toGlobe;      // from the world to the globe's own frame (north is +y)
uniform sampler2D earthPhoto; // the Earth's colours, by longitude and latitude (west to east, north to south)
uniform float earthShow;   // 0..1: the photograph fading in once it has loaded
uniform vec2 light;
uniform vec4 stir;         // the pointer (device pixels, from the bottom left), and how far it pushes the flow
uniform vec4 text;         // where the text sits: its lower left and upper right corners (device pixels, from the bottom left)
uniform float stage;
uniform sampler2D terrain; // the map's heights in metres: red the high byte, green the low (see terrain-data.ts)
uniform float terrainShow; // 0..1: the map fading in once it has loaded
uniform vec4 map;          // the middle of the view on the map (metres east and north of the map's middle), and the
                           // screen's x axis on the map: its direction times the metres across one device pixel
uniform vec3 mapSize;      // the map's width and height in pixels, and the metres across one of its pixels

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// The height in metres of one of the map's pixels, counted from its top left.
float heightOf(vec2 texel) {
  vec4 c = texture2D(terrain, (texel + 0.5) / mapSize.xy);
  return c.r * 65280.0 + c.g * 255.0;
}

// The height in metres at a point of the map (metres east and north of its middle), blended
// from the four pixels around it. (The two bytes of a height cannot be blended separately, so
// the blending is done here rather than by the graphics card.)
float heightAt(vec2 m) {
  vec2 at = vec2(m.x, -m.y) / mapSize.z + 0.5 * mapSize.xy - 0.5;
  vec2 base = floor(at);
  vec2 f = at - base;
  float a = heightOf(base);
  float b = heightOf(base + vec2(1.0, 0.0));
  float c = heightOf(base + vec2(0.0, 1.0));
  float d = heightOf(base + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Brightness 0..1 to colour, along the four inks.
vec3 inks(float x) {
  x = clamp(x, 0.0, 1.0) * 3.0;
  vec3 c = mix(ink0, ink1, clamp(x, 0.0, 1.0));
  c = mix(c, ink2, clamp(x - 1.0, 0.0, 1.0));
  return mix(c, ink3, clamp(x - 2.0, 0.0, 1.0));
}

// The Earth's colour, lit like the ball, under a point of the screen (device pixels): followed
// along the camera's ray to the sphere, turned into longitude and latitude, and looked up in the
// photograph - averaged, where the extension allows, over the patch of ground one halftone cell
// covers, and blurred blurMore steps further still (each step halves the detail). (Points
// just past the rim take the rim's colour, so that cells along it are whole.)
vec3 earthUnder(vec2 at, float blurMore) {
  vec2 s = (at - ball.xy) / ball.z;
  float outline = CAMERA / sqrt(CAMERA * CAMERA - 1.0);
  s *= min(1.0, 0.999 * outline / max(length(s), 1e-6));
  vec3 ray = normalize(vec3(s, -CAMERA));
  float b = CAMERA * ray.z;
  float t0 = -b - sqrt(max(0.0, b * b - CAMERA * CAMERA + 1.0));
  vec3 n = normalize(vec3(0.0, 0.0, CAMERA) + t0 * ray);

  vec3 towardsLight = normalize(vec3(light, 0.8));
  float lambert = max(dot(n, towardsLight), 0.0);
  float rim = pow(1.0 - max(n.z, 0.0), 2.5);
  float shine = pow(max(dot(reflect(-towardsLight, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);

  vec3 g = toGlobe * n;
  vec2 where = vec2(atan(g.x, g.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(g.y, -1.0, 1.0)) / PI);
#ifdef CELL_LOOKUP
  // How many of the photograph's pixels a cell spans: a cell is pitch / ball.z of the sphere's
  // radius across, and more towards the rim, where the ground is seen at a slant.
  float texels = (EARTH_TEXELS / (2.0 * PI)) * (pitch / ball.z) / max(n.z, 0.15);
  vec3 photo = texture2DLodEXT(earthPhoto, where, log2(max(texels, 1.0)) + blurMore).rgb;
#else
  vec3 photo = texture2D(earthPhoto, where, 2.0 + blurMore).rgb;
#endif
  return photo * (0.25 + 0.75 * lambert) + 0.07 * rim * vec3(0.5, 0.7, 1.0) + 0.08 * shine;
}

void main() {
  vec2 pixel = gl_FragCoord.xy;
  float unit = min(size.x, size.y) * 0.5;
  vec2 p = (pixel - size * 0.5) / unit; // -1..1 across the shorter side, y up
  float t = time;

  // What is printed: how bright, how strongly a contour line runs through here, how much of
  // the accent ink to lay down, and how light that ink is.
  float bright = 0.0;
  float contour = 0.0;
  float accentCover = 0.0;
  float accentShade = 1.0;

  // The flow, until the map has loaded (and while it fades in). The pointer pushes it along
  // first, near where it passes; then the plane is warped, five times over.
  if (terrainShow < 1.0) {
    vec2 q = p * 1.25;
    vec2 fromPointer = (pixel - stir.xy) / unit;
    q -= stir.zw * exp(-dot(fromPointer, fromPointer) / 0.06);
    for (int i = 1; i <= 5; i++) {
      float k = float(i);
      q += (0.6 / k) * vec2(sin(1.3 * k * q.y + 0.07 * k * t + 1.7 * k), cos(1.1 * k * q.x - 0.06 * k * t + 0.4 * k));
    }
    float band = 0.5 + 0.5 * sin(1.7 * (q.x + q.y));            // 0..1 across the marbled bands
    float crest = 0.5 + 0.5 * sin(1.3 * q.x - 0.9 * q.y + 2.0); // a second reading of the same flow, for the accent
    bright = 0.05 + 0.2 * band * band + 0.06 * exp(-dot(p - vec2(1.1, -0.7), p - vec2(1.1, -0.7)));
    accentCover = 0.4 * smoothstep(0.5, 1.0, crest) * (0.4 + 0.6 * band);
    accentShade = 0.5 + 0.5 * band;
#ifdef CONTOURS
    // Contour lines at six levels of the bands (none at the very tops and bottoms, where the
    // flow is flat and a line would smear into a blot).
    float level = band * 6.0 + 0.5;
    contour = 1.0 - smoothstep(0.0, 1.2 * fwidth(level), abs(fract(level + 0.5) - 0.5));
#endif
  }

  // The map. Find where this pixel falls on it, then light the ground from the same side as the
  // ball (so the light leans towards the pointer too), draw contours every 100 m - every fifth
  // one, at each 500 m, a little stronger, as on a printed map - and print the accent ink on
  // the ground above the treeline.
  if (terrainShow > 0.0) {
    vec2 fromMiddle = pixel - size * 0.5;
    vec2 m = map.xy + vec2(map.z * fromMiddle.x - map.w * fromMiddle.y, map.w * fromMiddle.x + map.z * fromMiddle.y);
    float spacing = mapSize.z;
    float here = heightAt(m);
    float east = heightAt(m + vec2(spacing, 0.0));
    float north = heightAt(m + vec2(0.0, spacing));
    vec3 ground = normalize(vec3(2.0 * (here - east) / spacing, 2.0 * (here - north) / spacing, 1.0)); // slopes steeper than life
    vec2 across = normalize(map.zw); // the screen's x axis, on the map
    vec2 lightOnMap = vec2(across.x * light.x - across.y * light.y, across.y * light.x + across.x * light.y);
    vec3 sun = normalize(vec3(lightOnMap, 0.8));
    // How much more (or less) light a slope catches than flat ground would: the relief.
    float shade = clamp(0.5 + 1.4 * (dot(ground, sun) - sun.z), 0.0, 1.0);
    float high = clamp((here - 300.0) / 1600.0, 0.0, 1.0);

    float mapContour = 0.0;
#ifdef CONTOURS
    float level = here / 100.0; // a line every 100 m...
    float index = 1.0 - step(0.5, mod(floor(level + 0.5), 5.0)); // ...and every fifth, at each 500 m, stronger
    float width = fwidth(level) * (1.1 + 0.7 * index);
    mapContour = (1.0 - smoothstep(0.0, width, abs(fract(level + 0.5) - 0.5))) * (0.65 + 0.6 * index);
#endif

    // Fade out at the edges of the map, should the view ever reach them.
    vec2 reach = abs(m) / (0.5 * mapSize.xy * mapSize.z);
    float show = terrainShow * (1.0 - smoothstep(0.92, 1.0, max(reach.x, reach.y)));
    bright = mix(bright, 0.02 + 0.3 * shade * shade + 0.05 * high, show);
    contour = mix(contour, mapContour, show);
    accentCover = mix(accentCover, 0.32 * smoothstep(1350.0, 1600.0, here), show);
    accentShade = mix(accentShade, 0.55 + 0.45 * shade, show);
  }

  // Darker towards the corners, and quieter around the ball, where the drawing goes.
  vec2 f = (pixel - ball.xy) / unit;
  float calm = exp(-dot(f, f) / (0.3 + 0.25 * stage)); // 1 at the ball, falling away from it
  bright *= 0.75 + 0.25 * smoothstep(1.9, 0.5, length(p));
  bright *= 1.0 - (0.35 + 0.3 * stage) * calm;

  // Quieter behind the text too, so that it stays easy to read: fully within it, and fading
  // out over a short distance around it.
  vec2 outside = max(max(text.xy - pixel, pixel - text.zw), 0.0) / (0.25 * unit);
  float hush = exp(-dot(outside, outside));
  bright *= 1.0 - 0.45 * hush;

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

  float halo = ballShow * 0.06 * exp(-max(length(s) - outline, 0.0) * 4.0) * step(outline, length(s));
  bright = mix(bright + halo, ballBright, onBall);

  // The halftone screen. Each dot is a touch lighter than the ink around it.
  vec2 g2 = mat2(0.7071, 0.7071, -0.7071, 0.7071) * pixel / pitch;
  vec2 cell2 = fract(g2) - 0.5;
  float tone = clamp(bright, 0.0, 1.0);
  float radius = 0.56 * sqrt(tone) * (1.0 + 0.1 * (hash(floor(g2)) - 0.5));
  float blur = 0.8 / pitch;
  float inDot = 1.0 - smoothstep(radius - blur, radius + blur, length(cell2));
  vec3 colour = mix(inks(tone - 0.08), inks(tone + 0.1), inDot);

  // The globe, printed as a real screen prints a photograph: each dot takes the colour of the
  // patch of the Earth under its cell, averaged over that patch, and is one clean round dot of
  // that colour, sized by its brightness. (Worked out pixel by pixel instead, the photograph's
  // fine detail would make each dot ragged, and the raggedness crawl as the globe turns.)
  float photoShow = globeShow * earthShow * onBall;
  if (globeShow > 0.0) {
#ifdef CELL_LOOKUP
    vec2 middle = mat2(0.7071, -0.7071, 0.7071, 0.7071) * ((floor(g2) + 0.5) * pitch); // the cell's middle, in pixels
#else
    vec2 middle = pixel; // (without the extension, the best that can be done is pixel by pixel)
#endif
    vec3 earth = earthUnder(middle, 0.0);
    // (Every dot keeps some size, so the dark seas still show their blue.)
    float earthRadius = 0.6 * sqrt(0.15 + 0.85 * clamp(dot(earth, vec3(0.3, 0.59, 0.11)) * 1.3, 0.0, 1.0));
    float inEarthDot = 1.0 - smoothstep(earthRadius - blur, earthRadius + blur, length(cell2));
    // The paper between the dots is one smooth, dim tone (the photograph, much blurred, looked up
    // for every pixel): giving it each cell's colour too would show up the cells as a grid of
    // little squares.
    vec3 paper = earthUnder(pixel, 3.0) * 0.42;
    colour = mix(colour, mix(paper, min(earth * 1.15, vec3(1.0)), inEarthDot), photoShow);
  }

  // Off the ball: the contour lines, faint, and the accent ink's own screen.
  float open = (1.0 - onBall) * (1.0 - 0.85 * calm) * (1.0 - 0.8 * hush);
  colour = mix(colour, ink3, 0.17 * contour * open);
  vec2 ga = mat2(0.9659, 0.2588, -0.2588, 0.9659) * pixel / (pitch * 1.15);
  // (The accent clears right out of the quiet places: a few faint dots left there would only
  // read as specks.)
  float accentOpen = (1.0 - onBall) * (1.0 - smoothstep(0.15, 0.6, calm)) * (1.0 - smoothstep(0.2, 0.7, hush));
  float accentRadius = 0.56 * sqrt(accentCover * accentOpen);
  float inAccent = 1.0 - smoothstep(accentRadius - blur, accentRadius + blur, length(fract(ga) - 0.5));
  colour = mix(colour, accent * accentShade, 0.85 * inAccent);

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
  const has = (name: string) => gl.getExtension(name) !== null;
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT(has('OES_standard_derivatives'), has('EXT_shader_texture_lod'))));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  gl.useProgram(program);

  // One triangle big enough to cover the whole screen.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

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
    stir: uniform('stir'),
    text: uniform('text'),
    stage: uniform('stage'),
    terrainShow: uniform('terrainShow'),
    map: uniform('map'),
    earthShow: uniform('earthShow'),
  };
  gl.uniform1i(uniform('earthPhoto'), 0);
  gl.uniform1i(uniform('terrain'), 1);
  gl.uniform3f(uniform('mapSize'), TERRAIN.width, TERRAIN.height, TERRAIN.texel);

  // Both pictures arrive as images, after the page is up, and each fades in once it is there.
  // Neither is colour-corrected on the way to the graphics card: the map's colours are not
  // colours but numbers (its heights), which must arrive exactly as stored.
  let now = 0;
  const load = (unit: number, url: string, setUp: (image: HTMLImageElement) => void) => {
    const loaded = { at: -1 }; // when it arrived (seconds of animation time), once it has
    const image = new Image();
    image.onload = () => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      setUp(image);
      gl.activeTexture(gl.TEXTURE0);
      loaded.at = now;
    };
    image.src = import.meta.env.BASE_URL + url;
    return () => (loaded.at < 0 ? 0 : Math.min(1, (now - loaded.at) / FADE_IN));
  };

  // The map's heights: looked up pixel by pixel (the shader blends them itself; see heightAt).
  const mapShown = load(1, TERRAIN.url, (image) => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  });

  // The Earth's photograph: smoothed, with smaller copies for when it is shown small, and
  // wrapping round from east to west. (Its sides are powers of two, which WebGL 1 needs for both.)
  const earthShown = load(0, EARTH_PHOTO, (image) => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  });

  return ({ width, height, pixelRatio, time, plate, ball, globe, light, stir, text, stage, map }) => {
    now = time;
    const mapShow = mapShown();
    gl.uniform1f(at.terrainShow, mapShow);
    gl.uniform1f(at.earthShow, earthShown());
    const metres = map.metresPerPixel / pixelRatio;
    gl.uniform4f(at.map, map.x, map.y, Math.cos(map.angle) * metres, Math.sin(map.angle) * metres);
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(at.size, w, h);
    // (When a slow device draws the backdrop at a lower resolution, the dots grow rather than
    // shrink below four pixels apart, where they would break up into specks.)
    gl.uniform1f(at.pitch, Math.max(4, DOT_PITCH * pixelRatio));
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
    // The pointer pushes the flow the way it is moving, about as far as it travels in a fifth of
    // a second (in the shader's units, where half the shorter side of the page is 1), but never
    // more than half a unit.
    const unit = Math.min(width, height) / 2;
    let [pushX, pushY] = [(0.2 * 1.25 * stir.vx) / unit, (-0.2 * 1.25 * stir.vy) / unit];
    const push = Math.hypot(pushX, pushY);
    if (push > 0.5) [pushX, pushY] = [(pushX * 0.5) / push, (pushY * 0.5) / push];
    gl.uniform4f(at.stir, stir.x * pixelRatio, h - stir.y * pixelRatio, pushX, pushY);
    gl.uniform4f(
      at.text,
      text.x * pixelRatio,
      h - (text.y + text.height) * pixelRatio,
      (text.x + text.width) * pixelRatio,
      h - text.y * pixelRatio,
    );
    gl.uniform1f(at.stage, stage);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return mapShow;
  };
}
