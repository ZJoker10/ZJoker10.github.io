import './fast';
import './styles/world.css';
import { profile } from './generated/profile';
import { createUI, type UI } from './ui/panel';
import { icon } from './ui/icons';
import { trackEvent } from './analytics';
import type { WorldHandle } from './world';

const byId = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

const fastHost = byId<HTMLDivElement>('fast-view')!;
const worldRoot = byId<HTMLDivElement>('world-root')!;
const sceneCanvas = byId<HTMLCanvasElement>('scene')!;
const loading = byId<HTMLDivElement>('loading')!;
const loadingFill = byId<HTMLSpanElement>('loading-fill')!;
const loadingPct = byId<HTMLSpanElement>('loading-pct')!;
const loadingStep = byId<HTMLParagraphElement>('loading-step')!;
const loadingProgress = byId<HTMLDivElement>('loading-progress')!;
const hudTop = byId<HTMLElement>('hud-top')!;
const hudHint = byId<HTMLParagraphElement>('hud-hint')!;
const hudPrompt = byId<HTMLDivElement>('hud-prompt')!;
const hudMap = byId<HTMLElement>('hud-map')!;
const hudTouch = byId<HTMLDivElement>('hud-touch')!;
const zoneNameEl = byId<HTMLSpanElement>('zone-name')!;
const gearCountEl = byId<HTMLSpanElement>('gear-count')!;
const promptTextEl = byId<HTMLSpanElement>('prompt-text')!;
const promptBtn = byId<HTMLButtonElement>('prompt-btn')!;
const touchInteract = byId<HTMLButtonElement>('touch-interact')!;
const btnFast = byId<HTMLButtonElement>('btn-fast')!;
const btnStations = byId<HTMLButtonElement>('btn-stations')!;
const btnTheme = byId<HTMLButtonElement>('btn-theme')!;
const btnSound = byId<HTMLButtonElement>('btn-sound')!;
const btnHelp = byId<HTMLButtonElement>('btn-help')!;
const stationsMenu = byId<HTMLDivElement>('stations-menu')!;
const modalRoot = byId<HTMLDivElement>('modal-root')!;
const drawerRoot = byId<HTMLDivElement>('drawer-root')!;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let fastMode = false;
let world: WorldHandle | null = null;
let worldReady = false;
let booting = false;

/* ------------------------------------------------------------------ */
/* Loading progress                                                    */
/* ------------------------------------------------------------------ */

function setProgress(percent: number, label?: string): void {
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  loadingFill.style.width = `${pct}%`;
  loadingPct.textContent = `${pct}%`;
  loadingProgress.setAttribute('aria-valuenow', String(pct));
  if (label) loadingStep.textContent = label;
}

setProgress(2, 'Waking up the island…');

/* ------------------------------------------------------------------ */
/* UI (drawer, stations menu, help)                                    */
/* ------------------------------------------------------------------ */

function setPrompt(text: string | null): void {
  hudPrompt.hidden = !text;
  touchInteract.hidden = !text;
  if (text) {
    promptTextEl.textContent = text;
    promptBtn.setAttribute('aria-label', text);
  }
}

const ui: UI = createUI({
  onStationOpen: (slug) => {
    // Align the rover & camera with the station behind the open drawer.
    world?.focusStation(slug);
  },
});

/* ------------------------------------------------------------------ */
/* Fast view in-place switch                                           */
/* ------------------------------------------------------------------ */

const INERT_TARGETS: HTMLElement[] = [worldRoot, hudTop, hudMap, hudPrompt, hudHint, hudTouch];

function applyWorldInert(inert: boolean): void {
  for (const el of INERT_TARGETS) {
    el.inert = inert;
    if (el === worldRoot) el.setAttribute('aria-hidden', 'true');
  }
}

function setFastMode(on: boolean, o: { updateUrl?: boolean; focus?: boolean } = {}): void {
  if (fastMode === on) return;
  const updateUrl = o.updateUrl !== false;
  const moveFocus = o.focus !== false;

  if (on) {
    // Make sure no world-only dialogs stay open underneath.
    if (ui.isStationOpen()) ui.closeStation();
    if (!stationsMenu.hidden) ui.closeStationsMenu();
    if (!modalRoot.hidden) ui.closeHelp();
    setPrompt(null);
  }

  fastMode = on;
  document.body.classList.toggle('fast-mode', on);
  fastHost.hidden = !on;
  applyWorldInert(on);
  world?.setPaused(on);

  if (on) {
    if (updateUrl) history.replaceState(null, '', '/cv/');
    trackEvent('fast-view-open', 'Fast view opened');
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (moveFocus) {
      const heading = fastHost.querySelector<HTMLElement>('#fv-h1');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
    }
    return;
  }

  // Returning to the 3D world.
  history.replaceState(null, '', '/');
  if (world && worldReady) {
    revealWorldHud();
    if (moveFocus) btnFast.focus({ preventScroll: true });
  } else if (!booting) {
    void bootWorld();
  }
}

