#!/usr/bin/env node
/* global window, document, requestAnimationFrame */
/**
 * Repeatable visual + Lighthouse capture of the production build.
 *
 *   npm run capture                 # build, then capture into ./capture-output
 *   node scripts/capture.mjs        # capture the current dist/ (no rebuild)
 *   node scripts/capture.mjs --out some-dir --no-lighthouse
 *
 * Output:
 *   screenshots/01-loader.png             loading screen (held at the physics step)
 *   screenshots/02-spawn.png              world spawn view with HUD + minimap
 *   screenshots/03..09-station-<slug>.png each station (drawer open, camera focused)
 *   screenshots/10-physics-props.png      pushable crates/barrels/cones near the plaza
 *   screenshots/11-achievements.png       achievements modal with local progress
 *   screenshots/12-behind-scenes.png      Behind the scenes modal
 *   screenshots/13-course-gates.png       timed-course START ring and numbered gates
 *   screenshots/14-mobile-spawn.png       mobile viewport (390×844, touch HUD)
 *   screenshots/15-mobile-fast-view.png   mobile viewport Fast view
 *   console-errors.json                  console errors, page errors, failed requests
 *   lighthouse/*.json                    Lighthouse JSON reports
 *   summary.json + index.html            machine-readable + human-readable overview
 *
 * ⚠️  Headless Chromium has no GPU here, so it runs WebGL through SwiftShader
 * (`--enable-unsafe-swiftshader`, `--use-gl=angle`, `--use-angle=swiftshader`,
 * `--ignore-gpu-blocklist`). That is fine for screenshots and functional checks,
 * but frame rates / rendering speed measured under software WebGL are NOT
 * representative of real GPU performance. The same applies to the Lighthouse
 * performance scores for the 3D world; the Fast view (/cv/) is the gate.
 */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = join(root, 'dist');
const argv = process.argv.slice(2);

if (argv.includes('--help')) {
  console.log('Usage: node scripts/capture.mjs [--out <dir>] [--no-lighthouse]');
  process.exit(0);
}

function flagValue(flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

const outDir = resolve(flagValue('--out') ?? join(root, 'capture-output'));
const withLighthouse = !argv.includes('--no-lighthouse');
const shotsDir = join(outDir, 'screenshots');
const lhDir = join(outDir, 'lighthouse');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('[capture] dist/ is missing. Run `npm run build` first (or use `npm run capture`).');
  process.exit(1);
}

const profile = JSON.parse(readFileSync(join(root, 'content', 'profile.json'), 'utf8'));
const stations = profile.stations.map((s) => ({ slug: s.slug, name: s.name }));

/* --------------------------------- Chromium ------------------------------- */

function resolveChromium() {
  const managed = (() => {
    try {
      return chromium.executablePath();
    } catch {
      return undefined;
    }
  })();
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    process.env.CHROME_PATH,
    managed,
    '/home/zeyad/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

const executablePath = resolveChromium();
const SWIFTSHADER_ARGS = [
  '--enable-unsafe-swiftshader',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--ignore-gpu-blocklist',
  '--no-sandbox',
];

/* ------------------------------ static server ----------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
};

function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  if (p.endsWith('/')) p += 'index.html';
  const target = normalize(join(dist, p));
  if (!target.startsWith(dist + sep) && target !== dist) return null;
  if (existsSync(target) && statSync(target).isDirectory()) return join(target, 'index.html');
  return target;
}

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  if (url === '/cv') {
    res.writeHead(301, { Location: '/cv/' });
    res.end();
    return;
  }
  let file = resolveFile(url);
  if (!file || !existsSync(file)) {
    const dir = resolveFile(url + '/');
    if (dir && existsSync(dir)) {
      file = dir;
    } else {
      const nf = join(dist, '404.html');
      res.writeHead(404, { 'Content-Type': MIME['.html'] });
      if (existsSync(nf)) createReadStream(nf).pipe(res);
      else res.end('Not found');
      return;
    }
  }
  const ext = extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
});

await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

/* ------------------------------- diagnostics ------------------------------ */

const consoleErrors = [];
const pageErrors = [];
const requestFailures = [];
let point = 'boot';

function track(page) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const loc = msg.location();
    consoleErrors.push({
      point,
      text: msg.text(),
      url: loc.url || undefined,
      line: loc.lineNumber ?? undefined,
      column: loc.columnNumber ?? undefined,
    });
  });
  page.on('pageerror', (err) => {
    pageErrors.push({ point, text: err.message, stack: err.stack ?? '' });
  });
  page.on('requestfailed', (req) => {
    requestFailures.push({
      point,
      url: req.url(),
      failure: req.failure()?.errorText ?? 'unknown',
    });
  });
}

