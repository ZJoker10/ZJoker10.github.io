import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';

const root = import.meta.dirname;

/** Every generated HTML page is a Vite entry point (multi-page static site). */
function htmlEntries(): string[] {
  const entries = ['index.html', 'cv/index.html'];
  const projectsDir = resolve(root, 'projects');
  if (existsSync(projectsDir)) {
    for (const slug of readdirSync(projectsDir)) {
      if (existsSync(resolve(projectsDir, slug, 'index.html'))) entries.push(`projects/${slug}/index.html`);
    }
  }
  return entries;
}

export default defineConfig({
  base: '/',
  plugins: [wasm()],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: Object.fromEntries(htmlEntries().map((entry) => [entry.replace(/(\/index)?\.html$/, '').replaceAll('/', '_'), resolve(root, entry)])),
    },
    chunkSizeWarningLimit: 1600,
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
});
