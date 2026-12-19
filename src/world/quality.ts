/**
 * Quality presets for the 3D world (pure so they can be unit-tested).
 * Low: fewer props, fewer particles, capped pixel ratio, no shadows.
 * High: full props, full particles, device pixel ratio up to 2, shadows.
 */

export type QualityLevel = 'low' | 'high';

export interface QualitySettings {
  level: QualityLevel;
  shadows: boolean;
  maxPixelRatio: number;
  ambientParticles: number;
  effectParticles: number;
  maxProps: number;
  shadowMapSize: number;
}

export function qualitySettings(level: QualityLevel): QualitySettings {
  if (level === 'low') {
    return {
      level,
      shadows: false,
      maxPixelRatio: 1.25,
      ambientParticles: 50,
      effectParticles: 28,
      maxProps: 7,
      shadowMapSize: 512,
    };
  }
  return {
    level,
    shadows: true,
    maxPixelRatio: 2,
    ambientParticles: 150,
    effectParticles: 64,
    maxProps: 99,
    shadowMapSize: 2048,
  };
}

export interface DeviceHints {
  stored?: string | null;
  isSmall?: boolean;
  coarsePointer?: boolean;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  reducedMotion?: boolean;
}

/** Pick a quality level: explicit stored choice wins, otherwise detect weak/mobile devices. */
export function detectQuality(hints: DeviceHints): QualityLevel {
  if (hints.stored === 'low' || hints.stored === 'high') return hints.stored;
  if (hints.isSmall || hints.coarsePointer || hints.reducedMotion) return 'low';
  if (typeof hints.hardwareConcurrency === 'number' && hints.hardwareConcurrency > 0 && hints.hardwareConcurrency <= 4) {
    return 'low';
  }
  if (typeof hints.deviceMemory === 'number' && hints.deviceMemory > 0 && hints.deviceMemory <= 4) {
    return 'low';
  }
  return 'high';
}

const QUALITY_KEY = 'zk-quality-v1';

export function loadQualityPreference(): QualityLevel | null {
  try {
    const raw = localStorage.getItem(QUALITY_KEY);
    return raw === 'low' || raw === 'high' ? raw : null;
  } catch {
    return null;
  }
}

export function saveQualityPreference(level: QualityLevel): void {
  try {
    localStorage.setItem(QUALITY_KEY, level);
  } catch {
    /* ignore */
  }
}
