#!/usr/bin/env node
/**
 * Repository structure snapshot for `.architecture/tracking/`.
 *
 * The workspace conventions ask for a Cartograph snapshot before/after
 * structural changes. The installed `@cloudshipai/cartograph` build only ships
 * the OpenCode UI plugin (`install`/`dev`), not a `snapshot` subcommand, so this
 * script produces the equivalent machine-readable snapshot: file tree, import
 * graph, entry points and dependency boundaries.
 *
 *   npm run architecture
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const trackingDir = join(root, '.architecture', 'tracking');

const SCAN_DIRS = ['src', 'scripts', 'tests', 'content', '.github'];
const TOP_FILES = ['index.html', 'vite.config.ts', 'vitest.config.ts', 'playwright.config.ts', 'package.json', 'tsconfig.json', 'eslint.config.js'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', 'generated']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = [];
for (const d of SCAN_DIRS) {
  const full = join(root, d);
  if (existsSync(full)) walk(full, files);
}
for (const f of TOP_FILES) {
  if (existsSync(join(root, f))) files.push(join(root, f));
}

const CODE_EXT = new Set(['.ts', '.js', '.mjs', '.tsx', '.jsx', '.css', '.html', '.json', '.yml', '.yaml', '.md']);
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null; // external package
  let base = resolve(dirname(fromFile), spec);
  const candidates = [base, `${base}.ts`, `${base}.js`, `${base}.mjs`, join(base, 'index.ts'), join(base, 'index.js')];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return relative(root, c).split('\\').join('/');
  }
  return null;
}

const nodes = [];
const edges = [];
for (const abs of files) {
  const path = relative(root, abs).split('\\').join('/');
  const ext = extname(abs).toLowerCase();
  const text = CODE_EXT.has(ext) ? readFileSync(abs, 'utf8') : '';
  const st = statSync(abs);
  const node = {
    path,
    kind: ext.replace('.', '') || 'other',
    bytes: st.size,
    lines: text ? text.split('\n').length : 0,
    layer: path.startsWith('src/world')
      ? 'world'
      : path.startsWith('src/tools')
        ? 'tools'
        : path.startsWith('src/ui')
          ? 'ui'
          : path.startsWith('src/lib')
            ? 'lib'
            : path.startsWith('src/styles')
              ? 'styles'
              : path.startsWith('src/')
                ? 'app'
                : path.startsWith('scripts/')
                  ? 'build-scripts'
                  : path.startsWith('tests/')
                    ? 'tests'
                    : path.startsWith('content/')
                      ? 'content'
                      : path.startsWith('.github/')
                        ? 'ci'
                        : 'config',
  };
  if (ext === '.ts' || ext === '.js' || ext === '.mjs') {
    const deps = new Set();
    const externals = new Set();
    let m;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(text))) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (!spec) continue;
      if (spec.startsWith('.')) {
        const target = resolveImport(abs, spec);
        if (target) {
          deps.add(target);
          edges.push({ from: path, to: target });
        }
      } else if (!spec.startsWith('node:') && !spec.startsWith('/')) {
        externals.add(spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/'));
      }
    }
    node.deps = [...deps].sort();
    node.externals = [...externals].sort();
  }
  nodes.push(node);
}

const entryPoints = [
  { name: 'world page', file: 'index.html', script: 'src/main.ts' },
  { name: 'Fast view (standalone)', file: 'cv/index.html', script: 'src/fast.ts' },
  { name: 'content pipeline', file: 'scripts/build-content.ts' },
  { name: 'lighthouse gate', file: 'scripts/lighthouse.mjs' },
  { name: 'structure snapshot', file: 'scripts/architecture.mjs' },
];

const contentPipeline = {
  source: 'content/profile.json',
  schema: 'scripts/content.ts',
  generator: 'scripts/build-content.ts',
  templates: 'scripts/html.ts',
  facts: 'content/SOURCES.md',
  outputs: [
    'src/generated/profile.ts',
    'index.html',
    'cv/index.html',
    'projects/<slug>/index.html',
    'public/404.html',
    'public/sitemap.xml',
    'public/robots.txt',
    'public/og/*.png',
    'public/site.webmanifest',
    'public/.nojekyll',
  ],
};

const layerCounts = {};
const layerBytes = {};
for (const n of nodes) {
  layerCounts[n.layer] = (layerCounts[n.layer] ?? 0) + 1;
  layerBytes[n.layer] = (layerBytes[n.layer] ?? 0) + n.bytes;
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const snapshot = {
  generator: 'scripts/architecture.mjs (Cartograph-compatible structural snapshot)',
  generatedAt: new Date().toISOString(),
  project: pkg.name,
  version: pkg.version,
  layers: Object.fromEntries(Object.entries(layerCounts).sort().map(([k, v]) => [k, { files: v, bytes: layerBytes[k] }])),
  counts: { files: nodes.length, imports: edges.length },
  entryPoints,
  contentPipeline,
  externalPackages: [...new Set(nodes.flatMap((n) => n.externals ?? []))].sort(),
  nodes,
  edges,
};

mkdirSync(trackingDir, { recursive: true });
const latest = JSON.stringify(snapshot, null, 2) + '\n';
writeFileSync(join(trackingDir, 'latest.json'), latest);
const date = new Date().toISOString().slice(0, 10);
writeFileSync(join(trackingDir, `snapshot-${date}.json`), latest);

console.log(`[architecture] ${nodes.length} files, ${edges.length} internal imports`);
console.log('[architecture] layers:', Object.entries(snapshot.layers).map(([k, v]) => `${k}:${v.files}`).join(' '));
console.log('[architecture] wrote .architecture/tracking/latest.json');
