import { describe, expect, it } from 'vitest';
import {
  MOVE_KEYS,
  clampVector,
  movementFromKeys,
  shouldPreventKeyDefault,
} from '../../src/world/controls';
import {
  PROP_SPECS,
  propKinds,
  propResetPose,
} from '../../src/world/props';
import {
  SAFE_SPAWNS,
  createStuckTracker,
  nearestSafeSpawn,
} from '../../src/world/recovery';
import { detectQuality, qualitySettings } from '../../src/world/quality';
import { ISLAND, STATION_POS } from '../../src/world/terrain';

const keysOf = (...codes: string[]) => {
  const set = new Set(codes);
  return (code: string) => set.has(code);
};

describe('arrow keys mirror WASD', () => {
  const pairs: [string, string][] = [
    ['KeyW', 'ArrowUp'],
    ['KeyS', 'ArrowDown'],
    ['KeyA', 'ArrowLeft'],
    ['KeyD', 'ArrowRight'],
  ];

  it('maps each arrow to exactly the same movement as its WASD twin', () => {
    for (const [wasd, arrow] of pairs) {
      expect(movementFromKeys(keysOf(arrow))).toEqual(movementFromKeys(keysOf(wasd)));
    }
  });

  it('handles combined and mixed keys identically', () => {
    const wasdCombo = movementFromKeys(keysOf('KeyW', 'KeyD'));
    const arrowCombo = movementFromKeys(keysOf('ArrowUp', 'ArrowRight'));
    const mixed = movementFromKeys(keysOf('ArrowUp', 'KeyD'));
    expect(wasdCombo).toEqual({ moveX: 1, moveZ: 1, boost: false, brake: false, jump: false });
    expect(arrowCombo).toEqual(wasdCombo);
    expect(mixed).toEqual(wasdCombo);
    // Opposite keys cancel out.
    expect(movementFromKeys(keysOf('ArrowUp', 'KeyS')).moveZ).toBe(0);
  });

  it('keeps boost, brake and jump on their own keys', () => {
    expect(movementFromKeys(keysOf('ShiftLeft')).boost).toBe(true);
    expect(movementFromKeys(keysOf('ShiftRight')).boost).toBe(true);
    expect(movementFromKeys(keysOf('ControlLeft')).brake).toBe(true);
    expect(movementFromKeys(keysOf('KeyB')).brake).toBe(true);
    expect(movementFromKeys(keysOf('Space')).jump).toBe(true);
  });

  it('lists all movement keys including arrows', () => {
    for (const [, arrow] of pairs) expect(MOVE_KEYS).toContain(arrow);
    for (const [wasd] of pairs) expect(MOVE_KEYS).toContain(wasd);
  });

  it('normalises diagonal movement without shortening single axes', () => {
    expect(clampVector(1, 0)).toEqual({ x: 1, z: 0 });
    const d = clampVector(1, 1);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 5);
  });

  it('only prevents default on arrows/space when the world is focused and unblocked', () => {
    const open = { worldActive: true, typing: false, interactiveActivation: false };
    expect(shouldPreventKeyDefault('ArrowUp', open)).toBe(true);
    expect(shouldPreventKeyDefault('ArrowLeft', open)).toBe(true);
    expect(shouldPreventKeyDefault('Space', open)).toBe(true);
    expect(shouldPreventKeyDefault('KeyW', open)).toBe(false);
    expect(shouldPreventKeyDefault('ArrowUp', { ...open, worldActive: false })).toBe(false);
    expect(shouldPreventKeyDefault('ArrowUp', { ...open, typing: true })).toBe(false);
    expect(shouldPreventKeyDefault('ArrowUp', { ...open, interactiveActivation: true })).toBe(false);
    expect(shouldPreventKeyDefault('Space', { ...open, interactiveActivation: true })).toBe(false);
  });
});

