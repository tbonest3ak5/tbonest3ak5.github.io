// The backdrop, printed as a halftone. Drawn on the graphics card (WebGL): every pixel works out
// how bright the picture is there, then which part of a halftone dot it falls in.
//
// The picture is a map: the White Mountains of New Hampshire, seen from
// above as the view tours its main peaks (see terrain.ts). The ground is lit like a relief model, fine
// contour lines follow its heights as on a printed map, and a second screen of dots in the
// accent ink, turned to 15 degrees as the second colour of a two-colour print would be, marks
// the ground above the treeline. Until the map has loaded there is only the dark paper; then
// the map fades in.
//
// Behind the photographs, the map is lit instead by a sun that rises and sets on a slow loop,
// as the mountains are at either end of the day: rose light on the slopes facing it and cool
// blue in the shadows, and, as the sun goes down, the shadow of the hills to the west climbing
// the mountains until only the high summits still glow - the alpenglow - before the deep blue
// of night. At sunrise the same happens the other way round: the summits catch the light first.
// The light comes from wherever the sun is on its arc; there the pointer does not move it, but
// picks out the contour lines near it in the light's colour.
//
// All of this stays quiet around the ball, where the drawing goes.
//
// Then, while the sphere is closed, the sphere itself as a softly lit ball. When the ball is a
// globe it shows the Earth instead - not printed, but as a sharp picture, the one thing in
// colour against the map: by day from NASA's photographs, and on its night side, its city lights.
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
  globe: {
    show: number; // how much of the globe's land to print
    turn: Mat3; // the turn from the globe's frame to the world
    flat: number; // 0..1: how far the globe is lit evenly, as a map is, rather than by its sun
    window: Window | null; // where the ball shows through, when it is a map (otherwise everywhere)
    detail: boolean; // whether the sharp map of North America is wanted (it is loaded the first time it is)
  };
  light: [number, number]; // where the light comes from, across the screen (x right, y up)
  pointer: { x: number; y: number }; // CSS pixels from the top left
  lamp: number; // 0..1: how much the pointer lights the map, like a lamp held over it (0 with no pointer)
  stage: number; // 0..1: how much to dim around the drawing, to give the flat drawing a quiet ground
  map: MapView; // which part of the map is in view
  // The sunrise-and-sunset loop: how much the map is lit by it (0..1), how far through the evening
  // it is (0 by day, about 0.5 at the alpenglow, 1 at night), and the sun's bearing (radians
  // clockwise from north).
  sky: { show: number; dusk: number; bearing: number };
}

/**
 * A rectangle with rounded corners, in CSS pixels: its middle, half its width and height, and the
 * radius of its corners. Zoomed in, the globe shows only through this: it starts as the ball's
 * own outline (a square with corners rounded all the way) and opens out into the map's plate.
 */
export interface Window {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  corner: number;
}

/** Draws a frame of the backdrop, and says how far the map has faded in (0..1). */
export type Backdrop = (frame: BackdropFrame) => number;

const FADE_IN = 2; // seconds for the map, or the Earth's photograph, to fade in once it has loaded
// The Earth's maps, both 2048 pixels wide: its colours by day (NASA's Blue Marble Next
// Generation, which shows the shallows of the sea as well as the land), and its city lights by
// night (red) packed with a mask of where there is water (green), from Solar System Scope's maps.
const EARTH_DAY = 'earth/day.jpg';
const EARTH_NIGHT_WATER = 'earth/night-water.png';
const EARTH_PHOTO_WIDTH = 2048;
// Zoomed in to the map, North America is drawn from a much sharper picture: a piece of the same
// Blue Marble (August 2004) at very nearly its full size, from 132 to 58 degrees west and from 22
// to 62 degrees north, 4096 x 2048 pixels (as large as every graphics card takes).
const EARTH_DETAIL = 'earth/america.jpg';
const DETAIL = { west: -132, east: -58, south: 22, north: 62, width: 4096 };

const DOT_PITCH = 5; // CSS pixels between neighbouring halftone dots