function revealWorldHud(): void {
  if (fastMode) return;
  hudTop.hidden = false;
  hudHint.hidden = false;
  hudMap.hidden = window.innerWidth <= 760;
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) hudTouch.hidden = false;
}

/* ------------------------------------------------------------------ */
/* World boot                                                          */
/* ------------------------------------------------------------------ */

interface WorldInitOptions {
  canvas: HTMLCanvasElement;
  profileStations: { slug: string; name: string; zone: string }[];
  reducedMotion: boolean;
  isBlocked: () => boolean;
  onProgress(percent: number, label: string): void;
  onPromptChange(text: string | null): void;
  onZoneChange(zone: string): void;
  onGearFound(count: number, total: number): void;
  onOpenStation(slug: string): void;
  onStationsMenu(): void;
  onThemeChange(night: boolean): void;
  onSoundChange(on: boolean): void;
  onMinimapChange(visible: boolean): void;
  onReady(): void;
}
type WorldInit = (options: WorldInitOptions) => Promise<WorldHandle>;

function hasWebGL(): boolean {
  try {
    const test = document.createElement('canvas');
    const gl = test.getContext('webgl2') ?? test.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function fallbackToFastView(message: string): void {
  setPrompt(null);
  if (!fastMode) {
    setFastMode(true, { updateUrl: false });
  }
  loading.classList.add('is-done');
  loading.setAttribute('aria-hidden', 'true');
  window.setTimeout(() => {
    loading.hidden = true;
  }, 650);
  ui.toast(message, 4200);
}

function initialStationSlug(): string | null {
  try {
    const params = new URLSearchParams(location.search);
    const slug = params.get('station');
    return slug ? slug.trim() : null;
  } catch {
    return null;
  }
}

async function bootWorld(): Promise<void> {
  if (booting || world) return;
  booting = true;

  // Reset loading UI (only visible the first time or when retrying).
  loading.hidden = false;
  loading.classList.remove('is-done');
  loading.removeAttribute('aria-hidden');
  setProgress(4, 'Waking up the island…');

  if (!hasWebGL()) {
    booting = false;
    fallbackToFastView('WebGL is not available on this device — switched to Fast view. Everything is readable in plain HTML.');
    return;
  }

  try {
    const mod = await import('./world');
    const initWorld = mod.initWorld as WorldInit;
    const handle = await initWorld({
      canvas: sceneCanvas,
      profileStations: profile.stations.map((s) => ({ slug: s.slug, name: s.name, zone: s.zone })),
      reducedMotion,
      isBlocked: () => fastMode || ui.isBlocking(),
      onProgress: (percent, label) => setProgress(percent, label),
      onPromptChange: (text) => setPrompt(text),
      onZoneChange: (zone) => {
        zoneNameEl.textContent = zone;
      },
      onGearFound: (count, total) => {
        gearCountEl.textContent = `⚙ ${count}/${total}`;
        if (count > 0 && count === total) ui.toast(`All ${total} golden gears found!`, 3600);
      },
      onOpenStation: (slug) => ui.openStation(slug),
      onStationsMenu: () => {
        if (stationsMenu.hidden) ui.openStationsMenu();
        else ui.closeStationsMenu();
      },
      onThemeChange: (night) => {
        btnTheme.innerHTML = icon(night ? 'sun' : 'moon', 18);
        btnTheme.title = night ? 'Day mode (N)' : 'Night mode (N)';
        btnTheme.setAttribute('aria-label', night ? 'Switch to day mode' : 'Switch to night mode');
        btnTheme.setAttribute('aria-pressed', String(night));
      },
      onSoundChange: (on) => {
        btnSound.innerHTML = icon(on ? 'sound' : 'mute', 18);
        btnSound.title = on ? 'Mute sound (O)' : 'Sound on (O)';
        btnSound.setAttribute('aria-label', on ? 'Mute sound' : 'Turn sound on');
        btnSound.setAttribute('aria-pressed', String(on));
      },
      onMinimapChange: () => {
        /* world toggles #hud-map itself */
      },
      onReady: () => {
        worldReady = true;
        document.documentElement.dataset.worldReady = 'true';
        loading.classList.add('is-done');
        loading.setAttribute('aria-hidden', 'true');
        window.setTimeout(() => {
          loading.hidden = true;
        }, 700);
        if (!fastMode) {
          revealWorldHud();
        }
      },
    });
    world = handle;
    booting = false;
    if (fastMode) {
      handle.setPaused(true);
      return;
    }
    // Deep link: /?station=<slug>
    const slug = initialStationSlug();
    if (slug) {
      const ok = handle.focusStation(slug);
      if (ok) ui.openStation(slug, { updateUrl: false });
      else {
        history.replaceState(null, '', '/');
        ui.toast(`No station called “${slug}”. Press Q for the stations menu.`, 3600);
      }
    }
    // If a context loss happened during boot, make sure we still land on Fast view.
    if (document.documentElement.dataset.contextLost === '1') {
      fallbackToFastView('The graphics context was lost — switched to Fast view.');
    }
  } catch (err) {
    booting = false;
    console.warn('[world] failed to start, falling back to Fast view', err);
    fallbackToFastView('The 3D world could not start on this device — switched to Fast view.');
  }
}

/* ------------------------------------------------------------------ */
/* Context loss                                                        */
/* ------------------------------------------------------------------ */

sceneCanvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  document.documentElement.dataset.contextLost = '1';
  if (worldReady) fallbackToFastView('The graphics context was lost — switched to Fast view.');
});

