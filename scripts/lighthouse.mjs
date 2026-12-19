#!/usr/bin/env node
/**
 * Lighthouse gate for the Fast view (`/cv/`) and optionally the 3D world (`/`).
 *
 *   npm run lighthouse              # audit /cv/ (Fast view) and enforce thresholds
 *   npm run lighthouse -- --world   # also audit / (3D world) and print its scores
 *   npm run lighthouse -- --all     # enforce thresholds on /cv/, / and a project page
 *
 * The script serves `dist/` itself on an ephemeral localhost port, so it needs
 * no running preview server. Set CHROME_PATH to override the Chromium binary.
 */
import { createServer } from 'node:http';
import os from 'node:os';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = join(root, 'dist');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('[lighthouse] dist/ is missing. Run `npm run build` first.');
  process.exit(1);
}

const args = new Set(process.argv.slice(2));
const auditWorld = args.has('--world') || args.has('--all');
const enforceWorld = args.has('--all');

/* ----------------------------- static server ---------------------------- */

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
  if (process.env.LH_DEBUG) console.log('[server]', req.method, url);
  if (url === '/cv') {
    res.writeHead(301, { Location: '/cv/' });
    res.end();
    return;
  }
  let file = resolveFile(url);
  if (!file || !existsSync(file)) {
    // Clean URLs without trailing slash → index.html inside the folder.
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
  const type = MIME[ext] ?? 'application/octet-stream';
  const cache = file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
  createReadStream(file).pipe(res);
});

await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

/* ------------------------------- Lighthouse ----------------------------- */

if (!process.env.CHROME_PATH) {
  const candidates = [
    '/home/zeyad/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  const found = candidates.find((p) => existsSync(p));
  if (found) process.env.CHROME_PATH = found;
}

const chrome = await chromeLauncher.launch({
  userDataDir: false,
  chromeFlags: [
    '--headless=new',
    '--no-sandbox',
    `--user-data-dir=${join(os.tmpdir(), `lighthouse-zk-${process.pid}`)}`,
  ],
});

async function audit(path, { categories = ['performance', 'accessibility', 'best-practices', 'seo'], formFactor = 'desktop' } = {}) {
  const flags = {
    port: chrome.port,
    output: 'json',
    logLevel: 'error',
    onlyCategories: categories,
    formFactor,
    screenEmulation: formFactor === 'mobile' ? { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false } : { mobile: false, width: 1440, height: 900, deviceScaleFactor: 1, disabled: false },
  };
  if (formFactor === 'desktop') flags.throttlingMethod = 'simulate';
  const result = await lighthouse(base + path, flags);
  return result;
}

const thresholds = { performance: 90, accessibility: 90, 'best-practices': 90, seo: 90 };

function scoreTable(lhr) {
  const cats = lhr.categories;
  return Object.fromEntries(Object.entries(cats).map(([k, c]) => [k, c.score === null ? 0 : Math.round(c.score * 100)]));
}

function worstAudits(lhr, limit = 6) {
  const rows = [];
  for (const [id, a] of Object.entries(lhr.audits)) {
    if (a.score === null || a.score === 1 || a.scoreDisplayMode === 'informative' || a.scoreDisplayMode === 'notApplicable') continue;
    rows.push({ id, title: a.title, score: a.score, display: a.displayValue ?? '' });
  }
  return rows.sort((a, b) => (a.score ?? 0) - (b.score ?? 0)).slice(0, limit);
}

let failed = false;
const summary = [];

async function runGate(label, path, { enforce = true, formFactor = 'desktop', cats = thresholds } = {}) {
  const result = await audit(path, { categories: ['performance', 'accessibility', 'best-practices', 'seo'], formFactor });
  const lhr = result.lhr;
  const scores = scoreTable(lhr);
  if (lhr.runtimeError) console.log('  runtimeError:', JSON.stringify(lhr.runtimeError));
  for (const w of lhr.runWarnings ?? []) console.log('  warning:', w);
  summary.push({ label, path, formFactor, scores });
  console.log(`\n[${label}] ${base}${path} (${formFactor})`);
  for (const [k, v] of Object.entries(scores)) console.log(`  ${k.padEnd(16)} ${v}`);
  const bad = [];
  if (enforce) {
    for (const [cat, min] of Object.entries(cats)) {
      if ((scores[cat] ?? 0) < min) bad.push(`${cat} ${scores[cat]} < ${min}`);
    }
  }
  if (bad.length) failed = true;
  for (const row of worstAudits(lhr)) {
    console.log(`    ↓ ${row.id} (${row.score}): ${row.title}${row.display ? ` — ${row.display}` : ''}`);
  }
  if (bad.length) console.log(`  FAIL: ${bad.join(', ')}`);
  else if (enforce) console.log('  PASS');
  return { lhr, scores };
}

try {
  // Fast view: the contractual gate on all four categories, desktop and mobile.
  await runGate('Fast view /cv/', '/cv/', { enforce: true, formFactor: 'desktop' });
  const mobile = await runGate('Fast view /cv/', '/cv/', { enforce: true, formFactor: 'mobile' });

  if (auditWorld) {
    await runGate('3D world /', '/', { enforce: enforceWorld, formFactor: 'desktop', cats: { accessibility: 90, seo: 90 } });
  }
  if (args.has('--all')) {
    await runGate('Project page', '/projects/ik-moe/', { enforce: true, formFactor: 'desktop' });
  }

  console.log('\nSummary:', JSON.stringify(summary));
  console.log(`Mobile Fast view scores: ${JSON.stringify(mobile.scores)}`);
} finally {
  await chrome.kill();
  server.close();
}

if (failed) {
  console.error('\n[lighthouse] One or more thresholds were not met.');
  process.exit(1);
}
console.log('\n[lighthouse] All enforced thresholds met.');
process.exit(0);