/* -------------------------------- helpers --------------------------------- */

const screenshots = [];

async function nextFrames(page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise((resolveFrames) => {
        let left = n;
        const step = () => (--left <= 0 ? resolveFrames(true) : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    count,
  );
}

/** Wait for a couple of rendered frames plus a short settle delay. */
async function settle(page, ms = 350) {
  await nextFrames(page, 2);
  if (ms > 0) await page.waitForTimeout(ms);
}

async function shot(page, filename, caption) {
  const full = join(shotsDir, filename);
  await page.screenshot({ path: full, animations: 'disabled' });
  const bytes = statSync(full).size;
  screenshots.push({ file: `screenshots/${filename}`, caption, bytes });
  console.log(`  ✓ ${filename} (${(bytes / 1024).toFixed(0)} kB) — ${caption}`);
}

/* --------------------------------- capture -------------------------------- */

rmSync(outDir, { recursive: true, force: true });
mkdirSync(shotsDir, { recursive: true });
if (withLighthouse) mkdirSync(lhDir, { recursive: true });
console.log(`[capture] ${base} → ${outDir}`);

let browser;
let results = { lighthouse: {}, lighthouseSkipped: !withLighthouse };
let failed = false;

try {
  browser = await chromium.launch({ executablePath, args: SWIFTSHADER_ARGS });

  /* ---------------------------- desktop world --------------------------- */
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await desktop.newPage();
  track(page);

  // 01 — Loader. Hold Rapier's WASM download so the real loading screen (and
  // its progress bar) stays up at the physics step; release it after the shot.
  point = 'loader';
  let releaseWasm;
  const wasmGate = new Promise((ok) => {
    releaseWasm = ok;
  });
  let heldWasm = false;
  let wasmContinued;
  const wasmDone = new Promise((ok) => {
    wasmContinued = ok;
  });
  const wasmPattern = /rapier_wasm3d_bg-.*\.wasm$/;
  await page.route(wasmPattern, async (route) => {
    heldWasm = true;
    await wasmGate;
    try {
      await route.continue();
    } finally {
      wasmContinued();
    }
  });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#loading-fast').waitFor({ state: 'visible', timeout: 5000 });
  await page
    .waitForFunction(
      () => {
        const step = document.getElementById('loading-step');
        return Boolean(step && /physics/i.test(step.textContent ?? ''));
      },
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(120);
  await shot(page, '01-loader.png', 'Loading screen — procedural world bootstrap at the physics step');
  releaseWasm();
  if (heldWasm) await wasmDone;
  await page.unroute(wasmPattern);
  console.log(`  loader hold: wasm ${heldWasm ? 'paused until screenshot' : 'not intercepted'}`);

  // 02 — Spawn.
  point = 'spawn';
  await page.waitForFunction(() => window.__zk?.ready?.() === true, undefined, { timeout: 120_000 });
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 10_000 });
  await page.locator('#hud-top').waitFor({ state: 'visible', timeout: 10_000 });
  await settle(page, 700);
  await shot(page, '02-spawn.png', 'Spawn — workshop rover at the plaza with HUD, controls hint and minimap');

  // 03.. — Every station (drawer open, camera snapped to the station).
  for (let i = 0; i < stations.length; i++) {
    const { slug, name } = stations[i];
    point = `station:${slug}`;
    const number = String(i + 3).padStart(2, '0');
    await page.evaluate((s) => {
      window.__zk.ui.openStation(s);
    }, slug);
    await page.locator('#drawer-root .drawer.is-open').waitFor({ state: 'visible', timeout: 10_000 });
    await page.locator('#drawer-title').waitFor({ state: 'visible', timeout: 5000 });
    await settle(page, 450);
    await shot(page, `${number}-station-${slug}.png`, `Station — ${name} (${slug}) panel with camera focused`);
  }

  // 10 — Pushable physics props around the plaza.
  point = 'props';
  await page.evaluate(() => window.__zk.ui.closeStation());
  await page.evaluate(() => window.__zk.world().teleport(3.8, 4.6, true));
  await settle(page, 500);
  await shot(page, '10-physics-props.png', 'Physics — pushable crates, barrels and cones beside the plaza');

  // 11 — Achievements / local progress modal.
  point = 'achievements';
  await page.locator('#btn-achievements').click();
  await page.locator('#modal-root .achievements-card').waitFor({ state: 'visible', timeout: 5000 });
  await settle(page, 250);
  await shot(page, '11-achievements.png', 'Achievements — local progress, course best time and reset control');
  await page.locator('#ach-close').click();

  // 12 — Behind the scenes modal.
  point = 'behind-scenes';
  await page.locator('#btn-stations').click();
  await page.locator('#stations-menu [data-ui-action="behind-scenes"]').click();
  await page.locator('#modal-root .bts-modal').waitFor({ state: 'visible', timeout: 5000 });
  await settle(page, 250);
  await shot(page, '12-behind-scenes.png', 'Behind the scenes — stack, procedural parts, performance, audio and credits');
  await page.locator('#bts-close').click();

  // 13 — Timed course starting gate and numbered checkpoints.
  point = 'course';
  await page.evaluate(() => window.__zk.world().teleport(8, 8.5, true));
  await settle(page, 450);
  await shot(page, '13-course-gates.png', 'Timed course — yellow START/FINISH gate and checkpoint rings');

  await desktop.close();

  /* ----------------------------- mobile view ---------------------------- */
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const mpage = await mobile.newPage();
  track(mpage);

  point = 'mobile:spawn';
  await mpage.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await mpage.waitForFunction(() => window.__zk?.ready?.() === true, undefined, { timeout: 120_000 });
  await mpage.locator('#loading').waitFor({ state: 'hidden', timeout: 10_000 });
  await mpage.locator('#hud-touch').waitFor({ state: 'visible', timeout: 10_000 });
  await settle(mpage, 700);
  await shot(mpage, '14-mobile-spawn.png', 'Mobile viewport (390×844) — world HUD with virtual joystick');

  point = 'mobile:fast-view';
  await mpage.locator('#btn-fast').click();
  await mpage.locator('#fast-view').waitFor({ state: 'visible', timeout: 5000 });
  await mpage.locator('#fv-h1').waitFor({ state: 'visible', timeout: 5000 });
  await mpage.evaluate(() => document.fonts.ready.then(() => true));
  await settle(mpage, 250);
  await shot(mpage, '15-mobile-fast-view.png', 'Mobile viewport (390×844) — Fast view in place (conventional portfolio)');
  await mobile.close();

  await browser.close();
  browser = undefined;

  /* ------------------------------ Lighthouse ----------------------------- */
  if (withLighthouse) {
    if (executablePath && !process.env.CHROME_PATH) process.env.CHROME_PATH = executablePath;
    const chrome = await chromeLauncher.launch({
      userDataDir: false,
      chromeFlags: [
        '--headless=new',
        '--no-sandbox',
        `--user-data-dir=${join(tmpdir(), `lighthouse-capture-${process.pid}`)}`,
      ],
    });
    try {
      const targets = [
        { id: 'cv-desktop', label: 'Fast view /cv/ (desktop, gate)', path: '/cv/', formFactor: 'desktop' },
        { id: 'cv-mobile', label: 'Fast view /cv/ (mobile)', path: '/cv/', formFactor: 'mobile' },
        { id: 'world-desktop', label: '3D world / (desktop, informational — software WebGL)', path: '/', formFactor: 'desktop' },
      ];
      const lh = {};
      for (const t of targets) {
        console.log(`[lighthouse] ${t.label} …`);
        const flags = {
          port: chrome.port,
          output: 'json',
          logLevel: 'error',
          onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
          formFactor: t.formFactor,
          screenEmulation:
            t.formFactor === 'mobile'
              ? { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false }
              : { mobile: false, width: 1440, height: 900, deviceScaleFactor: 1, disabled: false },
        };
        if (t.formFactor === 'desktop') flags.throttlingMethod = 'simulate';
        const result = await lighthouse(`${base}${t.path}`, flags);
        if (!result?.lhr) throw new Error(`Lighthouse returned no report for ${t.id}`);
        const { lhr } = result;
        writeFileSync(join(lhDir, `${t.id}.json`), JSON.stringify(lhr, null, 2));
        const scores = Object.fromEntries(
          Object.entries(lhr.categories).map(([k, c]) => [k, c.score === null ? 0 : Math.round(c.score * 100)]),
        );
        lh[t.id] = {
          label: t.label,
          path: t.path,
          formFactor: t.formFactor,
          file: `lighthouse/${t.id}.json`,
          scores,
        };
        console.log(
          `  ${t.id}: perf ${scores.performance} · a11y ${scores.accessibility} · best-practices ${scores['best-practices']} · seo ${scores.seo}`,
        );
      }
      results = { lighthouse: lh, lighthouseSkipped: false };
    } finally {
      await chrome.kill();
    }
  }
} catch (err) {
  failed = true;
  console.error('[capture] failed:', err);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

/* --------------------------------- report --------------------------------- */

const capturedAt = new Date().toISOString();
const commit = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
})();

