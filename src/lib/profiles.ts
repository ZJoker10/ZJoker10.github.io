/**
 * Motion profiles for the Trajectory Profile Playground.
 *
 * Re-implements the five planner families from the `trajectory-control-ros2`
 * ROS 2 package (MIT, Zeyad Kandil) in TypeScript for a normalised 0 → 1 move:
 *   trapezoidal · cubic · quintic · s_curve (7-phase) · multi_segment
 *
 * This is an illustrative in-browser implementation, not the compiled C++ node.
 */

export type PlannerType = 'trapezoidal' | 'cubic' | 'quintic' | 's_curve' | 'multi_segment';

export interface PlannerParams {
  /** Fixed duration in seconds for cubic / quintic. */
  T: number;
  /** Velocity limit (units/s) for trapezoidal & S-curve. */
  vMax: number;
  /** Acceleration limit (units/s²) for trapezoidal & S-curve. */
  aMax: number;
  /** Jerk limit (units/s³) for S-curve. */
  jMax: number;
  /** Intermediate waypoints (multi-segment). Start 0 and end 1 are implicit. */
  waypoints?: number[];
}

export interface Sample {
  t: number;
  p: number;
  v: number;
  a: number;
  j: number;
}

export interface Profile {
  type: PlannerType;
  duration: number;
  /** True when the planner derives its own duration from limits (or waypoints). */
  derivedDuration: boolean;
  eval(t: number): Sample;
  /** Chart upper bounds that should not be clipped. */
  chartMax: { v: number; a: number; j: number };
}

export const DEFAULT_PARAMS: PlannerParams = {
  T: 2.5,
  vMax: 0.8,
  aMax: 1.6,
  jMax: 6,
  waypoints: [0.3, 0.62, 1],
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/* ------------------------------- trapezoidal ------------------------------ */

function trapezoidal(params: PlannerParams): Profile {
  const { vMax, aMax } = params;
  const D = 1;
  let tAcc: number;
  let vPeak: number;
  let tCruise: number;
  if (vMax * vMax >= aMax * D) {
    // vMax is never reached: triangular velocity profile.
    vPeak = Math.sqrt(aMax * D);
    tAcc = vPeak / aMax;
    tCruise = 0;
  } else {
    vPeak = vMax;
    tAcc = vMax / aMax;
    tCruise = (D - (vMax * vMax) / aMax) / vMax;
  }
  const T = 2 * tAcc + tCruise;
  return {
    type: 'trapezoidal',
    duration: T,
    derivedDuration: true,
    chartMax: { v: Math.max(vPeak, 1e-9), a: aMax, j: 0 },
    eval(t: number): Sample {
      const tt = clamp(t, 0, T);
      if (tt <= tAcc) {
        return { t: tt, p: 0.5 * aMax * tt * tt, v: aMax * tt, a: aMax, j: 0 };
      }
      if (tt <= T - tAcc) {
        const u = tt - tAcc;
        return {
          t: tt,
          p: 0.5 * aMax * tAcc * tAcc + vPeak * u,
          v: vPeak,
          a: 0,
          j: 0,
        };
      }
      const u = T - tt;
      return {
        t: tt,
        p: D - 0.5 * aMax * u * u,
        v: aMax * u,
        a: -aMax,
        j: 0,
      };
    },
  };
}

/* ------------------------- cubic / quintic polynomial --------------------- */

function fixedPolynomial(type: 'cubic' | 'quintic', T: number): Profile {
  const dur = Math.max(T, 1e-3);
  return {
    type,
    duration: dur,
    derivedDuration: false,
    chartMax:
      type === 'cubic'
        ? { v: 1.5 / dur, a: 6 / (dur * dur), j: 12 / (dur * dur * dur) }
        : { v: 1.875 / dur, a: 10 / (dur * dur) / 1.732, j: 60 / (dur * dur * dur) / 1.732 },
    eval(t: number): Sample {
      const tt = clamp(t, 0, dur);
      const tau = tt / dur;
      if (type === 'cubic') {
        return {
          t: tt,
          p: tau * tau * (3 - 2 * tau),
          v: (6 * tau * (1 - tau)) / dur,
          a: (6 - 12 * tau) / (dur * dur),
          j: -12 / (dur * dur * dur),
        };
      }
      const t2 = tau * tau;
      const t3 = t2 * tau;
      const t4 = t3 * tau;
      const t5 = t4 * tau;
      return {
        t: tt,
        p: 10 * t3 - 15 * t4 + 6 * t5,
        v: (30 * t2 - 60 * t3 + 30 * t4) / dur,
        a: (60 * tau - 180 * t2 + 120 * t3) / (dur * dur),
        j: (60 - 360 * tau + 360 * t2) / (dur * dur * dur),
      };
    },
  };
}

/* --------------------------------- s_curve -------------------------------- */

interface SCurveShape {
  tj: number;
  ta: number;
  tv: number;
  j: number;
  vPeak: number;
  aPeak: number;
  T: number;
  D: number;
}

/** Acceleration phase for a target peak velocity `v`. */
function accelPhaseFor(v: number, aMax: number, jMax: number): { tj: number; ta: number; aPeak: number } {
  if (v * jMax >= aMax * aMax) {
    const tj = aMax / jMax;
    const ta = tj + v / aMax;
    return { tj, ta, aPeak: aMax };
  }
  const tj = Math.sqrt(v / jMax);
  return { tj, ta: 2 * tj, aPeak: jMax * tj };
}

export function sCurveShape(D: number, vMax: number, aMax: number, jMax: number): SCurveShape {
  // Case 1: try reaching vMax.
  const first = accelPhaseFor(vMax, aMax, jMax);
  const tv = D / vMax - first.ta;
  if (tv >= 0) {
    return { ...first, tv, j: jMax, vPeak: vMax, T: 2 * first.ta + tv, D };
  }
  // Case 2: vMax unreachable — find vPeak such that vPeak * ta(vPeak) = D.
  let lo = 0;
  let hi = vMax;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const ph = accelPhaseFor(mid, aMax, jMax);
    if (mid * ph.ta < D) lo = mid;
    else hi = mid;
  }
  const vPeak = 0.5 * (lo + hi);
  const ph = accelPhaseFor(vPeak, aMax, jMax);
  return { ...ph, tv: 0, j: jMax, vPeak, T: 2 * ph.ta, D };
}