/* ------------------------------------------------------------------ */
/* Buttons, keys, pointer actions                                      */
/* ------------------------------------------------------------------ */

document.addEventListener('click', (event) => {
  const target = event.target as Element | null;
  const actionEl = target?.closest<HTMLElement>('[data-action]');
  if (actionEl) {
    const action = actionEl.dataset.action;
    if (action === 'fast-view') {
      event.preventDefault();
      setFastMode(true, { updateUrl: worldReady || loading.classList.contains('is-done') });
      return;
    }
    if (action === 'enter-world') {
      event.preventDefault();
      setFastMode(false);
      return;
    }
  }
});

btnStations.addEventListener('click', () => ui.toggleStationsMenu());
btnHelp.addEventListener('click', () => ui.openHelp());
btnTheme.addEventListener('click', () => {
  if (world) world.toggleDayNight();
});
btnSound.addEventListener('click', () => {
  if (world) world.toggleSound();
});
promptBtn.addEventListener('click', () => world?.interact());
touchInteract.addEventListener('click', () => world?.interact());

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  const t = event.target as HTMLElement | null;
  if (t) {
    const tag = t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return;
  }

  const code = event.code;

  // F toggles Fast view anywhere.
  if (code === 'KeyF') {
    if (event.repeat) return;
    event.preventDefault();
    setFastMode(!fastMode, { updateUrl: worldReady });
    return;
  }

  if (fastMode) {
    if (code === 'Escape') {
      event.preventDefault();
      setFastMode(false);
    }
    return;
  }

  // Dialogs handle their own Escape via the focus trap.
  if (modalRoot.hidden && drawerRoot.childElementCount === 0 && event.key === 'Escape') {
    if (!stationsMenu.hidden) ui.closeStationsMenu();
    return;
  }

  if (code === 'KeyQ') {
    if (event.repeat) return;
    if (drawerRoot.childElementCount > 0 || !modalRoot.hidden) return;
    event.preventDefault();
    ui.toggleStationsMenu();
    return;
  }

  if (code === 'KeyH' || (code === 'Slash' && event.shiftKey)) {
    if (!worldReady || ui.isBlocking()) return;
    event.preventDefault();
    ui.openHelp();
    return;
  }

  if (!worldReady || ui.isBlocking()) return;

  if (code === 'KeyN') {
    if (!event.repeat) world?.toggleDayNight();
  } else if (code === 'KeyM') {
    if (!event.repeat) world?.toggleMinimap();
  } else if (code === 'KeyO') {
    if (!event.repeat) world?.toggleSound();
  }
});

// Touch / narrow screens: keep the map hidden if the window grows or shrinks.
window.addEventListener('resize', () => {
  if (window.innerWidth <= 760 && !hudMap.hidden) hudMap.hidden = true;
});

/* ------------------------------------------------------------------ */
/* Debug hook (used by tests and for quick inspection)                 */
/* ------------------------------------------------------------------ */

interface DebugApi {
  ready: () => boolean;
  fastMode: () => boolean;
  setFastMode: (on: boolean) => void;
  world: () => WorldHandle | null;
  ui: UI;
  player: () => { x: number; z: number; yaw: number } | null;
}
declare global {
  interface Window {
    __zk?: DebugApi;
  }
}
window.__zk = {
  ready: () => worldReady,
  fastMode: () => fastMode,
  setFastMode: (on: boolean) => setFastMode(on, { updateUrl: false, focus: false }),
  world: () => world,
  ui,
  player: () => world?.playerPosition() ?? null,
};

/* ------------------------------------------------------------------ */
/* Go                                                                  */
/* ------------------------------------------------------------------ */

void bootWorld();