const VERTEX = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`;

// Two things WebGL 1 offers only as extensions, which nearly every device has: knowing how fast
// a value changes from one pixel to the next (for the contour lines), and choosing how blurred a
// copy of a picture to read (for the globe: see earthUnder). Without them, there are no contour
// lines, and the globe has a faint seam where the photograph's edges meet.
const FRAGMENT = (derivatives: boolean, textureLod: boolean) => `
${derivatives ? '#extension GL_OES_standard_derivatives : enable\n#define CONTOURS' : ''}
${textureLod ? '#extension GL_EXT_shader_texture_lod : enable\n#define CHOSEN_BLUR' : ''}
precision highp float;

const float CAMERA = 7.0;  // the camera's distance from the centre of the sphere, in its radii (as in view.ts)
const float PI = 3.14159265;
const float EARTH_TEXELS = ${EARTH_PHOTO_WIDTH.toFixed(1)}; // the photograph's width in pixels
const vec3 AIR = vec3(0.4, 0.65, 1.0); // the colour of the sky, seen from space
// Printed as a map: the tone of the darkest land, how much the photograph's light adds to it, and how
// strongly the hills' light and shade are laid over it; and the sea's tone, and what its depths add.
const vec3 PRINT_LAND = vec3(0.19, 0.42, 1.6);
const vec2 PRINT_SEA = vec2(0.045, 0.2);
// Where the sharper picture lies in the whole one (west, north, east, south, as fractions of its
// width and height), and its own pixels across a radian of longitude.
const vec4 DETAIL = vec4(${(DETAIL.west + 180) / 360}, ${(90 - DETAIL.north) / 180}, ${(DETAIL.east + 180) / 360}, ${(90 - DETAIL.south) / 180});
const float DETAIL_TEXELS = ${(DETAIL.width / (((DETAIL.east - DETAIL.west) * Math.PI) / 180)).toFixed(3)};

uniform vec2 size;         // device pixels
uniform float pitch;       // device pixels between dots
uniform float time;
uniform vec3 ink0, ink1, ink2, ink3, accent;
uniform vec3 ball;         // centre x, y (device pixels, from the bottom left), and pixels per sphere radius
uniform float ballShow;
uniform float globeShow;
uniform float globeFlat;   // 0..1: the globe lit evenly, as a map, rather than by its sun
uniform vec4 window;       // where the ball shows through: middle x, y (device pixels, from the bottom left), half width, half height
uniform vec2 windowCorner; // the radius of the window's corners (device pixels), and 1 if there is a window at all
uniform mat3 toGlobe;      // from the world to the globe's own frame (north is +y)
uniform sampler2D earthPhoto; // the Earth's colours, by longitude and latitude (west to east, north to south)
uniform sampler2D earthNight; // its city lights (red), and where there is water (green), the same way round
uniform float earthShow;   // 0..1: the photograph fading in once it has loaded
uniform sampler2D earthDetail; // the sharper picture of one region (see DETAIL)
uniform float detailShow;  // 0..1: it fading in once it has loaded
uniform vec2 light;
uniform vec2 pointer;      // device pixels, from the bottom left
uniform float lamp;        // 0..1: how much the map is lit from the pointer rather than from the ball's side
uniform float stage;
uniform sampler2D terrain; // the map's heights in metres: red the high byte, green the low (see terrain-data.ts)
uniform float terrainShow; // 0..1: the map fading in once it has loaded
uniform vec4 map;          // the middle of the view on the map (metres east and north of the map's middle), and the
                           // screen's x axis on the map: its direction times the metres across one device pixel
uniform vec3 mapSize;      // the map's width and height in pixels, and the metres across one of its pixels
uniform vec4 sky;          // how much the map is lit by the sunrise-and-sunset loop, how far through the evening, and the
                           // direction of the sun on the map (see BackdropFrame)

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