const summary = {
  capturedAt,
  commit,
  renderer: 'Headless Chromium with SwiftShader software WebGL',
  launchArgs: SWIFTSHADER_ARGS,
  note: 'Captured headlessly with SwiftShader software WebGL. Frame rates and rendering speed measured this way are not representative of real GPU performance; 3D-world Lighthouse performance is informational only.',
  desktopViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
  mobileViewport: { width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  screenshots,
  consoleErrors,
  pageErrors,
  requestFailures,
  ...results,
};

writeFileSync(
  join(outDir, 'console-errors.json'),
  JSON.stringify({ capturedAt, consoleErrors, pageErrors, requestFailures }, null, 2),
);
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
writeFileSync(join(outDir, 'index.html'), renderReport(summary));

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function renderReport(s) {
  const lhRows = Object.values(s.lighthouse)
    .map(
      (r) => `<tr>
        <td>${esc(r.label)}</td>
        <td class="num ${r.scores.performance >= 90 ? 'ok' : 'warn'}">${r.scores.performance}</td>
        <td class="num ${r.scores.accessibility >= 90 ? 'ok' : 'warn'}">${r.scores.accessibility}</td>
        <td class="num ${r.scores['best-practices'] >= 90 ? 'ok' : 'warn'}">${r.scores['best-practices']}</td>
        <td class="num ${r.scores.seo >= 90 ? 'ok' : 'warn'}">${r.scores.seo}</td>
        <td><a href="${esc(r.file)}">JSON</a></td>
      </tr>`,
    )
    .join('\n');
  const errorRows = [
    ...s.consoleErrors.map((e) => ({ ...e, kind: 'console.error' })),
    ...s.pageErrors.map((e) => ({ ...e, kind: 'pageerror' })),
    ...s.requestFailures.map((e) => ({ ...e, kind: 'requestfailed', text: `${e.url} — ${e.failure}` })),
  ];
  const errorsHtml = errorRows.length
    ? `<ul class="errors">${errorRows
        .map((e) => `<li><strong>${esc(e.kind)}</strong> <span class="tag">${esc(e.point)}</span> ${esc(e.text)}</li>`)
        .join('')}</ul>`
    : '<p class="clean">No console errors, page errors or failed requests were recorded.</p>';
  const shotsHtml = s.screenshots
    .map(
      (shot) => `<figure>
        <a href="${esc(shot.file)}"><img src="${esc(shot.file)}" alt="${esc(shot.caption)}" loading="lazy" /></a>
        <figcaption><a href="${esc(shot.file)}">${esc(shot.file.replace('screenshots/', ''))}</a><br /><span>${esc(shot.caption)}</span></figcaption>
      </figure>`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Portfolio capture — ${esc(s.capturedAt.slice(0, 10))}${s.commit ? ` @ ${esc(s.commit)}` : ''}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 2rem clamp(1rem, 3vw, 2.5rem) 4rem; background: #0b1020; color: #f4f1e8; font: 15px/1.55 Inter, system-ui, sans-serif; }
  h1 { margin: 0 0 0.25rem; font: 700 clamp(1.6rem, 3vw, 2.2rem)/1.1 'Space Grotesk', system-ui, sans-serif; letter-spacing: -0.02em; }
  h2 { margin: 2.2rem 0 0.75rem; font-size: 1.05rem; text-transform: uppercase; letter-spacing: 0.08em; color: #00e5ff; }
  .meta { color: #9fb0c8; font-family: ui-monospace, monospace; font-size: 0.82rem; }
  .note { margin: 1.25rem 0 0; padding: 0.85rem 1rem; border: 1px solid rgba(255,217,61,.45); border-radius: 10px; background: rgba(255,217,61,.08); color: #ffe9a8; }
  a { color: #00e5ff; }
  table { width: 100%; border-collapse: collapse; background: #111a33; border-radius: 10px; overflow: hidden; }
  th, td { padding: 0.55rem 0.75rem; text-align: left; border-bottom: 1px solid rgba(244,241,232,.08); }
  th { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; color: #9fb0c8; }
  td.num { font-variant-numeric: tabular-nums; font-weight: 700; }
  td.ok { color: #67f5b5; }
  td.warn { color: #ffd93d; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 1rem; }
  figure { margin: 0; background: #111a33; border: 1px solid rgba(244,241,232,.1); border-radius: 12px; overflow: hidden; }
  figure img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; object-position: top left; background: #080d1a; }
  figcaption { padding: 0.6rem 0.75rem 0.75rem; font-size: 0.82rem; }
  figcaption a { font-family: ui-monospace, monospace; font-size: 0.78rem; }
  figcaption span { color: #9fb0c8; }
  .clean { color: #67f5b5; }
  .errors { margin: 0; padding-left: 1.1rem; color: #ffb4b4; }
  .errors li { margin-bottom: 0.4rem; word-break: break-word; }
  .tag { display: inline-block; padding: 0 0.4rem; border-radius: 5px; background: #1b2440; color: #9fb0c8; font-family: ui-monospace, monospace; font-size: 0.75rem; }
  .files { display: flex; gap: 1rem; flex-wrap: wrap; font-family: ui-monospace, monospace; font-size: 0.82rem; }
</style>
</head>
<body>
  <h1>Portfolio capture</h1>
  <p class="meta">${esc(s.capturedAt)}${s.commit ? ` · commit ${esc(s.commit)}` : ''} · ${esc(s.renderer)}</p>
  <p class="note">${esc(s.note)}</p>

  <h2>Lighthouse</h2>
  ${lhRows ? `<table><thead><tr><th>Target</th><th>Performance</th><th>Accessibility</th><th>Best practices</th><th>SEO</th><th>Report</th></tr></thead><tbody>${lhRows}</tbody></table>` : '<p>Lighthouse was skipped for this run.</p>'}

  <h2>Screenshots (${s.screenshots.length})</h2>
  <div class="grid">${shotsHtml}</div>

  <h2>Console errors (${errorRows.length})</h2>
  ${errorsHtml}

  <h2>Artifacts</h2>
  <p class="files"><a href="summary.json">summary.json</a><a href="console-errors.json">console-errors.json</a>${Object.values(s.lighthouse)
    .map((r) => `<a href="${esc(r.file)}">${esc(r.file)}</a>`)
    .join('')}</p>
</body>
</html>`;
}

const errorCount = consoleErrors.length + pageErrors.length + requestFailures.length;
console.log(`[capture] screenshots: ${screenshots.length}`);
console.log(`[capture] console errors: ${consoleErrors.length}, page errors: ${pageErrors.length}, failed requests: ${requestFailures.length}`);
if (!results.lighthouseSkipped) {
  for (const [id, r] of Object.entries(results.lighthouse)) {
    console.log(
      `[capture] lighthouse ${id}: perf ${r.scores.performance} · a11y ${r.scores.accessibility} · best-practices ${r.scores['best-practices']} · seo ${r.scores.seo}`,
    );
  }
}
console.log('[capture] note: frame rates measured under SwiftShader software WebGL are not representative of real GPU performance.');
if (errorCount > 0) console.log('[capture] see console-errors.json for details.');
console.log(`[capture] wrote ${outDir} (${errorCount === 0 && !failed ? 'OK' : failed ? 'FAILED' : 'completed with console errors'})`);

if (failed) process.exit(1);
