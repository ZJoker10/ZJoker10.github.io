/**
 * Local progress + achievements (localStorage wrapped in try/catch).
 * Kept framework-free so both the UI panel and tests can import it.
 */

export interface ProgressState {
  stations: string[];
  explainers: string[];
  challengeTried: boolean;
}

export interface Achievement {
  id: 'stations' | 'explainers' | 'gears' | 'challenge';
  title: string;
  desc: string;
  progress: string;
  done: boolean;
}

export interface AchievementInput {
  state: ProgressState;
  stationSlugs: string[];
  toolIds: string[];
  gearCount: number;
  gearTotal: number;
}

export const PROGRESS_KEY = 'zk-achievements-v1';
export const GEARS_KEY = 'zk-gears-v1';
export const COURSE_BEST_KEY = 'zk-course-best-v1';

export function emptyProgress(): ProgressState {
  return { stations: [], explainers: [], challengeTried: false };
}

export function loadProgress(): ProgressState {
  const base = emptyProgress();
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    const obj = parsed as Partial<ProgressState>;
    if (Array.isArray(obj.stations)) {
      base.stations = obj.stations.filter((s): s is string => typeof s === 'string');
    }
    if (Array.isArray(obj.explainers)) {
      base.explainers = obj.explainers.filter((s): s is string => typeof s === 'string');
    }
    base.challengeTried = obj.challengeTried === true;
  } catch {
    /* storage unavailable or corrupt — start fresh */
  }
  return base;
}

export function saveProgress(state: ProgressState): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

function updateProgress(fn: (state: ProgressState) => void): ProgressState {
  const state = loadProgress();
  fn(state);
  saveProgress(state);
  return state;
}

export function recordStationVisit(slug: string): ProgressState {
  return updateProgress((s) => {
    if (!s.stations.includes(slug)) s.stations.push(slug);
  });
}

export function recordExplainerOpened(id: string): ProgressState {
  return updateProgress((s) => {
    if (!s.explainers.includes(id)) s.explainers.push(id);
  });
}

export function recordChallengeTried(): ProgressState {
  return updateProgress((s) => {
    s.challengeTried = true;
  });
}

export function clearProgressStorage(): void {
  try {
    localStorage.removeItem(PROGRESS_KEY);
    localStorage.removeItem(GEARS_KEY);
    localStorage.removeItem(COURSE_BEST_KEY);
  } catch {
    /* ignore */
  }
}

export function computeAchievements(input: AchievementInput): Achievement[] {
  const { state, stationSlugs, toolIds, gearCount, gearTotal } = input;
  const visited = stationSlugs.filter((s) => state.stations.includes(s)).length;
  const explainers = toolIds.filter((t) => state.explainers.includes(t)).length;
  return [
    {
      id: 'stations',
      title: 'Island tour',
      desc: 'Visit all stations on the island',
      progress: `${visited}/${stationSlugs.length}`,
      done: stationSlugs.length > 0 && visited >= stationSlugs.length,
    },
    {
      id: 'explainers',
      title: 'Hands on',
      desc: 'Open every interactive explainer',
      progress: `${explainers}/${toolIds.length}`,
      done: toolIds.length > 0 && explainers >= toolIds.length,
    },
    {
      id: 'gears',
      title: 'Golden gear hunt',
      desc: 'Collect all 5 gears — unlocks the golden rover skin',
      progress: `${gearCount}/${gearTotal}`,
      done: gearTotal > 0 && gearCount >= gearTotal,
    },
    {
      id: 'challenge',
      title: 'Course runner',
      desc: 'Try the timed obstacle course at the yellow START gate',
      progress: state.challengeTried ? 'Tried' : 'Not yet',
      done: state.challengeTried,
    },
  ];
}

export function loadCourseBest(): number | null {
  try {
    const raw = localStorage.getItem(COURSE_BEST_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveCourseBest(ms: number): void {
  try {
    localStorage.setItem(COURSE_BEST_KEY, String(Math.round(ms)));
  } catch {
    /* ignore */
  }
}

export function clearCourseBest(): void {
  try {
    localStorage.removeItem(COURSE_BEST_KEY);
  } catch {
    /* ignore */
  }
}

/** Format milliseconds as `m:ss.s` (e.g. 0:15.4). */
export function formatMs(ms: number): string {
  const clamped = Math.max(0, ms);
  const minutes = Math.floor(clamped / 60000);
  const seconds = (clamped % 60000) / 1000;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
}
