import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';
import type { Profile, Project } from './content';
import { loadProfile } from './content';
import { renderFastPage, renderNotFoundPage, renderProjectPage, renderWorldPage, esc } from './html';

const root = process.cwd();
const out = (rel: string) => resolve(root, rel);
const write = (rel: string, content: string) => {
  const file = out(rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

const P = loadProfile();
const origin = P.meta.siteUrl.replace(/\/$/, '');

/* 1. Typed data for the app (single source of truth -> TS module) */
write(
  'src/generated/profile.ts',
  `// AUTO-GENERATED from content/profile.json by scripts/build-content.ts — do not edit.
import type { Profile } from '../../scripts/content';
export const profile: Profile = ${JSON.stringify(P, null, 2)} as const;
`,
);

/* 2. HTML entry points */
write('index.html', renderWorldPage(P));
write('cv/index.html', renderFastPage(P));
for (const pr of P.projects) {
  write(`projects/${pr.slug}/index.html`, renderProjectPage(P, pr));
}
write('public/404.html', renderNotFoundPage(P));

/* 3. sitemap + robots + .nojekyll */
const today = P.meta.updated;
const urls: { loc: string; priority: string }[] = [
  { loc: `${origin}/`, priority: '1.0' },
  { loc: `${origin}/cv/`, priority: '0.9' },
  ...P.projects.map((pr) => ({ loc: `${origin}/projects/${pr.slug}/`, priority: pr.featured ? '0.7' : '0.5' })),
];
write(
  'public/sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${today}</lastmod><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`,
);
write('public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
write('public/.nojekyll', '');

/* 4. Open Graph images (SVG -> PNG with sharp) */
function wrapText(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > max) {
      if (line) lines.push(line.trim());
      line = word;
    } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line.trim());
  return lines;
}

function escXml(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function ogSvg(o: { eyebrow: string; title: string; lines: string[]; chips: string[]; tag: string }): string {
  const titleSize = o.title.length > 26 ? 62 : 78;
  const titleLines = wrapText(o.title, o.title.length > 26 ? 24 : 20);
  const titleStart = titleLines.length > 2 ? 220 : 250;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M40 0H0V40" fill="none" stroke="#00E5FF" stroke-opacity="0.10" stroke-width="1"/>
    </pattern>
    <radialGradient id="glow" cx="85%" cy="10%" r="70%">
      <stop offset="0%" stop-color="#00E5FF" stop-opacity="0.28"/>
      <stop offset="60%" stop-color="#00E5FF" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="#0B1020"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect x="56" y="56" width="108" height="108" rx="18" fill="#00E5FF"/>
  <text x="110" y="131" text-anchor="middle" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-weight="bold" font-size="50" fill="#0B1020">ZK</text>
  <text x="190" y="96" font-family="DejaVu Sans Mono, monospace" font-size="20" fill="#00E5FF" letter-spacing="3">${escXml(o.eyebrow.toUpperCase())}</text>
  <text x="190" y="130" font-family="DejaVu Sans, sans-serif" font-size="24" fill="#9FB3D9">Zeyad Kandil · zjoker10.github.io</text>
  ${titleLines
    .map(
      (l, i) =>
        `<text x="56" y="${titleStart + i * (titleSize + 6)}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-weight="bold" font-size="${titleSize}" fill="#F4F1E8">${escXml(l)}</text>`,
    )
    .join('\n  ')}
  ${o.lines
    .slice(0, 3)
    .map(
      (l, i) =>
        `<text x="56" y="${titleStart + titleLines.length * (titleSize + 6) + 16 + i * 38}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="27" fill="#C7D2E5">${escXml(l)}</text>`,
    )
    .join('\n  ')}
  ${o.chips
    .slice(0, 3)
    .map((c, i) => {
      const w = Math.min(420, 40 + c.length * 12);
      return `<g transform="translate(${56 + [0, 380, 760][i]}, 520)"><rect width="${w}" height="52" rx="10" fill="#141C33" stroke="#00E5FF" stroke-opacity="0.55"/><text x="20" y="34" font-family="DejaVu Sans Mono, monospace" font-size="21" fill="#FFD93D">${escXml(c)}</text></g>`;
    })
    .join('\n  ')}
  <text x="1144" y="592" text-anchor="end" font-family="DejaVu Sans Mono, monospace" font-size="18" fill="#8A9BB8">${escXml(o.tag)}</text>
</svg>`;
}

async function writeOg(rel: string, svg: string) {
  const file = out(rel);
  mkdirSync(dirname(file), { recursive: true });
  await sharp(Buffer.from(svg)).resize(1200, 630).png({ compressionLevel: 9 }).toFile(file);
}

async function generateOg(p: Profile) {
  const per = p.personal;
  await writeOg(
    'public/og/og.png',
    ogSvg({
      eyebrow: `${per.headline} · ${per.location}`,
      title: per.name,
      lines: ['Inverse kinematics · motion control · computer vision', 'Robot fleet infrastructure — measurable, tested, open.'],
      chips: ['0.8841 IoU · WHU buildings', '0.7064 IoU · LoveDA water', '143 tests · ROS 2 control'],
      tag: 'interactive 3D portfolio',
    }),
  );
  for (const pr of p.projects) {
    await writeOg(`public/og/project-${pr.slug}.png`, ogSvgForProject(pr));
  }
}

function ogSvgForProject(pr: Project): string {
  const chips = pr.results.map((r) => `${r.value} — ${r.label.split(/[—-]/)[0].trim()}`.slice(0, 34));
  return ogSvg({
    eyebrow: 'Project',
    title: pr.title,
    lines: wrapText(pr.short, 64),
    chips: chips.slice(0, 3),
    tag: pr.stack.slice(0, 4).join(' · '),
  });
}

/* 5. manifest */
write(
  'public/site.webmanifest',
  JSON.stringify({
    name: `${P.personal.name} — ${P.personal.headline}`,
    short_name: 'ZK',
    start_url: '/',
    display: 'standalone',
    background_color: '#0B1020',
    theme_color: '#0B1020',
    icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
  }),
);

await generateOg(P);
console.log(
  `[content] profile ok — ${P.projects.length} projects, ${P.stations.length} stations, ${P.tools.length} tools, ${urls.length} URLs, ${P.projects.length + 1} OG images`,
);
