import { profile } from '../generated/profile';
import type { Project, Station, Tool } from '../../scripts/content';
import { trackEvent } from '../analytics';
import { toolLoaders } from '../tools/registry';
import type { ToolContext } from '../tools/canvas';
import { trapFocus } from './focus';
import { icon } from './icons';

export interface UI {
  openStation(slug: string, opts?: { updateUrl?: boolean; fromMenu?: boolean }): void;
  closeStation(): void;
  openStationsMenu(): void;
  closeStationsMenu(): void;
  openHelp(): void;
  closeHelp(): void;
  toggleStationsMenu(): void;
  isBlocking(): boolean;
  isStationOpen(): boolean;
  openModalCount(): number;
  toast(message: string, ms?: number): void;
  currentStation(): string | null;
}

interface Options {
  onStationOpen?: (slug: string) => void;
  onStationClose?: (slug: string) => void;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function linkAttrs(c: string): string {
  return `class="${c}" target="_blank" rel="noopener noreferrer"`;
}

export function createUI(opts: Options = {}): UI {
  const p = profile;
  const drawerRoot = document.getElementById('drawer-root')!;
  const modalRoot = document.getElementById('modal-root')!;
  const toastEl = document.getElementById('toast')!;
  const menuEl = document.getElementById('stations-menu')!;
  const menuClose = document.getElementById('stations-close')!;

  let activeSlug: string | null = null;
  let releaseDrawer: (() => void) | null = null;
  let releaseMenu: (() => void) | null = null;
  let releaseHelp: (() => void) | null = null;
  let destroyTool: (() => void) | null = null;
  let toastTimer = 0;
  let drawerToken = 0;

  const stationOf = (slug: string | null): Station | undefined => p.stations.find((s) => s.slug === slug);
  const toolOf = (id: string | null | undefined): Tool | undefined => p.tools.find((t) => t.id === id);
  const projectOf = (slug: string): Project | undefined => p.projects.find((x) => x.slug === slug);

  /* ------------------------------ toast -------------------------------- */

  function toast(message: string, ms = 2600) {
    toastEl.textContent = message;
    toastEl.classList.add('is-on');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('is-on'), ms);
  }

  /* --------------------------- station drawer --------------------------- */

  function aboutPanel(): string {
    const per = p.personal;
    const langs = per.languages.map((l) => `${l.name} — ${l.level}`).join('<br />');
    const cvMeta = p.cv.meta;
    return `
      <p class="about-lead">${per.subheadline}</p>
      <div class="about-body">
        ${p.about.paragraphs.map((t) => `<p>${t}</p>`).join('')}
      </div>
      <dl class="about-facts">
        <div><dt>Location</dt><dd>${per.location}</dd></div>
        <div><dt>Citizenships</dt><dd>${per.citizenships.join(' · ')}</dd></div>
        <div><dt>Work eligibility</dt><dd>${per.workAuthorization}</dd></div>
        <div><dt>Languages</dt><dd>${langs}</dd></div>
        <div><dt>Focus</dt><dd>${per.focus.join(' · ')}</dd></div>
        <div><dt>Availability</dt><dd>${per.availability}</dd></div>
      </dl>
      <h3 class="drawer-section-title">Highlights</h3>
      <div class="about-highlights">
        ${p.about.highlights.map((h) => `<div><strong>${h.value}</strong><span>${h.label}</span></div>`).join('')}
      </div>
      <h3 class="drawer-section-title">Education</h3>
      <div class="drawer-about-edu">
        ${p.education
          .map(
            (e) =>
              `<p class="about-edu"><strong>${e.degree}</strong> · ${e.institution} <span class="about-years">${e.start ? `${e.start} — ` : ''}${e.end}</span></p>`,
          )
          .join('')}
      </div>
      <div class="drawer-btn-row">
        <a class="btn btn-primary btn-sm" href="mailto:${per.email}" data-gc="contact-email" data-gc-title="Email (station panel)">${icon('mail', 15)} Email me</a>
        <a class="btn btn-outline btn-sm" href="${p.cv.file}" download data-gc="cv-download" data-gc-title="CV download (station panel)">${icon('download', 15)} ${p.cv.label} <span class="btn-meta">${cvMeta}</span></a>
        <a class="btn btn-outline btn-sm" href="${per.github}" ${linkAttrs('')} data-gc="contact-github" data-gc-title="GitHub (station panel)">GitHub ${icon('external', 14)}</a>
        <a class="btn btn-outline btn-sm" href="${per.linkedin}" ${linkAttrs('')} data-gc="contact-linkedin" data-gc-title="LinkedIn (station panel)">LinkedIn ${icon('external', 14)}</a>
      </div>
      <p class="about-foot">Read the full conventional portfolio in <a href="/cv/" data-gc="fast-view-toggle" data-gc-title="Fast view (/cv/) from station panel">Fast view</a> · press <kbd>F</kbd> anywhere in the 3D world.</p>`;
  }

