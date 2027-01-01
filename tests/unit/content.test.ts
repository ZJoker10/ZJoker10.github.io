import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadProfile, profileSchema, validateReferences } from '../../scripts/content';

const root = resolve(import.meta.dirname, '../..');
const profile = loadProfile();

describe('content/profile.json (single source of truth)', () => {
  it('parses against the zod schema', () => {
    const raw = JSON.parse(readFileSync(resolve(root, 'content/profile.json'), 'utf8'));
    const parsed = profileSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
  });

  it('has the expected stations and every project references a real station', () => {
    expect(profile.stations.map((s) => s.slug)).toEqual([
      'about',
      'robot-arm',
      'control-rig',
      'satellite-dish',
      'ops-tower',
      'arcade',
      'study-terminal',
    ]);
    for (const p of profile.projects) {
      expect(profile.stations.some((s) => s.slug === p.station)).toBe(true);
      expect(p.title.length).toBeGreaterThan(3);
      expect(p.short.length).toBeGreaterThan(20);
      expect(p.stack.length).toBeGreaterThan(0);
      expect(Object.keys(p.links).length).toBeGreaterThan(0);
      for (const url of Object.values(p.links)) expect(url).toMatch(/^https:\/\//);
    }
  });

  it('validates cross references (tools, stations, featured projects, URLs)', () => {
    expect(() => validateReferences(profile)).not.toThrow();
    expect(profile.projects.length).toBeGreaterThanOrEqual(15);
    expect(profile.projects.filter((p) => p.featured).length).toBeGreaterThanOrEqual(6);
    expect(profile.tools).toHaveLength(4);
    expect(profile.tools.map((t) => t.id).sort()).toEqual(['ik', 'nn', 'segmentation', 'trajectory']);
  });

  it('declares no personal phone number and only public contact channels', () => {
    const raw = JSON.stringify(profile);
    expect(raw).not.toMatch(/\+\d{2,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}/);
    expect(profile.personal.email).toBe('zeyadwael464@gmail.com');
    const links = JSON.stringify(profile).toLowerCase();
    expect(links).toContain('github.com/zjoker10');
  });

  it('has a SOURCES.md fact map covering every project and the headline metrics', () => {
    const sources = readFileSync(resolve(root, 'content/SOURCES.md'), 'utf8');
    for (const project of profile.projects) {
      expect(sources, `missing source row for ${project.slug}`).toContain('`' + project.slug + '`');
    }
    // Headline numbers shown in the hero metrics and Fast view cards must be traceable.
    for (const token of ['0.8841', '0.7064', '0.5603', '143', '1 kHz', '47 unit tests']) {
      expect(sources, `missing source token ${token}`).toContain(token);
    }
    // The withdrawn full-run score and the old IK RMSE headline must not return.
    const profileText = JSON.stringify(profile);
    expect(profileText).not.toContain('1.39');
    expect(profileText).not.toContain('0.8083');
    expect(profile.about.highlights.map((h) => h.value + ' ' + h.label).join(' ')).not.toMatch(/MoE|mixture-of-experts/i);
  });

  it('generated TypeScript profile mirrors the JSON content', async () => {
    const mod = await import('../../src/generated/profile');
    expect(mod.profile.personal.name).toBe(profile.personal.name);
    expect(mod.profile.projects.length).toBe(profile.projects.length);
    expect(mod.profile.stations.length).toBe(profile.stations.length);
  });
});

describe('generated pages and metadata', () => {
  const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
  const cvHtml = readFileSync(resolve(root, 'cv/index.html'), 'utf8');

  const idsOf = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);

  it('has no duplicate element ids on the world page', () => {
    const ids = idsOf(indexHtml);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(new Set(dupes)).toEqual(new Set());
  });

  it('has no duplicate element ids on the standalone Fast view page', () => {
    const ids = idsOf(cvHtml);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(new Set(dupes)).toEqual(new Set());
  });

  it('renders the Fast view button on the loading screen and HUD and the hidden Fast view panel', () => {
    expect(indexHtml).toContain('id="loading-fast"');
    expect(indexHtml).toContain('id="btn-fast"');
    expect(indexHtml).toMatch(/<div id="fast-view" class="fv-host" hidden>/);
    expect(indexHtml).toContain('id="world-root"');
    expect(cvHtml).toContain('class="fv"');
    expect(cvHtml).not.toMatch(/class="fv-host"/);
  });

  it('emits real content for crawlers inside the world page, including the Fast view', () => {
    expect(indexHtml).toContain(profile.personal.name);
    expect(indexHtml).toContain('application/ld+json');
    expect(indexHtml).toContain('rel="canonical"');
    expect(indexHtml).toContain('og:image');
    for (const p of profile.projects.filter((x) => x.featured)) {
      expect(indexHtml).toContain(p.title);
    }
  });

  it('has a no-JavaScript fallback and CV download link', () => {
    const cvUrl = profile.cv.file.replace(/^\//, '');
    expect(indexHtml).toContain(cvUrl);
    expect(indexHtml).toContain('<noscript>');
    expect(readFileSync(resolve(root, 'public', cvUrl)).byteLength).toBeGreaterThan(10_000);
  });

  it('builds a project page for every project with canonical and JSON-LD', () => {
    for (const p of profile.projects) {
      const html = readFileSync(resolve(root, 'projects', p.slug, 'index.html'), 'utf8');
      expect(html).toContain('/projects/' + p.slug + '/');
      expect(html).toContain(p.title);
      expect(html).toContain('application/ld+json');
      expect(html).toContain('rel="canonical"');
    }
  });

  it('sitemap lists home, cv and every project on the canonical origin', () => {
    const sitemap = readFileSync(resolve(root, 'public/sitemap.xml'), 'utf8');
    expect(sitemap).toContain('https://zjoker10.github.io/</loc>');
    expect(sitemap).toContain('https://zjoker10.github.io/cv/</loc>');
    for (const p of profile.projects) {
      expect(sitemap).toContain(`https://zjoker10.github.io/projects/${p.slug}/</loc>`);
    }
    const robots = readFileSync(resolve(root, 'public/robots.txt'), 'utf8');
    expect(robots).toContain('Sitemap: https://zjoker10.github.io/sitemap.xml');
  });
});