function sCurve(params: PlannerParams): Profile {
  const shape = sCurveShape(1, params.vMax, params.aMax, params.jMax);
  const { tj, ta, tv, j, aPeak, T, vPeak, D } = shape;

  // Boundary values at the end of the constant-acceleration sub-phase.
  const v1 = 0.5 * j * tj * tj;
  const p1 = (1 / 6) * j * tj * tj * tj;
  const v2 = v1 + aPeak * (ta - 2 * tj);
  const p2 = p1 + v1 * (ta - 2 * tj) + 0.5 * aPeak * (ta - 2 * tj) * (ta - 2 * tj);
  const tDecelStart = ta + tv;

  const accel = (t: number): Sample => {
    if (t <= tj) {
      return { t, p: (1 / 6) * j * t * t * t, v: 0.5 * j * t * t, a: j * t, j };
    }
    if (t <= ta - tj) {
      const u = t - tj;
      return { t, p: p1 + v1 * u + 0.5 * aPeak * u * u, v: v1 + aPeak * u, a: aPeak, j: 0 };
    }
    const u = t - (ta - tj);
    return {
      t,
      p: p2 + v2 * u + 0.5 * aPeak * u * u - (1 / 6) * j * u * u * u,
      v: v2 + aPeak * u - 0.5 * j * u * u,
      a: aPeak - j * u,
      j: -j,
    };
  };

  return {
    type: 's_curve',
    duration: T,
    derivedDuration: true,
    chartMax: { v: vPeak, a: aPeak, j },
    eval(t: number): Sample {
      const tt = clamp(t, 0, T);
      if (tt <= ta) return accel(tt);
      if (tt <= tDecelStart) {
        return { t: tt, p: vPeak * ta * 0.5 + vPeak * (tt - ta), v: vPeak, a: 0, j: 0 };
      }
      const s = T - tt;
      const m = accel(s);
      return { t: tt, p: D - m.p, v: m.v, a: -m.a, j: -m.j };
    },
  };
}

