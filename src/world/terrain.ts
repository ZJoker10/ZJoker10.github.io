/**
 * Island layout shared by the 3D world, minimap and tests.
 * The walkable plateau is flat at y = 0; outside `ISLAND.plateauRadius`
 * the terrain slopes down to the sea floor.
 */

export const ISLAND = {
  plateauRadius: 25,
  shoreRadius: 35,
  seaLevel: -1.15,
  seaFloor: -2.8,
  /** Soft clamp for the rover so it never drives into the sea. */
  maxWalkRadius: 23.6,
  plazaRadius: 4.4,
  padRadius: 3.3,
  stationInteractRadius: 3.6,
} as const;

export interface StationCoord {
  x: number;
  z: number;
}

/** XZ positions on the plateau (y is always 0). */
export const STATION_POS: Record<string, StationCoord> = {
  about: { x: 0, z: 0 },
  'robot-arm': { x: -16, z: -12 },
  'control-rig': { x: -22, z: 8 },
  'satellite-dish': { x: 16, z: -12 },
  'ops-tower': { x: 22, z: 8 },
  arcade: { x: -8, z: 22 },
  'study-terminal': { x: 8, z: 22 },
};

export const STATION_ORDER = [
  'about',
  'robot-arm',
  'control-rig',
  'satellite-dish',
  'ops-tower',
  'arcade',
  'study-terminal',
] as const;

/** Accent colours from the Cyanotype Workshop palette. */
export const STATION_ACCENT: Record<string, string> = {
  about: '#f4f1e8',
  'robot-arm': '#ffd93d',
  'control-rig': '#ff6b6b',
  'satellite-dish': '#00e5ff',
  'ops-tower': '#ffd93d',
  arcade: '#ff6b6b',
  'study-terminal': '#00e5ff',
};

export interface GearSpot {
  x: number;
  z: number;
  hint: string;
}

/** Five golden gears hidden around the island. */
export const GEAR_SPOTS: GearSpot[] = [
  { x: -10, z: 3, hint: 'near the plaza path west' },
  { x: 12, z: 5, hint: 'east meadow' },
  { x: -2, z: -19, hint: 'north shore' },
  { x: -14.5, z: 15.5, hint: 'south-west ridge' },
  { x: 19, z: -2, hint: 'east path' },
];

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** Visual terrain height (the rover only walks the flat plateau). */
export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= ISLAND.plateauRadius) return 0;
  if (r >= ISLAND.shoreRadius) return ISLAND.seaFloor;
  const t = (r - ISLAND.plateauRadius) / (ISLAND.shoreRadius - ISLAND.plateauRadius);
  const base = ISLAND.seaFloor * smoothstep(t);
  const bump = Math.sin(x * 0.37) * Math.cos(z * 0.31) * 0.38 * Math.sin(t * Math.PI);
  return base + bump;
}

export function zoneNameAt(x: number, z: number, stationNames: Record<string, string>): string {
  for (const slug of STATION_ORDER) {
    const pos = STATION_POS[slug]!;
    if (Math.hypot(x - pos.x, z - pos.z) <= 5.4) {
      return stationNames[slug] ?? 'Plaza';
    }
  }
  const r = Math.hypot(x, z);
  if (r <= ISLAND.plazaRadius + 2.5) return 'Plaza';
  const angle = Math.atan2(x, -z); // 0 = north
  if (angle > -Math.PI / 4 && angle <= Math.PI / 4) return 'North Shore';
  if (angle > Math.PI / 4 && angle <= (3 * Math.PI) / 4) return 'East Meadow';
  if (angle < -Math.PI / 4 && angle >= (-3 * Math.PI) / 4) return 'West Meadow';
  return 'South Ridge';
}

/** Convert an XZ position to minimap pixels. */
export function mapToPixels(x: number, z: number, size = 320, worldRadius = 40): { x: number; y: number } {
  return {
    x: size / 2 + (x / worldRadius) * (size / 2),
    y: size / 2 + (z / worldRadius) * (size / 2),
  };
}
