// The map printed behind everything: the heart of the White Mountains, New Hampshire, from
// Moosilauke and Franconia Ridge in the west to the Presidential Range and the Carters in the
// east. Generated - do not edit.
//
// Heights are in `public/terrain/white-mountains.png`: red and green hold each point's height in metres
// (red the high byte, green the low). North is up; each pixel is 54.8 m across.
// From the Terrain Tiles on AWS Open Data (Mapzen Terrarium format; in the United States from
// USGS 3DEP), zoom 11, tiles x 615-619, y 741-744.

export const TERRAIN = {
  url: 'terrain/white-mountains.png',
  latitude: 44.2137, // of the middle of the map
  longitude: -71.4551,
  width: 1280, // pixels
  height: 1024,
  texel: 54.79, // metres across one pixel
  lowest: 122, // metres
  highest: 1916,
};

export interface Summit {
  name: string;
  feet: number; // its height, as the maps give it
  x: number; // metres east of the middle of the map
  y: number; // metres north of it
}

export const SUMMITS: Summit[] = [
  { name: 'Mt Washington', feet: 6288, x: 12080, y: 6273 },
  { name: 'Mt Adams', feet: 5799, x: 13012, y: 11916 },
  { name: 'Mt Jefferson', feet: 5716, x: 11039, y: 10053 },
  { name: 'Mt Monroe', feet: 5372, x: 10656, y: 4629 },
  { name: 'Mt Madison', feet: 5366, x: 14217, y: 12792 },
  { name: 'Mt Eisenhower', feet: 4760, x: 8355, y: 2986 },
  { name: 'Mt Pierce', feet: 4312, x: 7150, y: 1452 },
  { name: 'Carter Dome', feet: 4832, x: 21996, y: 5944 },
  { name: 'Wildcat A', feet: 4422, x: 20189, y: 5068 },
  { name: 'Mt Willey', feet: 4285, x: 2712, y: -3369 },
  { name: 'Mt Field', feet: 4340, x: 1726, y: -2000 },
  { name: 'Mt Tom', feet: 4051, x: 740, y: -356 },
  { name: 'Mt Carrigain', feet: 4700, x: 685, y: -13395 },
  { name: 'Mt Hancock', feet: 4420, x: -3041, y: -14491 },
  { name: 'Mt Hale', feet: 4054, x: -4520, y: 849 },
  { name: 'Mt Bond', feet: 4698, x: -6054, y: -6766 },
  { name: 'Bondcliff', feet: 4265, x: -6821, y: -8190 },
  { name: 'South Twin', feet: 4902, x: -7917, y: -2931 },
  { name: 'North Twin', feet: 4761, x: -8190, y: -1287 },
  { name: 'Galehead Mtn', feet: 4024, x: -9396, y: -3205 },
  { name: 'Mt Garfield', feet: 4500, x: -12409, y: -2986 },
  { name: 'Mt Lafayette', feet: 5260, x: -15093, y: -5889 },
  { name: 'Mt Lincoln', feet: 5089, x: -15093, y: -7204 },
  { name: 'Mt Liberty', feet: 4459, x: -14874, y: -10930 },
  { name: 'Mt Flume', feet: 4328, x: -13779, y: -11697 },
  { name: 'Cannon Mtn', feet: 4100, x: -19422, y: -6328 },
  { name: 'Mt Osceola', feet: 4340, x: -6437, y: -23530 },
  { name: 'Mt Moosilauke', feet: 4802, x: -29995, y: -21065 },
];