/* ------------------------------ multi_segment ----------------------------- */

function multiSegment(params: PlannerParams): Profile {
  const inner = (params.waypoints && params.waypoints.length ? params.waypoints : [0.3, 0.62, 1])
    .filter((w) => Number.isFinite(w))
    .map((w) => clamp(w, 0, 1))
    .sort((a, b) => a - b);
  const pts = [0, ...inner.filter((w) => w > 0 && w < 1), 1];
  if (pts.length < 3) pts.splice(1, 0, 0.5);
  const segDurations: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segDurations.push(Math.max(0.35, 1.7 * Math.abs(pts[i + 1]! - pts[i]!)));
  }
  const T = segDurations.reduce((a, b) => a + b, 0);
  const starts: number[] = [0];
  for (const d of segDurations) starts.push(starts[starts.length - 1]! + d);

  const evalSeg = (t: number): Sample => {
    let idx = 0;
    while (idx < segDurations.length - 1 && t > starts[idx + 1]!) idx++;
    const t0 = starts[idx]!;
    const d = segDurations[idx]!;
    const s = clamp((t - t0) / d, 0, 1);
    const p0 = pts[idx]!;
    const p1v = pts[idx + 1]!;
    const dp = p1v - p0;
    const s2 = s * s;
    const s3 = s2 * s;
    const s4 = s3 * s;
    const s5 = s4 * s;
    return {
      t,
      p: p0 + dp * (10 * s3 - 15 * s4 + 6 * s5),
      v: (dp * (30 * s2 - 60 * s3 + 30 * s4)) / d,
      a: (dp * (60 * s - 180 * s2 + 120 * s3)) / (d * d),
      j: (dp * (60 - 360 * s + 360 * s2)) / (d * d * d),
    };
  };

  // Estimate chart bounds by sampling.
  let maxV = 0;
  let maxA = 0;
  let maxJ = 0;
  for (let i = 0; i <= 400; i++) {
    const s = evalSeg((T * i) / 400);
    maxV = Math.max(maxV, Math.abs(s.v));
    maxA = Math.max(maxA, Math.abs(s.a));
    maxJ = Math.max(maxJ, Math.abs(s.j));
  }

  return {
    type: 'multi_segment',
    duration: T,
    derivedDuration: true,
    chartMax: { v: maxV, a: maxA, j: maxJ },
    eval(t: number): Sample {
      const tt = clamp(t, 0, T);
      const s = evalSeg(tt);
      // Exact zero at segment boundaries.
      const atBoundary = starts.some((b) => Math.abs(tt - b) < 1e-9);
      if (atBoundary) return { t: tt, p: s.p, v: 0, a: 0, j: 0 };
      return s;
    },
  };
}

/* --------------------------------- factory -------------------------------- */

export function planProfile(type: PlannerType, params: PlannerParams): Profile {
  switch (type) {
    case 'trapezoidal':
      return trapezoidal(params);
    case 'cubic':
      return fixedPolynomial('cubic', params.T);
    case 'quintic':
      return fixedPolynomial('quintic', params.T);
    case 's_curve':
      return sCurve(params);
    case 'multi_segment':
      return multiSegment(params);
  }
}

export function sampleProfile(profile: Profile, count = 240): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i <= count; i++) {
    out.push(profile.eval((profile.duration * i) / count));
  }
  return out;
}

export const PLANNER_LABELS: Record<PlannerType, string> = {
  trapezoidal: 'Trapezoidal',
  cubic: 'Cubic',
  quintic: 'Quintic',
  s_curve: 'S-curve (7-phase)',
  multi_segment: 'Multi-segment',
};
