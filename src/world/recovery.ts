/**
 * Safe respawn spots and stuck-detection helpers (pure, unit-tested).
 * Positions are clear of station pads, lamps and the dynamic prop clusters.
 */

export interface SafeSpawn {
  x: number;
  z: number;
  label: string;
}

export const SAFE_SPAWNS: readonly SafeSpawn[] = [
  { x: 0, z: 10.4, label: 'Plaza south' },
  { x: 0, z: -8.6, label: 'Plaza north' },
  { x: -9.5, z: -5.5, label: 'Robotics Bay approach' },
  { x: -13, z: 7.5, label: 'Control Rig approach' },
  { x: 9.5, z: -5.5, label: 'Earth Observation approach' },
  { x: 13, z: 7.5, label: 'Ops Tower approach' },
  { x: -4.5, z: 13.5, label: 'Arcade approach' },
  { x: 4.5, z: 13.5, label: 'Study Terminal approach' },
];

/** Nearest safe spawn to the given rover position. */
export function nearestSafeSpawn(x: number, z: number, spawns: readonly SafeSpawn[] = SAFE_SPAWNS): SafeSpawn {
  let best = spawns[0]!;
  let bestD = Infinity;
  for (const s of spawns) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export interface StuckOptions {
  /** Seconds of low displacement with input held before suggesting respawn. */
  threshold?: number;
  /** Movement (world units) below which the rover counts as not moving. */
  minMove?: number;
}

export interface StuckUpdate {
  x: number;
  z: number;
  input: boolean;
  dt: number;
}

export interface StuckTracker {
  update(frame: StuckUpdate): { seconds: number; suggest: boolean; reset: boolean };
  reset(x: number, z: number): void;
}

/**
 * Tracks how long the rover has been pushing without moving. Returns
 * `suggest: true` once the threshold is crossed (the caller decides when to
 * show the toast and can re-arm via `reset`).
 */
export function createStuckTracker(initialX: number, initialZ: number, opts: StuckOptions = {}): StuckTracker {
  const threshold = opts.threshold ?? 3.2;
  const minMove = opts.minMove ?? 0.25;
  let anchorX = initialX;
  let anchorZ = initialZ;
  let seconds = 0;
  let advised = false;

  return {
    update({ x, z, input, dt }) {
      const moved = Math.hypot(x - anchorX, z - anchorZ);
      if (!input) {
        anchorX = x;
        anchorZ = z;
        seconds = 0;
        advised = false;
        return { seconds: 0, suggest: false, reset: true };
      }
      if (moved >= minMove) {
        anchorX = x;
        anchorZ = z;
        seconds = 0;
        advised = false;
        return { seconds: 0, suggest: false, reset: true };
      }
      seconds += dt;
      const suggest = !advised && seconds >= threshold;
      if (suggest) advised = true;
      return { seconds, suggest, reset: false };
    },
    reset(x, z) {
      anchorX = x;
      anchorZ = z;
      seconds = 0;
      advised = false;
    },
  };
}

/** Compose the subtle citizenship / work-authorisation line from single-source fields. */
export function citizenshipLine(citizenships: string[], workAuthorization: string): string {
  const labels: Record<string, string> = { Italy: 'Italian', Egypt: 'Egyptian' };
  const names = citizenships.map((c) => labels[c] ?? c);
  const citizenWord = names.length === 2 ? 'citizen' : 'citizens';
  // Avoid duplicating "Italian citizen" when the authorisation already says it.
  const hasItaly = citizenships.includes('Italy');
  const auth =
    hasItaly && /no visa sponsorship required/i.test(workAuthorization)
      ? 'Authorised to work in the EU, no visa sponsorship required'
      : workAuthorization;
  return `${names.join(' & ')} ${citizenWord} · ${auth}`;
}
