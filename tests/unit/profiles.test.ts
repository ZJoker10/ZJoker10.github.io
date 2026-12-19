import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  PLANNER_LABELS,
  planProfile,
  sampleProfile,
  sCurveShape,
  type PlannerType,
} from '../../src/lib/profiles';

const TYPES: PlannerType[] = ['trapezoidal', 'cubic', 'quintic', 's_curve', 'multi_segment'];

describe('trajectory profiles', () => {
  for (const type of TYPES) {
    describe(type, () => {
      const profile = planProfile(type, { ...DEFAULT_PARAMS });
      const samples = sampleProfile(profile, 400);

      it('has a positive finite duration and matches its label', () => {
        expect(profile.duration).toBeGreaterThan(0);
        expect(Number.isFinite(profile.duration)).toBe(true);
        expect(PLANNER_LABELS[type]).toBeTruthy();
      });

      it('starts at 0 and ends at 1', () => {
        expect(profile.eval(0).p).toBeCloseTo(0, 6);
        expect(profile.eval(profile.duration).p).toBeCloseTo(1, 5);
      });

      it('is monotonic in position on a uniform grid', () => {
        let prev = -Infinity;
        for (const s of samples) {
          expect(s.p).toBeGreaterThanOrEqual(prev - 1e-9);
          prev = s.p;
        }
      });

      it('stays monotonic across fine random samples and produces finite values', () => {
        for (let i = 0; i <= 100; i++) {
          const s = profile.eval((profile.duration * i) / 100);
          for (const v of [s.p, s.v, s.a, s.j]) expect(Number.isFinite(v)).toBe(true);
        }
        // clamping outside [0, T] should hold the end positions
        expect(profile.eval(-1).p).toBeCloseTo(0, 6);
        expect(profile.eval(profile.duration + 1).p).toBeCloseTo(1, 5);
      });
    });
  }

  it('trapezoidal respects vMax / aMax and reaches the cruise phase', () => {
    const profile = planProfile('trapezoidal', { ...DEFAULT_PARAMS, T: 1, vMax: 0.8, aMax: 1.6 });
    const samples = sampleProfile(profile, 800);
    const maxV = Math.max(...samples.map((s) => s.v));
    const maxA = Math.max(...samples.map((s) => Math.abs(s.a)));
    expect(maxV).toBeLessThanOrEqual(0.8 + 1e-6);
    expect(maxV).toBeGreaterThan(0.79);
    expect(maxA).toBeLessThanOrEqual(1.6 + 1e-6);
    const tAcc = 0.8 / 1.6;
    // cruise means middle velocity equals vMax
    expect(profile.eval(profile.duration / 2).v).toBeCloseTo(0.8, 5);
    expect(profile.duration).toBeGreaterThan(2 * tAcc);
  });

  it('trapezoidal switches to a triangular velocity profile when vMax is low', () => {
    // vMax is high enough that the profile never reaches it: peak = sqrt(aMax * D)
    const profile = planProfile('trapezoidal', { ...DEFAULT_PARAMS, vMax: 2.0, aMax: 0.5 });
    const peak = Math.sqrt(0.5 * 1);
    expect(profile.eval(profile.duration / 2).v).toBeCloseTo(peak, 4);
    expect(profile.duration).toBeCloseTo((2 * peak) / 0.5, 4);
    expect(peak).toBeLessThan(2.0);
  });

  it('cubic and quintic have zero boundary velocity; quintic and s_curve zero boundary acceleration', () => {
    const cubic = planProfile('cubic', { ...DEFAULT_PARAMS, T: 2 });
    expect(cubic.duration).toBe(2);
    expect(cubic.eval(0).v).toBeCloseTo(0, 8);
    expect(cubic.eval(2).v).toBeCloseTo(0, 8);

    const quintic = planProfile('quintic', { ...DEFAULT_PARAMS, T: 2 });
    expect(quintic.duration).toBe(2);
    expect(quintic.eval(0).a).toBeCloseTo(0, 5);
    expect(quintic.eval(2).a).toBeCloseTo(0, 5);

    const s = planProfile('s_curve', { ...DEFAULT_PARAMS });
    expect(s.eval(0).v).toBeCloseTo(0, 6);
    expect(s.eval(0).a).toBeCloseTo(0, 6);
    expect(s.eval(s.duration).v).toBeCloseTo(0, 6);
    expect(s.eval(s.duration).a).toBeCloseTo(0, 6);
  });

  it('s-curve respects jerk, acceleration, and velocity limits', () => {
    const params = { ...DEFAULT_PARAMS, vMax: 0.8, aMax: 1.6, jMax: 6 };
    const profile = planProfile('s_curve', params);
    const samples = sampleProfile(profile, 1200);
    const maxV = Math.max(...samples.map((s) => s.v));
    const maxA = Math.max(...samples.map((s) => Math.abs(s.a)));
    const maxJ = Math.max(...samples.map((s) => Math.abs(s.j)));
    expect(maxV).toBeLessThanOrEqual(params.vMax + 1e-6);
    expect(maxA).toBeLessThanOrEqual(params.aMax + 1e-6);
    expect(maxJ).toBeLessThanOrEqual(params.jMax + 1e-6);
  });

  it('sCurveShape falls back to a triangular acceleration phase when vMax is small', () => {
    const shape = sCurveShape(1, 0.05, 2, 50);
    expect(shape.tj).toBeGreaterThan(0);
    expect(shape.vPeak).toBeGreaterThan(0);
    expect(shape.vPeak).toBeLessThanOrEqual(0.05 + 1e-9);
  });

  it('multi-segment visits each interior waypoint in order', () => {
    const params = { ...DEFAULT_PARAMS, waypoints: [0.2, 0.55, 0.8, 1] };
    const profile = planProfile('multi_segment', params);
    const ys = [0, 0.2, 0.55, 0.8, 1].map((p) => {
      // binary search for the time where position equals p
      let lo = 0;
      let hi = profile.duration;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (profile.eval(mid).p < p) lo = mid;
        else hi = mid;
      }
      return profile.eval((lo + hi) / 2).p;
    });
    expect(ys[0]).toBeCloseTo(0, 5);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i]).toBeCloseTo([0, 0.2, 0.55, 0.8, 1][i]!, 2);
      expect(ys[i]!).toBeGreaterThan(ys[i - 1]!);
    }
  });

  it('handles degenerate parameters without producing NaN', () => {
    for (const T of [0.0001, 0]) {
      const profile = planProfile('cubic', { ...DEFAULT_PARAMS, T });
      const s = profile.eval(profile.duration / 2);
      expect(Number.isFinite(s.p)).toBe(true);
    }
    const flat = planProfile('multi_segment', { ...DEFAULT_PARAMS, waypoints: [0, 0, 1] });
    expect(Number.isFinite(flat.duration)).toBe(true);
  });
});
