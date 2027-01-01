import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const STATION_SLUGS = ['about', 'robot-arm', 'control-rig', 'satellite-dish', 'ops-tower', 'arcade', 'study-terminal'];

/** Wait until the 3D world has finished booting (or fail with the page's errors). */
async function waitForWorld(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__zk?.ready?.() === true, undefined, { timeout: 75_000 });
}

/** Serious/critical axe violations for the whole page or a scoped region. */
async function seriousAxeViolations(page: Page, include?: string): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.length} node(s) — ${v.nodes[0]?.target.join(' ')}`);
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

/** True while either Fast-view control (loading screen or world HUD) is visible. */
async function fastViewControlVisible(page: Page): Promise<boolean> {
  return (await page.locator('#loading-fast').isVisible()) || (await page.locator('#btn-fast').isVisible());
}

/**
 * Click whichever Fast-view control is showing: the loader's button, or the
 * HUD button if the world finished booting while the test was looking.
 */
async function clickFastView(page: Page): Promise<void> {
  const loadingFast = page.locator('#loading-fast');
  const hudFast = page.locator('#btn-fast');
  await expect(async () => {
    if (await loadingFast.isVisible()) {
      await loadingFast.click({ timeout: 750 });
    } else {
      await hudFast.click({ timeout: 750 });
    }
  }).toPass({ timeout: 15_000 });
}

test.describe('Fast view & first paint', () => {
  test('a Fast view control is visible within 2 seconds of navigation', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const started = Date.now();
    await expect.poll(() => fastViewControlVisible(page), { timeout: 2000 }).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
    // Real HTML content (Fast view) is in the DOM immediately, even before the world boots.
    await expect(page.locator('#fast-view')).toContainText('Zeyad Kandil');
    await expect(page.locator('#loading-fast')).toHaveText(/Fast view/i);
  });

  test('standalone /cv/ renders the conventional portfolio with working axe checks', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/cv/', { waitUntil: 'load' });
    await expect(page.locator('#fv-h1')).toHaveText('Zeyad Kandil');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Enter 3D world links back to the root.
    await expect(page.locator('a', { hasText: 'Enter 3D world' }).first()).toHaveAttribute('href', '/');
    // CV download.
    const cv = page.locator('a[href="/cv/Zeyad_Kandil_CV_v4.pdf"]').first();
    await expect(cv).toBeVisible();
    // All featured project cards link to their clean URLs.
    expect(await page.locator('.pcard h3 a').count()).toBeGreaterThanOrEqual(6);
    // No horizontal overflow on desktop.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Accessibility audit (WCAG 2.1 A/AA): no serious or critical violations.
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const severe = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(severe.map((v) => `${v.id}: ${v.nodes.length} node(s) — ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('content is single-sourced: pinned projects, hidden licence labels, email fallback and BTS', async ({
    page,
    request,
  }) => {
    const errors = collectErrors(page);
    await page.goto('/cv/', { waitUntil: 'load' });

    // Six pinned featured cards, FleetOps grouped, the rest behind a disclosure.
    await expect(page.locator('#projects > .fv-wrap > .pcards > .pcard')).toHaveCount(6);
    await expect(page.locator('#project-ros2-demo-doctor')).toBeVisible();
    await expect(page.locator('#project-fleetops')).toContainText('3 repositories');
    await expect(page.locator('details.more-projects summary')).toContainText('More projects (9)');
    await expect(page.locator('#projects')).not.toContainText('No licence file');

    // Behind-the-scenes section is present and links back to its permalink.
    await expect(page.locator('.fv-secondary')).toHaveText(
      'Italian & Egyptian citizen · Authorised to work in the EU, no visa sponsorship required',
    );
    await expect(page.locator('#behind-scenes .bts-card')).toHaveCount(4);
    await expect(page.locator('#behind-scenes a[href="/cv/#behind-scenes"]')).toBeVisible();

    // Runtime email assembly: raw HTML is obfuscated, JavaScript installs mailto.
    const raw = await (await request.get('/cv/')).text();
    expect(raw).not.toContain('zeyadwael464@gmail.com');
    expect(raw).toContain('[at]');
    await expect(page.locator('[data-email-link]').first()).toHaveAttribute(
      'href',
      'mailto:zeyadwael464@gmail.com',
    );
    await expect(page.locator('[data-email-text]').first()).toHaveText('zeyadwael464@gmail.com');

    expect(errors).toEqual([]);
  });

  test('in-place Fast view switch keeps state, updates URL, and returns to the world', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await page.evaluate(() => ((window as unknown as { __marker: number }).__marker = 42));

    await expect(page.locator('#btn-fast')).toBeVisible();
    await page.locator('#btn-fast').click();
    await expect(page.locator('body')).toHaveClass(/fast-mode/);
    await expect(page.locator('#fast-view')).toBeVisible();
    await expect(page.locator('#fv-h1')).toHaveText('Zeyad Kandil');
    expect(new URL(page.url()).pathname).toBe('/cv/');
    // No reload happened: JS state survived.
    expect(await page.evaluate(() => (window as unknown as { __marker: number }).__marker)).toBe(42);
    // World is taken out of the accessibility tree & paused.
    await expect(page.locator('#world-root')).toHaveAttribute('aria-hidden', 'true');
    // Heading receives focus for screen readers / keyboard users.
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('fv-h1');
    // Content is readable inside the in-place Fast view.
    await expect(page.locator('#fast-view .pcard').first()).toBeVisible();
    // The world canvas is hidden rather than visible behind the content.
    await expect(page.locator('#world-root')).toBeHidden();

    // Return to the 3D world via the in-place button.
    await page.locator('#fast-view [data-action="enter-world"]').click();
    await expect(page.locator('body')).not.toHaveClass(/fast-mode/);
    await expect(page.locator('#fast-view')).toBeHidden();
    await expect(page.locator('#btn-fast')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    // World keeps running after resuming.
    const before = await page.evaluate(() => window.__zk!.player()!.z);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyW');
    await expect.poll(async () => page.evaluate(() => window.__zk!.player()!.z)).not.toBe(before);
    expect(errors).toEqual([]);
  });

  test('F and Escape toggle Fast view from the keyboard and scroll content', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await page.keyboard.press('KeyF');
    await expect(page.locator('body')).toHaveClass(/fast-mode/);
    await expect(page.locator('#fast-view')).toBeVisible();
    const scrollable = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight * 2);
    expect(scrollable).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).not.toHaveClass(/fast-mode/);
    await expect(page.locator('#btn-fast')).toBeVisible();
  });
});

