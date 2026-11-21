// Where a point of the map is on the Earth, written as a chart would write it.
//
// The map was cut from Web Mercator tiles (see terrain-data.ts), and its metres are the
// projection's, scaled to their true size at the map's middle: one of the map's metres north or
// east is 1 / cos(the middle's latitude) metres on the projection. Undoing that scaling, and then
// the projection itself, gives the latitude and longitude.

import { TERRAIN } from './terrain-data';

const EARTH = 6378137; // metres: the radius of the Earth that the projection uses
const RADIANS = Math.PI / 180;
const stretch = 1 / Math.cos(TERRAIN.latitude * RADIANS);
const middleNorthing = EARTH * Math.log(Math.tan(Math.PI / 4 + (TERRAIN.latitude * RADIANS) / 2));

/** The latitude and longitude (degrees) of a point of the map (metres east and north of its middle). */
export function onEarth(x: number, y: number): [number, number] {
  const northing = middleNorthing + y * stretch;
  const latitude = (2 * Math.atan(Math.exp(northing / EARTH)) - Math.PI / 2) / RADIANS;
  const longitude = TERRAIN.longitude + (x * stretch) / EARTH / RADIANS;
  return [latitude, longitude];
}

/**
 * A latitude and longitude in degrees and minutes, to a tenth of a minute, as on a topographic
 * map or a hiker's GPS: 44°12.8′N 71°27.3′W. (A tenth of a minute is about 185 m north to south
 * here, and 133 m east to west.)
 */
export function inMinutes(latitude: number, longitude: number): string {
  const part = (degrees: number, positive: string, negative: string) => {
    const tenths = Math.round(Math.abs(degrees) * 600); // in tenths of a minute
    const minutes = ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
    return `${Math.floor(tenths / 600)}°${minutes}′${degrees < 0 ? negative : positive}`;
  };
  return `${part(latitude, 'N', 'S')} ${part(longitude, 'E', 'W')}`;
}