  function projectCard(pr: Project): string {
    return `
      <article class="panel-project">
        <div class="panel-project-top">
          <h3>${pr.title}</h3>
          ${pr.featured ? '<span class="panel-badge">Featured</span>' : ''}
        </div>
        <p>${pr.summary}</p>
        ${
          pr.results.length
            ? `<ul class="panel-results" aria-label="Results">${pr.results
                .map((r) => `<li><strong>${r.value}</strong><span>${r.label}</span></li>`)
                .join('')}</ul>`
            : ''
        }
        <ul class="tags" aria-label="Stack">${pr.stack.map((t) => `<li>${t}</li>`).join('')}</ul>
        <div class="panel-links">
          <a href="/projects/${pr.slug}/" data-gc="project-page-click" data-gc-title="Project page: ${pr.slug}">Project page ${icon('arrow', 14)}</a>
          <a href="${pr.links.repo}" ${linkAttrs('')} data-gc="contact-github" data-gc-title="Repo: ${pr.slug}">Repository ${icon('external', 14)}</a>
          ${pr.links.demo ? `<a class="is-amber" href="${pr.links.demo}" ${linkAttrs('')} data-gc="demo-click" data-gc-title="Demo: ${pr.slug}">Live demo ${icon('external', 14)}</a>` : ''}
        </div>
      </article>`;
  }

  function buildDrawer(st: Station, token: number): HTMLElement {
    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';
    backdrop.addEventListener('click', () => closeStation());

    const aside = document.createElement('aside');
    aside.className = 'drawer';
    aside.setAttribute('role', 'dialog');
    aside.setAttribute('aria-modal', 'true');
    aside.setAttribute('aria-labelledby', 'drawer-title');
    aside.tabIndex = -1;

    const projects = st.projects.map(projectOf).filter(Boolean) as Project[];
    const tool = toolOf(st.tool);
    const projectHtml = projects.length
      ? `<h3 class="drawer-section-title">${projects.length > 1 ? `Projects · ${projects.length}` : 'Project'}</h3>${projects.map(projectCard).join('')}`
      : '';
    const toolHtml = tool
      ? `
        <h3 class="drawer-section-title">Interactive explainer</h3>
        <div class="drawer-tool-cta">
          <p><strong>${tool.name}</strong>${tool.short}</p>
          <button type="button" class="btn btn-primary btn-sm" id="tool-open-btn">${icon('play', 14)} <span>Open interactive</span></button>
        </div>
        <div id="tool-host" class="tool-host" hidden></div>`
      : '';

    aside.innerHTML = `
      <header class="drawer-head">
        <div class="drawer-toprow">
          <p class="eyebrow eyebrow-sm">${st.name} · ${st.zone}</p>
          <button type="button" class="drawer-close" id="drawer-close" aria-label="Close ${st.name} panel">${icon('close', 18)}</button>
        </div>
        <h2 class="drawer-title" id="drawer-title">${st.name}</h2>
        <p class="drawer-tagline">${st.tagline}</p>
      </header>
      <div class="drawer-body" id="drawer-body">
        ${toolHtml}
        ${projectHtml}
        ${st.slug === 'about' ? aboutPanel() : ''}
      </div>`;

    drawerRoot.append(backdrop, aside);
    requestAnimationFrame(() => {
      if (token !== drawerToken) return;
      backdrop.classList.add('is-open');
      aside.classList.add('is-open');
    });

    aside.querySelector('#drawer-close')?.addEventListener('click', () => closeStation());

    const toolOpen = aside.querySelector<HTMLButtonElement>('#tool-open-btn');
    const toolHost = aside.querySelector<HTMLElement>('#tool-host');
    if (tool && toolOpen && toolHost) {
      toolOpen.addEventListener('click', async () => {
        if (!toolLoaders[tool.id]) return;
        if (destroyTool) {
          destroyTool();
          destroyTool = null;
        }
        toolHost.hidden = false;
        toolHost.innerHTML = '<div class="tool-loading">Loading interactive…</div>';
        try {
          const mod = await toolLoaders[tool.id]!();
          if (token !== drawerToken) return;
          toolHost.innerHTML = '';
          const mount = mod.default;
          const ctx: ToolContext = { reducedMotion: reducedMotion() };
          destroyTool = mount(toolHost, ctx);
          const explainer = document.createElement('div');
          explainer.className = 'tool-explainer';
          explainer.innerHTML = `<strong>What you are seeing.</strong> ${tool.explainer}`;
          toolHost.appendChild(explainer);
          toolOpen.querySelector('span')!.textContent = 'Restart interactive';
          trackEvent(`tool-open-${tool.id}`, `Tool opened: ${tool.name}`);
          toolHost.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        } catch {
          toolHost.innerHTML = '<p class="tool-fallback">The interactive could not be loaded. Try reloading the page or read the explainer in Fast view.</p>';
        }
      });
    }
    return aside;
  }