describe('respawn + stuck recovery', () => {
  it('offers safe spawns inside the walkable disc and clear of every station pad', () => {
    expect(SAFE_SPAWNS.length).toBeGreaterThanOrEqual(6);
    for (const s of SAFE_SPAWNS) {
      expect(Math.hypot(s.x, s.z)).toBeLessThan(ISLAND.maxWalkRadius - 1);
      for (const slug of Object.keys(STATION_POS)) {
        const p = STATION_POS[slug]!;
        expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(ISLAND.padRadius + 1);
      }
    }
  });

  it('picks the nearest safe spawn, not the origin blindly', () => {
    const nearArcade = nearestSafeSpawn(-4.4, 13.2);
    expect(nearArcade.label).toBe('Arcade approach');
    const nearOps = nearestSafeSpawn(13.2, 7.2);
    expect(nearOps.label).toBe('Ops Tower approach');
    const second = nearestSafeSpawn(SAFE_SPAWNS[3]!.x, SAFE_SPAWNS[3]!.z);
    expect(second).toBe(SAFE_SPAWNS[3]);
  });

  it('suggests respawn once after pushing without moving, then re-arms after moving', () => {
    const tracker = createStuckTracker(0, 0, { threshold: 1, minMove: 0.25 });
    let suggested = 0;
    // Push against a wall: position never changes.
    for (let i = 0; i < 30; i++) {
      const r = tracker.update({ x: 0, z: 0, input: true, dt: 0.1 });
      if (r.suggest) suggested++;
    }
    expect(suggested).toBe(1);

    // Move away: tracker resets.
    tracker.update({ x: 1, z: 0, input: true, dt: 0.1 });
    for (let i = 0; i < 15; i++) {
      const r = tracker.update({ x: 1, z: 0, input: true, dt: 0.1 });
      if (r.suggest) suggested++;
    }
    expect(suggested).toBe(2);
  });

  it('does not accuse a parked rover or one that is moving', () => {
    const tracker = createStuckTracker(0, 0, { threshold: 0.5, minMove: 0.25 });
    for (let i = 0; i < 20; i++) {
      expect(tracker.update({ x: 0, z: 0, input: false, dt: 0.1 }).suggest).toBe(false);
    }
    for (let i = 0; i < 20; i++) {
      expect(tracker.update({ x: i * 0.1, z: 0, input: true, dt: 0.1 }).suggest).toBe(false);
    }
  });

  it('manual reset clears stuck state', () => {
    const tracker = createStuckTracker(0, 0, { threshold: 0.3 });
    for (let i = 0; i < 10; i++) tracker.update({ x: 0, z: 0, input: true, dt: 0.1 });
    tracker.reset(5, 5);
    expect(tracker.update({ x: 5, z: 5, input: true, dt: 0.1 }).suggest).toBe(false);
  });
});

describe('dynamic props layout + reset', () => {
  it('includes crates, barrels, cones and robot parts', () => {
    const kinds = propKinds();
    expect(kinds).toEqual(expect.arrayContaining(['crate', 'barrel', 'cone', 'part']));
    expect(PROP_SPECS.length).toBeGreaterThanOrEqual(14);
  });

  it('places props inside the walkable disc and near the plaza/roads', () => {
    for (const p of PROP_SPECS) {
      expect(Math.hypot(p.x, p.z)).toBeLessThan(ISLAND.maxWalkRadius - 1);
      expect(Math.hypot(p.x, p.z)).toBeGreaterThan(ISLAND.plazaRadius - 1);
      expect(p.restY).toBeGreaterThan(0);
    }
  });

  it('produces a deterministic reset pose for every prop', () => {
    for (const spec of PROP_SPECS) {
      const a = propResetPose(spec);
      const b = propResetPose(spec);
      expect(a).toEqual(b);
      expect(a).toEqual({ x: spec.x, y: spec.restY + 0.12, z: spec.z, qx: 0, qy: 0, qz: 0, qw: 1 });
    }
  });
});

describe('graphics quality presets', () => {
  it('Low reduces shadows, particles, pixel ratio and props compared with High', () => {
    const low = qualitySettings('low');
    const high = qualitySettings('high');
    expect(low.shadows).toBe(false);
    expect(high.shadows).toBe(true);
    expect(low.maxPixelRatio).toBeLessThan(high.maxPixelRatio);
    expect(low.ambientParticles).toBeLessThan(high.ambientParticles);
    expect(low.effectParticles).toBeLessThan(high.effectParticles);
    expect(low.maxProps).toBeLessThan(high.maxProps);
    expect(low.shadowMapSize).toBeLessThan(high.shadowMapSize);
    expect(low.maxProps).toBeLessThan(PROP_SPECS.length);
    expect(high.maxProps).toBeGreaterThanOrEqual(PROP_SPECS.length);
  });

  it('auto-selects Low on weak, small, touch or reduced-motion devices', () => {
    expect(detectQuality({ isSmall: true })).toBe('low');
    expect(detectQuality({ coarsePointer: true })).toBe('low');
    expect(detectQuality({ reducedMotion: true })).toBe('low');
    expect(detectQuality({ hardwareConcurrency: 4 })).toBe('low');
    expect(detectQuality({ deviceMemory: 4 })).toBe('low');
    expect(detectQuality({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe('high');
  });

  it('lets an explicit stored choice override auto-detection', () => {
    expect(detectQuality({ stored: 'high', isSmall: true, hardwareConcurrency: 2 })).toBe('high');
    expect(detectQuality({ stored: 'low', hardwareConcurrency: 16, deviceMemory: 16 })).toBe('low');
    expect(detectQuality({ stored: 'bogus', hardwareConcurrency: 2 })).toBe('low');
  });
});
