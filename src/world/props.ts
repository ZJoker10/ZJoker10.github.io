/**
 * Dynamic prop layout: crates, barrels, traffic cones and small robot parts
 * scattered near the plaza and along the roads. Pure data so reset/respawn
 * logic can be unit-tested without Rapier.
 */

export type PropKind = 'crate' | 'barrel' | 'cone' | 'part';

export interface PropSpec {
  x: number;
  z: number;
  kind: PropKind;
  color: number;
  accent: number;
  /** Resting body height above the ground (centre). */
  restY: number;
  /** Collision half extents / radius,height used when building colliders. */
  half: number;
}

export interface PropPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export const PROP_SPECS: readonly PropSpec[] = [
  { x: 3.4, z: 2.8, kind: 'crate', color: 0xffd93d, accent: 0x1b2440, restY: 0.44, half: 0.38 },
  { x: -3.5, z: 3.3, kind: 'crate', color: 0x00e5ff, accent: 0x1b2440, restY: 0.44, half: 0.38 },
  { x: 4.5, z: -2.4, kind: 'barrel', color: 0xff6b6b, accent: 0xf4f1e8, restY: 0.56, half: 0.5 },
  { x: -4.9, z: -1.7, kind: 'crate', color: 0xf4f1e8, accent: 0xff6b6b, restY: 0.44, half: 0.38 },
  { x: 6.6, z: 6.0, kind: 'cone', color: 0xff6b6b, accent: 0xf4f1e8, restY: 0.34, half: 0.34 },
  { x: -6.3, z: 6.1, kind: 'barrel', color: 0x00e5ff, accent: 0x1b2440, restY: 0.56, half: 0.5 },
  { x: 10.6, z: -4.6, kind: 'part', color: 0xffd93d, accent: 0x1b2440, restY: 0.3, half: 0.28 },
  { x: -9.6, z: -6.2, kind: 'cone', color: 0xffd93d, accent: 0x1b2440, restY: 0.34, half: 0.34 },
  { x: 12.4, z: 9.4, kind: 'part', color: 0x00e5ff, accent: 0x1b2440, restY: 0.3, half: 0.28 },
  { x: -12.4, z: 2.4, kind: 'crate', color: 0xffd93d, accent: 0x1b2440, restY: 0.44, half: 0.38 },
  { x: 4.6, z: 12.4, kind: 'cone', color: 0x00e5ff, accent: 0xf4f1e8, restY: 0.34, half: 0.34 },
  { x: -5.6, z: 13.2, kind: 'part', color: 0xff6b6b, accent: 0xf4f1e8, restY: 0.3, half: 0.28 },
  { x: 15.2, z: 3.4, kind: 'barrel', color: 0xffd93d, accent: 0x1b2440, restY: 0.56, half: 0.5 },
  { x: -13.2, z: 11.8, kind: 'crate', color: 0x00e5ff, accent: 0xf4f1e8, restY: 0.44, half: 0.38 },
];

/** Initial resting pose for a prop; used at boot and by "Reset objects". */
export function propResetPose(spec: PropSpec): PropPose {
  return { x: spec.x, y: spec.restY + 0.12, z: spec.z, qx: 0, qy: 0, qz: 0, qw: 1 };
}

/** Count of prop categories (used by tests to guarantee variety). */
export function propKinds(): PropKind[] {
  return [...new Set(PROP_SPECS.map((p) => p.kind))];
}