// The colour of the low sun's light through the evening (dusk 0..1): peach-rose by day, rose,
// the magenta-pink of the alpenglow, then purple and a fading violet.
vec3 sunColour(float dusk) {
  vec3 c = mix(vec3(1.0, 0.66, 0.60), vec3(1.0, 0.48, 0.62), smoothstep(0.1, 0.35, dusk));
  c = mix(c, vec3(0.94, 0.40, 0.74), smoothstep(0.35, 0.55, dusk));
  c = mix(c, vec3(0.66, 0.42, 0.90), smoothstep(0.55, 0.75, dusk));
  return mix(c, vec3(0.50, 0.40, 0.92), smoothstep(0.75, 0.9, dusk));
}

// The colour of the sky's light, in the shadows: violet-grey, indigo, then the deep blue of night.
vec3 skyColour(float dusk) {
  vec3 c = mix(vec3(0.48, 0.44, 0.66), vec3(0.38, 0.33, 0.76), smoothstep(0.2, 0.55, dusk));
  return mix(c, vec3(0.20, 0.27, 0.74), smoothstep(0.6, 1.0, dusk));
}

// The globe's sun: from the same side as the ball's light, but further round, low to the side.
vec3 globeSun() { return normalize(vec3(1.8 * light, 0.45)); }