test.describe('3D world & stations', () => {
  test('boots the world, hides the loader, and shows HUD state', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await expect(page.locator('#loading')).toBeHidden({ timeout: 5000 });
    await expect(page.locator('#hud-top')).toBeVisible();
    await expect(page.locator('#hud-hint')).toBeVisible();
    await expect(page.locator('#gear-count')).toHaveText(/0\/5/);
    await expect(page.locator('#zone-name')).not.toBeEmpty();
    await expect(page.locator('#hud-map')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.worldReady)).toBe('true');
    expect(errors).toEqual([]);
  });

  test('deep link /?station=robot-arm opens the drawer, moves the rover, and Esc closes it', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?station=robot-arm', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    const drawer = page.locator('#drawer-root .drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('heading', { name: 'Robot Arm', level: 2 })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('station')).toBe('robot-arm');
    // Rover was teleported next to the station at (-16, -12).
    const pos = await page.evaluate(() => window.__zk!.player()!);
    expect(Math.hypot(pos.x + 16, pos.z + 12)).toBeLessThan(6.5);
    // Focus is trapped inside the drawer.
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.drawer')))).toBe(true);
    // First Tab from close button stays in drawer.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.drawer')))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
    expect(errors).toEqual([]);
  });

  test('unknown deep link station falls back to the world with a notice', async ({ page }) => {
    await page.goto('/?station=does-not-exist', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await expect(page.locator('#drawer-root .drawer')).toHaveCount(0);
    await expect(page.locator('#toast')).toContainText('does-not-exist');
    expect(new URL(page.url()).search).toBe('');
  });

  test('stations menu (Q) lists all stations and opens one; help (?) and Esc work', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);

    await page.keyboard.press('KeyQ');
    const menu = page.locator('#stations-menu');
    await expect(menu).toBeVisible();
    const buttons = menu.locator('.station-btn');
    await expect(buttons).toHaveCount(STATION_SLUGS.length);
    // Focus is inside the menu.
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('#stations-menu')))).toBe(true);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#stations-menu')))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    // Open "Satellite Dish" station from the menu.
    await page.keyboard.press('KeyQ');
    await menu.locator('[data-station="satellite-dish"]').click();
    await expect(menu).toBeHidden();
    const drawer = page.locator('#drawer-root .drawer');
    await expect(drawer.getByRole('heading', { name: 'Satellite Dish' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // Help modal (opened with ? / Shift+Slash, since H is the horn in the world).
    await page.keyboard.press('Shift+Slash');
    const help = page.locator('#modal-root .modal-card');
    await expect(help).toBeVisible();
    await expect(help).toContainText('How to explore');
    await expect(help).toContainText('Arrow keys');
    await page.keyboard.press('Escape');
    await expect(page.locator('#modal-root .modal-card')).toHaveCount(0);
  });

  test('stations menu, help, achievements and behind-the-scenes dialogs pass axe checks', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);

    await page.keyboard.press('KeyQ');
    await expect(page.locator('#stations-menu')).toBeVisible();
    expect(await seriousAxeViolations(page, '#stations-menu')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.locator('#stations-menu')).toBeHidden();

    await page.keyboard.press('Shift+Slash');
    await expect(page.locator('#modal-root .modal-card')).toBeVisible();
    expect(await seriousAxeViolations(page, '#modal-root')).toEqual([]);
    await page.keyboard.press('Escape');

    await page.locator('#btn-achievements').click();
    await expect(page.locator('#modal-root .achievements-card')).toBeVisible();
    expect(await seriousAxeViolations(page, '#modal-root')).toEqual([]);
    await page.keyboard.press('Escape');

    await page.locator('#btn-stations').click();
    await page.locator('#stations-menu [data-ui-action="behind-scenes"]').click();
    await expect(page.locator('#modal-root .bts-modal')).toBeVisible();
    expect(await seriousAxeViolations(page, '#modal-root')).toEqual([]);
  });

  test('arrow keys move the rover exactly like WASD and Space jumps', async ({ page }) => {
    // Software-rendered CI frames can take ~1s each; the physics poll budgets below need the headroom.
    test.setTimeout(150_000);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    const pos = () => page.evaluate(() => window.__zk!.player()!);
    const moveWith = async (keys: string[], min = 0.5) => {
      const from = await pos();
      for (const k of keys) await page.keyboard.down(k);
      await expect
        .poll(async () => {
          const p = await pos();
          return Math.hypot(p.x - from.x, p.z - from.z);
        }, { timeout: 8000 })
        .toBeGreaterThan(min);
      for (const k of keys) await page.keyboard.up(k);
      const to = await pos();
      return { dx: to.x - from.x, dz: to.z - from.z };
    };

    // Pin the rover to an open spot with a known camera angle.
    await page.evaluate(() => window.__zk!.world()!.teleport(0, 10.4, true));
    const w = await moveWith(['KeyW']);
    expect(Math.hypot(w.dx, w.dz)).toBeGreaterThan(0.5);

    // Reset and repeat with ArrowUp: same direction as W.
    await page.evaluate(() => window.__zk!.world()!.teleport(0, 10.4, true));
    await page.waitForTimeout(150);
    const arrow = await moveWith(['ArrowUp']);
    const lenW = Math.hypot(w.dx, w.dz);
    const lenA = Math.hypot(arrow.dx, arrow.dz);
    expect(w.dx / lenW).toBeCloseTo(arrow.dx / lenA, 1);
    expect(w.dz / lenW).toBeCloseTo(arrow.dz / lenA, 1);

    // Combined arrows mirror W+D: forward is -Z, right is +X at this camera angle.
    await page.evaluate(() => window.__zk!.world()!.teleport(0, 10.4, true));
    await page.waitForTimeout(150);
    const diag = await moveWith(['ArrowUp', 'ArrowRight'], 1.2);
    expect(diag.dz).toBeLessThan(-0.4);
    expect(diag.dx).toBeGreaterThan(0.4);

    // Jump leaves the ground and lands back on it.
    await page.evaluate(() => window.__zk!.world()!.teleport(0, 10.4, true));
    await page.keyboard.press('Space');
    // Airtime is ~0.7s of simulated time and dt is clamped at 50ms per frame,
    // so slow software-rendered CI frames (~1s each) need up to ~15s of wall clock.
    await expect.poll(() => page.evaluate(() => window.__zk!.world()!.playerState().y), { timeout: 15_000 }).toBeGreaterThan(0.1);
    await expect.poll(() => page.evaluate(() => window.__zk!.world()!.playerState().grounded), { timeout: 45_000 }).toBe(true);

    // R respawns at the nearest safe spawn.
    await page.evaluate(() => window.__zk!.world()!.teleport(-21, 7.5, true));
    const before = await pos();
    await page.keyboard.press('KeyR');
    await expect.poll(async () => (await pos()).x, { timeout: 3000 }).not.toBe(before.x);
    const respawned = await pos();
    // Closest safe spawn to Control Rig approach is (-13, 7.5).
    expect(Math.hypot(respawned.x + 13, respawned.z - 7.5)).toBeLessThan(0.5);
  });

  test('sound is off by default, L toggles and persists, and AudioContext never starts before a gesture', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __acCount?: number; AudioContext?: typeof AudioContext };
      w.__acCount = 0;
      const Orig = window.AudioContext;
      if (Orig) {
        class CountingAudioContext extends Orig {
          constructor(...args: ConstructorParameters<typeof AudioContext>) {
            super(...args);
            w.__acCount = (w.__acCount ?? 0) + 1;
          }
        }
        window.AudioContext = CountingAudioContext as unknown as typeof AudioContext;
      }
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    const sound = page.locator('#btn-sound');
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await expect(sound).toHaveAttribute('title', /\(L\)/);
    // No AudioContext on load, even after rendering starts.
    expect(await page.evaluate(() => (window as unknown as { __acCount: number }).__acCount)).toBe(0);

    await page.keyboard.press('KeyL');
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('zk-sound-v1'))).toBe('on');
    expect(await page.evaluate(() => (window as unknown as { __acCount: number }).__acCount)).toBeGreaterThanOrEqual(1);

    // Reload with the remembered preference: UI says on, but no context until a gesture.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => (window as unknown as { __acCount: number }).__acCount)).toBe(0);
    await page.mouse.click(700, 500);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __acCount: number }).__acCount)).toBeGreaterThanOrEqual(1);

    // Mute again and confirm persistence off (and L still works after unlock).
    await page.keyboard.press('KeyL');
    await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('zk-sound-v1'))).toBe('off');
  });

  test('quality toggle switches presets, persists, and Reset objects restores props', async ({ page }) => {
    // Pin the starting preset: on a 4-core CI runner auto-detect picks 'low',
    // which flips the expected toggle direction. Seeding storage makes it deterministic.
    await page.addInitScript(() => {
      try {
        localStorage.setItem('zk-quality-v1', 'high');
      } catch {
        /* ignore */
      }
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    const btn = page.locator('#btn-quality');
    await expect(btn).toHaveAttribute('data-quality', 'high');
    const allProps = await page.evaluate(() => window.__zk!.world()!.propStates().length);
    const toggledProps = await page.evaluate(() => window.__zk!.world()!.propStates().filter((p) => p.enabled).length);
    expect(toggledProps).toBe(allProps);

    await btn.click();
    await expect(btn).toHaveAttribute('data-quality', 'low');
    const lowEnabled = await page.evaluate(() => window.__zk!.world()!.propStates().filter((p) => p.enabled).length);
    expect(lowEnabled).toBe(7);
    expect(await page.evaluate(() => localStorage.getItem('zk-quality-v1'))).toBe('low');

    await page.keyboard.press('KeyP');
    await expect(btn).toHaveAttribute('data-quality', 'high');
    expect(await page.evaluate(() => localStorage.getItem('zk-quality-v1'))).toBe('high');

    // Reset objects restores every prop to its authored rest position.
    await page.evaluate(() => window.__zk!.world()!.resetObjects());
    const props = await page.evaluate(() => window.__zk!.world()!.propStates());
    const crate = props.find((p) => p.kind === 'crate')!;
    expect(crate.x).toBeCloseTo(3.4, 1);
    expect(crate.z).toBeCloseTo(2.8, 1);
    const kinds = new Set(props.map((p) => p.kind));
    expect([...kinds].sort()).toEqual(['barrel', 'cone', 'crate', 'part']);
  });

  test('every station can be opened via deep link and shows its projects', async ({ page }) => {
    const errors = collectErrors(page);
    for (const slug of STATION_SLUGS) {
      await page.goto(`/?station=${slug}`, { waitUntil: 'domcontentloaded' });
      await waitForWorld(page);
      const drawer = page.locator('#drawer-root .drawer');
      await expect(drawer, `station ${slug}`).toBeVisible();
      expect(new URL(page.url()).searchParams.get('station')).toBe(slug);
      // Drawer has at least one project card or tool block.
      expect(await drawer.locator('.panel-project, .drawer-tool-cta, .about-lead').count(), `content in ${slug}`).toBeGreaterThan(0);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

  test('all four interactive explainers mount, animate and render controls', async ({ page }) => {
    const errors = collectErrors(page);
    const cases: { slug: string; heading: string; selector: string }[] = [
      { slug: 'robot-arm', heading: 'Inverse Kinematics Playground', selector: 'canvas' },
      { slug: 'control-rig', heading: 'Trajectory Profile Playground', selector: 'canvas' },
      { slug: 'satellite-dish', heading: 'Segmentation Viewer', selector: 'canvas, img' },
      { slug: 'study-terminal', heading: 'Neural Network Explainer', selector: 'canvas' },
    ];
    for (const c of cases) {
      await page.goto(`/?station=${c.slug}`, { waitUntil: 'domcontentloaded' });
      await waitForWorld(page);
      const drawer = page.locator('#drawer-root .drawer');
      await expect(drawer).toBeVisible();
      const cta = drawer.locator('.drawer-tool-cta');
      await expect(cta).toContainText(c.heading);
      await drawer.locator('#tool-open-btn').click();
      const host = drawer.locator('#tool-host');
      await expect(host).toBeVisible();
      await expect(host.locator('.tool-loading')).toHaveCount(0, { timeout: 20_000 });
      await expect(host.locator('.tool-explainer')).toBeVisible({ timeout: 20_000 });
      await expect(host.locator(c.selector).first()).toBeVisible();
      // Tool is alive: no generic fallback message.
      await expect(host.locator('.tool-fallback')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

  test('day/night, sound and minimap toggles update the HUD', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);

    const theme = page.locator('#btn-theme');
    await expect(theme).toHaveAttribute('aria-pressed', 'false');
    await theme.click();
    await expect(theme).toHaveAttribute('aria-pressed', 'true');
    await expect(theme).toHaveAttribute('aria-label', /day/i);

    const sound = page.locator('#btn-sound');
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'true');

    const map = page.locator('#hud-map');
    await expect(map).toBeVisible();
    await page.keyboard.press('KeyM');
    await expect(map).toBeHidden();
    await page.keyboard.press('KeyM');
    await expect(map).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('collects a golden gear by driving to it and persists the count', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    // Teleport next to the west gear (-10, 3) via the debug handle's world handle.
    await page.evaluate(() => window.__zk!.world()!.teleport(-9.2, 3, true));
    await expect(page.locator('#gear-count')).toHaveText(/1\/5/, { timeout: 5000 });
    await expect(page.locator('#toast')).toBeVisible();
    const stored = await page.evaluate(() => localStorage.getItem('zk-gears-v1'));
    expect(stored).toBeTruthy();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await expect(page.locator('#gear-count')).toHaveText(/1\/5/);
  });
});

test.describe('Fallbacks, mobile & reduced motion', () => {
  test('auto-switches to Fast view when WebGL is unavailable', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
        return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toHaveClass(/fast-mode/, { timeout: 10_000 });
    await expect(page.locator('#fast-view')).toBeVisible();
    await expect(page.locator('#fv-h1')).toHaveText('Zeyad Kandil');
    await expect(page.locator('#toast')).toContainText(/WebGL/i);
    // Fast view URL is left at / when it was a fallback (content is still addressable at /cv/).
    expect(new URL(page.url()).pathname).toBe('/');
    // Reading content still works without WebGL.
    await expect(page.locator('#fast-view .pcard').first()).toBeVisible();
  });

  test('touch / mobile layout shows touch controls and keeps the page usable', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => fastViewControlVisible(page), { timeout: 2000 }).toBe(true);
    // The Fast view on mobile is usable immediately.
    await clickFastView(page);
    await expect(page.locator('#fast-view')).toBeVisible();
    await expect(page.locator('#fv-h1')).toHaveText('Zeyad Kandil');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    // Back to the world: touch HUD appears once ready.
    await page.locator('#fast-view [data-action="enter-world"]').click();
    await waitForWorld(page);
    await expect(page.locator('#hud-touch')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#hud-touch')).toHaveCSS('display', 'flex');
    await expect(page.locator('#joystick')).toBeVisible();
    await expect(page.locator('#hud-map')).toBeHidden();
    // On narrow screens the button label collapses to an icon; it must stay named.
    await expect(page.locator('#btn-fast')).toHaveAccessibleName(/fast view/i);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('reduced motion preference is respected without breaking the world', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await expect(page.locator('#btn-fast')).toBeVisible();
    await page.locator('#btn-fast').click();
    await expect(page.locator('#fast-view')).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  });

  test('project pages, CV PDF, sitemap, robots and 404 exist as static files', async ({ request }) => {
    const project = await request.get('/projects/ik-moe/');
    expect(project.status()).toBe(200);
    const html = await project.text();
    expect(html).toContain('Explainable MoE Inverse Kinematics');
    expect(html).toContain('rel="canonical"');
    expect(html).toContain('https://zjoker10.github.io/projects/ik-moe/');

    const cv = await request.get('/cv/Zeyad_Kandil_CV_v4.pdf');
    expect(cv.status()).toBe(200);
    expect(cv.headers()['content-type']).toContain('pdf');

    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain('https://zjoker10.github.io/cv/');

    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Sitemap: https://zjoker10.github.io/sitemap.xml');

    const notFound = await request.get('/404.html');
    expect(notFound.status()).toBe(200);
    expect(await notFound.text()).toContain('Fast view');

    const og = await request.get('/og/og.png');
    expect(og.status()).toBe(200);
    expect(og.headers()['content-type']).toContain('image/png');
  });
});

test.describe('Achievements, progress & timed course', () => {
  test('achievements modal lists local progress and reset clears every key', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);

    // Recorded on station open and explainer open.
    await page.goto('/?station=control-rig', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await expect(page.locator('#drawer-root .drawer')).toBeVisible();
    const progress = await page.evaluate(() => JSON.parse(localStorage.getItem('zk-achievements-v1') ?? '{}'));
    expect(progress.stations).toContain('control-rig');
    await page.locator('#drawer-root #tool-open-btn').click();
    await expect(page.locator('#drawer-root .tool-explainer')).toBeVisible({ timeout: 20_000 });
    const afterTool = await page.evaluate(() => JSON.parse(localStorage.getItem('zk-achievements-v1') ?? '{}'));
    expect(afterTool.explainers).toContain('trajectory');

    // HUD button and stations menu both open the same modal.
    await page.keyboard.press('Escape');
    await page.locator('#btn-achievements').click();
    const modal = page.locator('#modal-root .achievements-card');
    await expect(modal).toBeVisible();
    await expect(modal.locator('.ach-item')).toHaveCount(4);
    await expect(modal).toContainText('No time yet');
    await page.keyboard.press('Escape');

    await page.locator('#btn-stations').click();
    await page.locator('#stations-menu [data-ui-action="achievements"]').click();
    await expect(page.locator('#modal-root .achievements-card')).toBeVisible();
    await page.locator('#ach-reset').click();
    for (const key of ['zk-achievements-v1', 'zk-gears-v1', 'zk-course-best-v1']) {
      expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
    }
    expect(await page.evaluate(() => window.__zk!.world()!.gearStats().count)).toBe(0);
    await expect(page.locator('#gear-count')).toHaveText(/0\/5/);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });

  test('behind the scenes panel is reachable from the stations menu', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    await page.locator('#btn-stations').click();
    await page.locator('#stations-menu [data-ui-action="behind-scenes"]').click();
    const modal = page.locator('#modal-root .bts-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Behind the scenes');
    await expect(modal).toContainText('Procedural parts');
    await expect(modal).toContainText('Web Audio API');
    await expect(modal.locator('a[href="/cv/#behind-scenes"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  });

  test('timed course starts, advances through gates, records a local best time', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    const status = () => page.evaluate(() => window.__zk!.world()!.courseStatus());
    const hop = async (x: number, z: number, expectedCheckpoint?: number) => {
      await page.evaluate(([cx, cz]) => window.__zk!.world()!.teleport(cx, cz, true), [x, z]);
      if (expectedCheckpoint !== undefined) {
        await expect.poll(async () => (await status()).checkpoint, { timeout: 4000 }).toBe(expectedCheckpoint);
      } else {
        await page.waitForTimeout(180);
      }
    };

    expect((await status()).mode).toBe('idle');
    await hop(0, 0);
    await hop(8, 8.5);
    await expect.poll(async () => (await status()).mode).toBe('running');
    await hop(-12, 12, 1);
    await hop(-13, -7, 2);
    await hop(0, -15, 3);
    await hop(13, -7, 4);
    await hop(14, 11, 5);
    await hop(0, 0);
    await hop(8, 8.5);
    await expect.poll(async () => (await status()).mode).toBe('idle');
    const best = await page.evaluate(() => localStorage.getItem('zk-course-best-v1'));
    expect(Number(best)).toBeGreaterThan(0);
    const progress = await page.evaluate(() => JSON.parse(localStorage.getItem('zk-achievements-v1') ?? '{}'));
    expect(progress.challengeTried).toBe(true);

    await page.locator('#btn-achievements').click();
    await expect(page.locator('#modal-root .achievements-card')).toContainText(/Best time:\s*\d+:\d+\.\d/);
    await page.keyboard.press('Escape');
  });
});

test.describe('World HUD affordances', () => {
  test('CV / Contact stays visible and keyboard-focusable', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForWorld(page);
    const cv = page.locator('#btn-cv');
    await expect(cv).toBeVisible();
    await expect(cv).toHaveAttribute('href', '/cv/#contact');
    await cv.focus();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('btn-cv');
    expect(errors).toEqual([]);
  });
});
