#!/usr/bin/env node
/**
 * External link check for `content/profile.json` and the built HTML in `dist/`.
 *
 * Catches the class of bug where a content edit points at a repository or demo
 * that no longer exists: a dead `github.com/<user>/<repo>` source link shipped
 * once already. Pages of this site itself are skipped — they are covered by the
 * build and the e2e suite, and a page added in the current commit is not live
 * yet when CI runs.
 *
 *   npm run check:links
 *
 * Exit code 1 when a link fails (404/410, other 4xx, or an unreachable host).
 * Bot-protected hosts (LinkedIn answers 999) and 5xx responses are reported but
 * do not fail the run, so a third-party hiccup cannot break the pipeline.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TIMEOUT_MS = 20_000;
const CONCURRENCY = 4;
const ATTEMPTS = 3;

/** Hosts that deliberately answer bots with a non-2xx status. */
const BOT_BLOCKED_HOSTS = new Set(['linkedin.com', 'www.linkedin.com']);
/** Third-party scripts that are not navigable links. */
const SKIP_HOSTS = new Set(['gc.zgo.at']);
/** Own pages, filled from the generated sitemap. */
const ownPages = new Set();

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) walk(full, out);
    else if (name.endsWith('.html')) out.push(full);
  }
  return out;
}

/** Collect every http(s) string value in the content tree. */
function collectFromJson(node, out) {
  if (typeof node === 'string') {
    if (/^https?:\/\//.test(node)) out.add(node.trim());
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectFromJson(item, out);
    return;
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node)) collectFromJson(value, out);
  }
}

function loadOwnPages() {
  const sitemap = join(root, 'dist', 'sitemap.xml');
  if (!existsSync(sitemap)) return;
  for (const match of readFileSync(sitemap, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    ownPages.add(match[1].trim());
  }
}

function collectLinks() {
  const urls = new Set();
  const profile = join(root, 'content', 'profile.json');
  if (existsSync(profile)) collectFromJson(JSON.parse(readFileSync(profile, 'utf8')), urls);

  const dist = join(root, 'dist');
  if (existsSync(dist)) {
    for (const file of walk(dist)) {
      const html = readFileSync(file, 'utf8');
      for (const match of html.matchAll(/href="(https?:\/\/[^"]+)"/g)) urls.add(match[1].trim());
    }
  }
  return [...urls].sort();
}

function skipReason(url) {
  const parsed = new URL(url);
  if (SKIP_HOSTS.has(parsed.hostname)) return 'third-party script';
  const normalized = url.replace(/\/$/, '');
  if (ownPages.has(url) || ownPages.has(`${normalized}/`)) return 'own page';
  return null;
}

async function probe(url) {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const controller = new globalThis.AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'user-agent': 'zk-portfolio-link-check/1.0' },
      });
      await res.body?.cancel();
      if (res.status >= 500 && attempt < ATTEMPTS) {
        await sleep(500 * attempt);
        continue;
      }
      return { status: res.status, error: null };
    } catch (error) {
      if (attempt === ATTEMPTS) {
        const reason = error.name === 'AbortError' ? 'timeout' : error.cause?.code ?? error.message;
        return { status: 0, error: String(reason) };
      }
      await sleep(500 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: 0, error: 'unreachable' };
}

function verdict({ status }, url) {
  if (status === 0) return 'fail';
  if (status >= 200 && status < 400) return 'ok';
  if (status === 999 || status === 403 || status === 429) {
    return BOT_BLOCKED_HOSTS.has(new URL(url).hostname) ? 'skip' : 'fail';
  }
  if (status >= 500) return 'warn';
  return 'fail';
}

loadOwnPages();
const all = collectLinks();
const targets = [];
for (const url of all) {
  const reason = skipReason(url);
  if (reason) continue;
  targets.push(url);
}

console.log(`[links] checking ${targets.length} external URLs (${all.length - targets.length} skipped)`);

const queue = [...targets];
const results = [];
async function worker() {
  while (queue.length > 0) {
    const url = queue.shift();
    const result = await probe(url);
    const kind = verdict(result, url);
    results.push({ url, kind, ...result });
    const detail = result.error ? ` (${result.error})` : '';
    console.log(`  ${kind.padEnd(4)} ${String(result.status || '—').padEnd(4)} ${url}${detail}`);
  }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));

const count = (kind) => results.filter((r) => r.kind === kind).length;
const failed = results.filter((r) => r.kind === 'fail');
console.log(
  `[links] ok ${count('ok')} · skipped ${count('skip')} · warnings ${count('warn')} · failed ${failed.length}`,
);

if (failed.length > 0) {
  console.error('[links] broken links:');
  for (const link of failed.sort((a, b) => a.url.localeCompare(b.url))) {
    console.error(`  ${link.status || link.error} ${link.url}`);
  }
  process.exitCode = 1;
}
