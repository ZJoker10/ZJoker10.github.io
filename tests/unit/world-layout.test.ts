import { describe, expect, it } from 'vitest';
import {
  GEAR_SPOTS,
  ISLAND,
  STATION_ACCENT,
  STATION_ORDER,
  STATION_POS,
  mapToPixels,
  terrainHeight,
  zoneNameAt,
} from '../../src/world/terrain';

const slugNames: Record<string, string> = {
  about: 'About Me',
  'robot-arm': 'Robot Arm',
  'control-rig': 'Control Rig',
  'satellite-dish': 'Satellite Dish',
  'ops-tower': 'Ops Tower',
  arcade: 'Arcade Cabinet',
  'study-terminal': 'Study Terminal',
};

describe('island layout constants', () => {
  it('has coordinates, accents and names for all seven stations', () => {
    expect(STATION_ORDER).toHaveLength(7);
    for (const slug of STATION_ORDER) {
      expect(STATION_POS[slug]).toBeDefined();
      expect(STATION_ACCENT[slug]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(slugNames[slug]).toBeTruthy();
    }
    expect(new Set(STATION_ORDER).size).toBe(7);
  });

  it('places every station and gear inside the walkable disc, clear of each other and the plaza center', () => {
    for (const slug of STATION_ORDER) {
      const p = STATION_POS[slug]!;
      const r = Math.hypot(p.x, p.z);
      if (slug === 'about') {
        // The About Me station sits at the centre of the plaza.
        expect(r).toBe(0);
        continue;
      }
      expect(r).toBeGreaterThan(ISLAND.plazaRadius + 2);
      // Station pads may straddle the outer walk boundary; the interact radius
      // still lets the rover reach every pad from inside the disc.
      expect(r).toBeLessThanOrEqual(ISLAND.maxWalkRadius + 0.5);
    }
    for (let i = 0; i < STATION_ORDER.length; i++) {
      for (let j = i + 1; j < STATION_ORDER.length; j++) {
        const a = STATION_POS[STATION_ORDER[i]!]!;
        const b = STATION_POS[STATION_ORDER[j]!]!;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(10);
      }
    }
    expect(GEAR_SPOTS).toHaveLength(5);
    for (const g of GEAR_SPOTS) {
      expect(Math.hypot(g.x, g.z)).toBeLessThan(ISLAND.maxWalkRadius - 0.5);
      for (const slug of STATION_ORDER) {
        const s = STATION_POS[slug]!;
        expect(Math.hypot(g.x - s.x, g.z - s.z)).toBeGreaterThan(2.5);
      }
    }
  });

  it('terrain is flat on the plateau and drops toward the sea beyond the shore', () => {
    expect(ISLAND.seaLevel).toBeLessThan(0);
    expect(ISLAND.seaFloor).toBeLessThan(ISLAND.seaLevel);
    for (const [x, z] of [
      [0, 0],
      [10, 10],
      [-15, 5],
      [0, 23],
    ] as const) {
      expect(terrainHeight(x, z)).toBeCloseTo(0, 6);
    }
    expect(terrainHeight(ISLAND.shoreRadius + 14, 0)).toBeLessThan(0);
    expect(terrainHeight(60, 60)).toBeGreaterThanOrEqual(ISLAND.seaFloor - 0.01);
  });

  it('zones resolve to station names near pads, Plaza at the center and named regions elsewhere', () => {
    expect(zoneNameAt(0, 0, slugNames)).toBe('About Me');
    expect(zoneNameAt(0, 6.2, slugNames)).toBe('Plaza');
    expect(zoneNameAt(STATION_POS['robot-arm']!.x, STATION_POS['robot-arm']!.z, slugNames)).toBe('Robot Arm');
    expect(zoneNameAt(0, -18, slugNames)).toBe('North Shore');
    expect(zoneNameAt(18, 0, slugNames)).toBe('East Meadow');
    expect(zoneNameAt(-18, 0, slugNames)).toBe('West Meadow');
    expect(zoneNameAt(0, 18, slugNames)).toBe('South Ridge');
  });

  it('maps world coordinates onto the minimap consistently', () => {
    const center = mapToPixels(0, 0);
    expect(center).toEqual({ x: 160, y: 160 });
    const north = mapToPixels(0, -40);
    expect(north.x).toBeCloseTo(160, 6);
    expect(north.y).toBeCloseTo(0, 6);
    const east = mapToPixels(40, 0);
    expect(east.x).toBeCloseTo(320, 6);
    expect(east.y).toBeCloseTo(160, 6);
    for (const slug of STATION_ORDER) {
      const p = mapToPixels(STATION_POS[slug]!.x, STATION_POS[slug]!.z);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(320);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(320);
    }
  });
});