  function openStation(slug: string, o: { updateUrl?: boolean; fromMenu?: boolean } = {}) {
    const st = stationOf(slug);
    if (!st) {
      toast(`No station called “${slug}”.`);
      return;
    }
    // Tear down any existing drawer immediately (no restore-focus bounce).
    if (activeSlug) destroyActiveDrawer();
    const token = ++drawerToken;
    activeSlug = slug;
    const aside = buildDrawer(st, token);
    releaseDrawer = trapFocus(aside, {
      onEscape: () => closeStation(),
      initialFocus: aside.querySelector<HTMLElement>('#drawer-close'),
    });
    if (o.updateUrl !== false) {
      const url = `/?station=${encodeURIComponent(slug)}`;
      history.replaceState(null, '', url);
    }
    trackEvent(`station-open-${slug}`, `Station opened: ${st.name}`);
    opts.onStationOpen?.(slug);
  }

  function destroyActiveDrawer() {
    if (destroyTool) {
      destroyTool();
      destroyTool = null;
    }
    releaseDrawer?.();
    releaseDrawer = null;
    drawerToken++;
    drawerRoot.innerHTML = '';
    activeSlug = null;
  }

  function closeStation() {
    if (!activeSlug) return;
    const slug = activeSlug;
    destroyActiveDrawer();
    history.replaceState(null, '', '/');
    opts.onStationClose?.(slug);
  }

  /* --------------------------- stations menu ---------------------------- */

  // Number the dots in the generated menu.
  menuEl.querySelectorAll<HTMLElement>('.station-btn').forEach((btn, i) => {
    const dot = btn.querySelector<HTMLElement>('.station-dot');
    if (dot && !dot.textContent?.trim()) dot.textContent = String(i + 1).padStart(2, '0');
    btn.addEventListener('click', () => {
      closeStationsMenu(false);
      const slug = btn.dataset.station;
      if (slug) openStation(slug, { fromMenu: true });
    });
  });

  const isBlocking = () => activeSlug !== null || !menuEl.hidden || !modalRoot.hidden;

  function openStationsMenu() {
    if (isBlocking()) return;
    menuEl.hidden = false;
    releaseMenu = trapFocus(menuEl, {
      onEscape: () => closeStationsMenu(),
      initialFocus: menuClose as HTMLElement,
    });
  }

  function closeStationsMenu(restoreFocus = true) {
    if (menuEl.hidden) return;
    menuEl.hidden = true;
    if (restoreFocus) releaseMenu?.();
    else {
      // Drop trap without bouncing focus back to the menu button; the drawer takes over.
      const r = releaseMenu;
      releaseMenu = null;
      if (r) {
        const active = document.activeElement as HTMLElement | null;
        const prev = document.getElementById('btn-stations');
        prev?.focus({ preventScroll: true });
        r();
        active?.blur();
      }
    }
    releaseMenu = null;
  }