// The Earth's colour, lit by its sun, under a pixel of the screen: followed along the
// camera's ray to the sphere, turned into longitude and latitude, and looked up in the
// photograph, averaged over just the patch of ground that one pixel covers - so it is as sharp
// as the screen allows, without shimmering. (Choosing the averaging by hand, where the extension
// allows, also avoids a seam down the line where the photograph's two edges meet.)
//
// It also gives what is printed there when the globe is a map (see main): how bright, how much
// it is water, and how strongly the hairline of a coast runs through.
vec3 earthUnder(vec2 at, out vec3 print) {
  vec2 s = (at - ball.xy) / ball.z;
  float outline = CAMERA / sqrt(CAMERA * CAMERA - 1.0);
  s *= min(1.0, 0.999 * outline / max(length(s), 1e-6)); // (just past the rim, the rim's own colour)
  vec3 ray = normalize(vec3(s, -CAMERA));
  float b = CAMERA * ray.z;
  float t0 = -b - sqrt(max(0.0, b * b - CAMERA * CAMERA + 1.0));
  vec3 n = normalize(vec3(0.0, 0.0, CAMERA) + t0 * ray);

  vec3 g = toGlobe * n;
  vec2 where = vec2(atan(g.x, g.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(g.y, -1.0, 1.0)) / PI);
#ifdef CHOSEN_BLUR
  // How many of the photograph's pixels one screen pixel spans: a pixel is 1 / ball.z of the
  // sphere's radius across, and more towards the rim, where the ground is seen at a slant.
  float lod = log2(max((EARTH_TEXELS / (2.0 * PI)) / ball.z / max(n.z, 0.15), 1.0));
  vec3 photo = texture2DLodEXT(earthPhoto, where, lod).rgb;
  vec2 night = texture2DLodEXT(earthNight, where, lod).rg;
#else
  vec3 photo = texture2D(earthPhoto, where).rgb;
  vec2 night = texture2D(earthNight, where).rg;
#endif
  float lights = night.r;
  float water = night.g;

  // Within the sharper picture's bounds, that instead (with a soft edge where they meet). There
  // the water is told by its colour - blue well above red and green - since the mask of water
  // is too coarse to follow its coasts.
  vec2 inDetail = (where - DETAIL.xy) / (DETAIL.zw - DETAIL.xy);
  vec2 edges = min(inDetail, 1.0 - inDetail);
  float useDetail = detailShow * smoothstep(0.0, 0.02, min(edges.x, edges.y));
  float relief = 0.0; // how much lighter or darker the ground is than the country round about: its hills' light and shade
  float coast = 0.0;  // how strongly the hairline of a coast runs through here
  if (useDetail > 0.0) {
#ifdef CHOSEN_BLUR
    float detailLod = log2(max(DETAIL_TEXELS / ball.z / max(n.z, 0.15), 1.0));
    vec3 sharp = texture2DLodEXT(earthDetail, inDetail, detailLod).rgb;
    if (globeFlat > 0.0) {
      relief = useDetail * dot(sharp - texture2DLodEXT(earthDetail, inDetail, detailLod + 4.0).rgb, vec3(0.2126, 0.7152, 0.0722));
#ifdef CONTOURS
      // The coast is the line along which the ground, a little out of focus, is just blue enough to be water.
      vec3 soft = texture2DLodEXT(earthDetail, inDetail, detailLod + 1.0).rgb;
      float blue = soft.b - max(soft.r, soft.g) - 0.075;
      coast = useDetail * (1.0 - smoothstep(0.85, 0.98, water)) * (1.0 - smoothstep(0.5, 1.3, abs(blue) / max(fwidth(blue), 1e-5)));
#endif
    }
#else
    vec3 sharp = texture2D(earthDetail, inDetail).rgb;
#endif
    photo = mix(photo, sharp, useDetail);
    // (Far out to sea the coarse mask is trusted: the deep water's colour is too dark to tell.)
    water = mix(water, max(smoothstep(0.03, 0.12, sharp.b - max(sharp.r, sharp.g)), smoothstep(0.85, 0.98, water)), useDetail);
  }

  // As a printed map: the land's tone is the photograph's own, evened out (so that desert and
  // forest are not far apart) with the light and shade of its hills laid back over it, and lifted
  // clear of the sea's, which is dark and nearly even; and a hairline where they meet (only
  // where the sharper picture is there to draw it from).
  float tone = dot(photo, vec3(0.2126, 0.7152, 0.0722));
  float landTone = PRINT_LAND.x + PRINT_LAND.y * (1.0 - exp(-3.5 * (tone - relief))) + PRINT_LAND.z * relief;
  print = vec3(mix(landTone, PRINT_SEA.x + PRINT_SEA.y * tone, water), water, coast);

  // Graded, as a modern photograph would be: the land a little less saturated, with a gentle
  // curve that deepens its darks; and the sea a little darker and cooler, so that the land
  // stands out from it while the shallows along the coasts still show.
  float grey = dot(photo, vec3(0.2126, 0.7152, 0.0722));
  vec3 land = pow(mix(vec3(grey), photo, 0.82), vec3(1.12));
  vec3 sea = pow(photo, vec3(1.15)) * vec3(0.55, 0.8, 0.85);
  photo = mix(land, sea, water);

  // Lit by the sun, from well round to one side, so that part of the globe is always in night:
  // a soft edge between day and night, then darkness.
  vec3 sun = globeSun();
  float facing = dot(n, sun);
  // As a map, it is daylight everywhere, and evenly lit.
  float day = mix(smoothstep(-0.1, 0.25, facing), 1.0, globeFlat);
  float lit = mix(0.3 + 0.7 * max(facing, 0.0), 0.8, globeFlat);
  vec3 colour = photo * (0.015 + 1.35 * day * lit);

  // At night, the cities: warm, and only where the sun has set.
  colour += (1.0 - globeFlat) * (1.0 - smoothstep(-0.2, 0.05, facing)) * pow(lights, 1.2) * vec3(1.0, 0.72, 0.4) * 2.2;

  // The air, seen edge-on near the rim: a thin blue haze, bright on the day side.
  float edgeOn = pow(1.0 - max(n.z, 0.0), 3.0);
  colour = mix(colour, AIR * day, 0.6 * edgeOn * (1.0 - globeFlat));
  return colour;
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
  vec3 accentInk = accent;
  vec3 tint = vec3(1.0);      // the colour of the light on the dots...
  vec3 paperTint = vec3(1.0); // ...and on the paper between them
  vec3 contourInk = ink3;     // the contour lines' colour, and how much stronger than usual they are
  float contourLift = 0.0;

  // The map. Find where this pixel falls on it, then light the ground - from a lamp held a
  // little above the page at the pointer, or, with no pointer, from the ball's side - draw
  // contours every 100 m - every fifth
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
    // The lamp lights each slope from the pointer's direction - a little more steeply close
    // beneath it, but never from straight overhead, which would leave the ground flat - so the
    // slopes facing it catch the light wherever on the page it is.
    vec2 toLamp = (pointer - pixel) / unit;
    float lampFar = length(toLamp);
    vec2 fromLamp = toLamp / max(lampFar, 0.0001) * (0.8 + 0.2 * smoothstep(0.0, 0.5, lampFar));
    vec2 side = mix(light, fromLamp, lamp);
    vec2 lightOnMap = vec2(across.x * side.x - across.y * side.y, across.y * side.x + across.x * side.y);

    // The loop's sun lights the map from its bearing - lower, and so more raking, as the evening
    // goes on - and the pointer does not move it.
    float dusk = clamp(sky.y, 0.0, 1.0);
    vec2 sunOnMap = sky.zw * mix(0.9, 1.7, smoothstep(0.0, 0.5, dusk));
    lightOnMap = mix(lightOnMap, sunOnMap, sky.x);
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
    float pool = 0.04 * lamp * exp(-lampFar * lampFar / 0.2); // a little brighter right under the lamp
    bright = 0.02 + 0.3 * shade * shade + 0.05 * high + pool;
    accentCover = 0.32 * smoothstep(1350.0, 1600.0, here);
    accentShade = 0.55 + 0.45 * shade;

    // Lit by the loop's sun. It reaches only the ground above the shadow line, which climbs from
    // below the valleys to above Washington as the sun sets; there it lights the slopes facing it
    // in its own warm colour. Everywhere else is lit by the sky alone: softly, from high up, and
    // blue. The accent ink becomes the glow on the high sunlit ground.
    if (sky.x > 0.0) {
      float line = mix(-300.0, 2050.0, smoothstep(0.22, 0.78, dusk));
      float sunlit = smoothstep(line - 70.0, line + 70.0, here) * (1.0 - smoothstep(0.78, 0.95, dusk));
      float lit = smoothstep(0.5, 0.95, shade);
      vec3 skyLight = normalize(vec3(lightOnMap * 0.6, 1.0));
      float skyShade = clamp(0.5 + 1.4 * (dot(ground, skyLight) - skyLight.z), 0.0, 1.0);
      float warm = 0.03 + 0.34 * shade * shade + 0.06 * high;
      float cool = 0.03 + 0.27 * skyShade * skyShade + 0.05 * high;
      vec3 sunTint = mix(vec3(1.0), sunColour(dusk) * 1.3, 0.35 + 0.65 * lit);
      bright = mix(bright, mix(cool, warm, sunlit) + pool, sky.x);
      tint = mix(vec3(1.0), mix(skyColour(dusk) * 1.7, sunTint, sunlit), sky.x);
      paperTint = mix(vec3(1.0), skyColour(dusk) * 1.3, 0.6 * sky.x);
      accentCover = mix(accentCover, 0.24 * sunlit * smoothstep(1100.0, 1600.0, here) * lit, sky.x);
      accentInk = mix(accent, sunColour(dusk), sky.x);
      accentShade = mix(accentShade, 0.6 + 0.4 * shade, sky.x);
      // Near the pointer, the contour lines come up in the light's colour.
      contourLift = sky.x * lamp * exp(-lampFar * lampFar / 0.12);
      contourInk = mix(ink3, min(sunColour(dusk) * 1.2, vec3(1.0)), contourLift);
    }
    bright *= show;
    contour = mapContour * show;
    accentCover *= show;
  }

  // Darker towards the corners, and quieter around the ball, where the drawing goes.
  vec2 f = (pixel - ball.xy) / unit;
  float calm = exp(-dot(f, f) / (0.3 + 0.25 * stage)); // 1 at the ball, falling away from it
  bright *= 0.75 + 0.25 * smoothstep(1.9, 0.5, length(p));
  bright *= 1.0 - (0.35 + 0.3 * stage) * calm;

  // The ball. Follow the ray from the camera through this pixel to where it meets the sphere,
  // in perspective just as the drawing on top is.
  vec2 s = (pixel - ball.xy) / ball.z;
  float outline = CAMERA / sqrt(CAMERA * CAMERA - 1.0);
  float onBall = (1.0 - smoothstep(outline - 1.5 / ball.z, outline, length(s))) * ballShow;
  if (windowCorner.y > 0.5) {
    // Zoomed in, the ball shows only through its window (the distance to a rounded rectangle).
    vec2 q = abs(pixel - window.xy) - window.zw + windowCorner.x;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - windowCorner.x;
    onBall *= 1.0 - smoothstep(-0.75, 0.75, d);
  }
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
  // (The light's colour is the map's: the ball keeps its own inks.)
  tint = mix(tint, vec3(1.0), onBall);
  paperTint = mix(paperTint, vec3(1.0), onBall);
  vec3 colour = mix(inks(tone - 0.08) * paperTint, min(inks(tone + 0.1) * tint, vec3(1.0)), inDot);

  // The globe is the one thing not printed through the screen: a sharp, lit photograph of the
  // Earth, set in front of the printed map. (Screened like everything else, it ran into the dots
  // of the map behind it, and its coarse dots blurred the coastlines.)
  float photoShow = globeShow * earthShow * onBall;
  if (globeShow > 0.0) {
    // Just beyond its edge, a faint glow of air, brighter on the sunlit side (and none on the map,
    // where the ball, zoomed in, reaches past the screen).
    float beyond = max(length(s) - outline, 0.0);
    vec3 edge = vec3(s / max(length(s), 1e-6), 0.0);
    float sunlit = smoothstep(-0.3, 0.5, dot(edge, globeSun()));
    float glow = exp(-beyond * 22.0) * (0.05 + 0.95 * sunlit) * globeShow * earthShow * ballShow * (1.0 - smoothstep(0.0, 0.12, globeFlat));
    colour = mix(colour, AIR, 0.4 * glow);
    // (The globe is worked out only where it shows, not for the whole screen.)
    if (photoShow > 0.0) {
      vec3 print;
      vec3 earth = earthUnder(pixel, print);
      if (globeFlat > 0.0) {
        // Zoomed in to the map, the photograph gives way to a print of it: in the page's inks,
        // through the page's screen (the inks follow the tone closely, and the dots only lighten
        // it a touch, so the coasts stay sharp), with the coasts drawn in.
        float printTone = clamp(print.x, 0.0, 1.0);
        float printRadius = 0.56 * sqrt(printTone) * (1.0 + 0.1 * (hash(floor(g2)) - 0.5));
        float inPrintDot = 1.0 - smoothstep(printRadius - blur, printRadius + blur, length(cell2));
        vec3 printed = mix(inks(printTone - 0.08), min(inks(printTone + 0.1), vec3(1.0)), inPrintDot);
        printed = mix(printed, ink3, 0.75 * print.z);
        earth = mix(earth, printed, globeFlat);
      }
      colour = mix(colour, earth, photoShow);
    }
  }

  // Off the ball: the contour lines, faint, and the accent ink's own screen.
  float open = (1.0 - onBall) * (1.0 - 0.85 * calm);
  colour = mix(colour, contourInk * mix(vec3(1.0), tint, 0.5 * (1.0 - contourLift)), (0.17 + 0.4 * contourLift) * contour * open);
  vec2 ga = mat2(0.9659, 0.2588, -0.2588, 0.9659) * pixel / (pitch * 1.15);
  // (The accent clears right out of the quiet places: a few faint dots left there would only
  // read as specks.)
  float accentOpen = (1.0 - onBall) * (1.0 - smoothstep(0.15, 0.6, calm));
  float accentRadius = 0.56 * sqrt(accentCover * accentOpen);
  float inAccent = (1.0 - smoothstep(accentRadius - blur, accentRadius + blur, length(fract(ga) - 0.5)))
    * smoothstep(0.0, blur, accentRadius); // (a dot of no size leaves no speck at its centre)
  colour = mix(colour, accentInk * accentShade, 0.85 * inAccent);

  // Grain, on the paper only. (On the globe's dark, even sea it showed as a faint grid of specks.)
  colour += (hash(pixel + fract(t) * 97.0) - 0.5) * 0.02 * (1.0 - photoShow);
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
    globeFlat: uniform('globeFlat'),
    window: uniform('window'),
    windowCorner: uniform('windowCorner'),
    toGlobe: uniform('toGlobe'),
    light: uniform('light'),
    pointer: uniform('pointer'),
    lamp: uniform('lamp'),
    stage: uniform('stage'),
    terrainShow: uniform('terrainShow'),
    map: uniform('map'),
    earthShow: uniform('earthShow'),
    sky: uniform('sky'),
  };
  gl.uniform1i(uniform('earthPhoto'), 0);
  gl.uniform1i(uniform('terrain'), 1);
  gl.uniform1i(uniform('earthNight'), 2);
  gl.uniform1i(uniform('earthDetail'), 3);
  const detailShowAt = uniform('detailShow');
  gl.uniform3f(uniform('mapSize'), TERRAIN.width, TERRAIN.height, TERRAIN.texel);

  // Both pictures arrive as images, after the page is up, and each fades in once it is there.
  // Neither is colour-corrected on the way to the graphics card: the map's colours are not
  // colours but numbers (its heights), which must arrive exactly as stored.
  let now = 0;
  const load = (unit: number, url: string, setUp: (image: HTMLImageElement) => void) => {
    const loaded: { at: number | null } = { at: null }; // when it arrived (seconds of animation time), once it has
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
    return () => (loaded.at === null ? 0 : Math.min(1, (now - loaded.at) / FADE_IN));
  };

  // The map's heights: looked up pixel by pixel (the shader blends them itself; see heightAt).
  const mapShown = load(1, TERRAIN.url, (image) => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  });

  // The Earth's maps: smoothed, with smaller copies for when they are shown small, and wrapping
  // round from east to west. (Their sides are powers of two, which WebGL 1 needs for both.)
  const earthMap = (image: HTMLImageElement) => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  const dayShown = load(0, EARTH_DAY, earthMap);
  const nightShown = load(2, EARTH_NIGHT_WATER, earthMap);
  const earthShown = () => Math.min(dayShown(), nightShown()); // (the globe waits for both)
  // The sharp map: loaded only when first wanted, and kept to its own bounds.
  let detailShown: (() => number) | null = null;
  const loadDetail = () =>
    load(3, EARTH_DETAIL, (image) => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });

  return ({ width, height, pixelRatio, time, plate, ball, globe, light, pointer, lamp, stage, map, sky }) => {
    now = time;
    const mapShow = mapShown();
    gl.uniform1f(at.terrainShow, mapShow);
    gl.uniform1f(at.earthShow, earthShown());
    if (globe.detail && !detailShown) detailShown = loadDetail();
    gl.uniform1f(detailShowAt, detailShown ? detailShown() : 0);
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
    gl.uniform1f(at.globeFlat, globe.flat);
    const win = globe.window;
    if (win) {
      gl.uniform4f(at.window, win.x * pixelRatio, h - win.y * pixelRatio, win.halfWidth * pixelRatio, win.halfHeight * pixelRatio);
      gl.uniform2f(at.windowCorner, win.corner * pixelRatio, 1);
    } else {
      gl.uniform2f(at.windowCorner, 0, 0);
    }
    // GLSL reads matrices column by column, so handing it our row-by-row turn from the globe's
    // frame to the world gives it the transpose: the turn from the world to the globe's frame.
    gl.uniformMatrix3fv(at.toGlobe, false, globe.turn);
    gl.uniform2f(at.light, light[0], light[1]);
    gl.uniform2f(at.pointer, pointer.x * pixelRatio, h - pointer.y * pixelRatio);
    gl.uniform1f(at.lamp, lamp);
    gl.uniform1f(at.stage, stage);
    gl.uniform4f(at.sky, sky.show, sky.dusk, Math.sin(sky.bearing), Math.cos(sky.bearing));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return mapShow;
  };
}