  function toggleStationsMenu() {
    if (menuEl.hidden) openStationsMenu();
    else closeStationsMenu();
  }

  menuClose.addEventListener('click', () => closeStationsMenu());
  menuEl.addEventListener('pointerdown', (e) => {
    if (e.target === menuEl) closeStationsMenu();
  });

  /* ------------------------------ help modal ---------------------------- */

  function openHelp() {
    if (isBlocking()) return;
    modalRoot.hidden = false;
    modalRoot.innerHTML = `
      <div class="modal-root" data-modal-backdrop="help">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="help-title" tabindex="-1">
          <div class="drawer-toprow">
            <p class="eyebrow eyebrow-sm">Controls &amp; accessibility</p>
            <button type="button" class="drawer-close" id="help-close" aria-label="Close controls help">${icon('close', 18)}</button>
          </div>
          <h2 id="help-title">How to explore</h2>
          <dl class="help-grid">
            <div><dt><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> / arrows</dt><dd>Drive the rover and aim the camera</dd></div>
            <div><dt>Drag the scene</dt><dd>Orbit the camera around the rover (touch: drag anywhere on the scene)</dd></div>
            <div><dt>Scroll / pinch</dt><dd>Zoom the camera</dd></div>
            <div><dt><kbd>E</kbd> or <kbd>Enter</kbd></dt><dd>Open the station when the prompt appears</dd></div>
            <div><dt><kbd>Shift</kbd></dt><dd>Boost</dd></div>
            <div><dt><kbd>Q</kbd></dt><dd>Stations menu — open any station directly</dd></div>
            <div><dt><kbd>N</kbd></dt><dd>Toggle day and night</dd></div>
            <div><dt><kbd>M</kbd></dt><dd>Show or hide the minimap</dd></div>
            <div><dt><kbd>O</kbd></dt><dd>Toggle sound (off by default, synthesised in the browser)</dd></div>
            <div><dt><kbd>F</kbd></dt><dd>Switch to Fast view; <kbd>Esc</kbd> also returns from Fast view</dd></div>
            <div><dt><kbd>H</kbd> or <kbd>?</kbd></dt><dd>This help panel</dd></div>
            <div><dt>Gamepad</dt><dd>Left stick drive · right stick camera · A open · Start stations menu</dd></div>
            <div><dt>Touch</dt><dd>Joystick (bottom-left) drives, drag the scene to look, tap <em>Open</em></dd></div>
          </dl>
          <div class="help-notes">
            <p><strong>Keyboard &amp; screen readers.</strong> Every station, project and interactive tool is also reachable without the 3D world: use the <em>Fast view</em> button, the stations menu, or the deep links (<code>/?station=robot-arm</code>). Panels trap focus and close with <kbd>Esc</kbd>.</p>
            <p><strong>Reduced motion.</strong> If your system asks for reduced motion, the camera stops bobbing, particles and idle animations are minimised, and tools redraw only when you change something.</p>
            <p><strong>No WebGL?</strong> The site detects it automatically and opens Fast view instead — the same content, plain HTML.</p>
          </div>
        </div>
      </div>`;
    const backdrop = modalRoot.firstElementChild as HTMLElement;
    const closeBtn = modalRoot.querySelector<HTMLElement>('#help-close')!;
    closeBtn.addEventListener('click', closeHelp);
    backdrop.addEventListener('pointerdown', (e) => {
      if (e.target === backdrop) closeHelp();
    });
    releaseHelp = trapFocus(backdrop, { onEscape: () => closeHelp(), initialFocus: closeBtn });
  }

  function closeHelp() {
    if (modalRoot.hidden) return;
    modalRoot.hidden = true;
    modalRoot.innerHTML = '';
    const r = releaseHelp;
    releaseHelp = null;
    r?.();
  }

  return {
    openStation,
    closeStation,
    openStationsMenu,
    closeStationsMenu,
    openHelp,
    closeHelp,
    toggleStationsMenu,
    isBlocking,
    isStationOpen: () => activeSlug !== null,
    openModalCount: () => (activeSlug !== null ? 1 : 0) + (menuEl.hidden ? 0 : 1) + (modalRoot.hidden ? 0 : 1),
    toast,
    currentStation: () => activeSlug,
  };
}
