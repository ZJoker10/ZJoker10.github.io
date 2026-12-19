import type { Profile, Project, Station } from './content';

export function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const origin = (p: Profile) => p.meta.siteUrl.replace(/\/$/, '');

export function icon(name: string, size = 18): string {
  const paths: Record<string, string> = {
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
    sound: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
    map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/>',
    stations: '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="12" cy="19" r="2"/><path d="m6.7 10.6 3.6-3.6M13.7 6.9l3.6 3.7M17.3 13.4l-3.6 3.6M10.3 17.1l-3.6-3.7"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><path d="M12 17h.01"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    external: '<path d="M7 17 17 7M9 7h8v8"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 6 10-6"/>',
    code: '<path d="m8 6-6 6 6 6M16 6l6 6-6 6M14 4l-4 16"/>',
    pin: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
    quality: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/>',
  };
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] ?? ''}</svg>`;
}

function stationOf(p: Profile, slug: string | null): Station | undefined {
  return p.stations.find((s) => s.slug === slug);
}

function projectList(p: Profile, slugs: string[]): Project[] {
  return slugs.map((s) => p.projects.find((x) => x.slug === s)).filter(Boolean) as Project[];
}

function citizenshipLine(citizenships: string[], workAuthorization: string): string {
  const labels: Record<string, string> = { Italy: 'Italian', Egypt: 'Egyptian' };
  const names = citizenships.map((c) => labels[c] ?? c);
  const citizenWord = names.length === 2 ? 'citizen' : 'citizens';
  const hasItaly = citizenships.includes('Italy');
  const auth =
    hasItaly && /no visa sponsorship required/i.test(workAuthorization)
      ? 'Authorised to work in the EU, no visa sponsorship required'
      : workAuthorization;
  return `${names.join(' & ')} ${citizenWord} · ${auth}`;
}

/** Licence badge text; empty or "No licence file" is hidden rather than shown as a negative label. */
function licenseText(license: string): string {
  const trimmed = license.trim();
  return trimmed === 'No licence file' ? '' : trimmed;
}

/* ------------------------------------------------------------------ */
/* Fast view section (shared by `/` hidden panel and standalone /cv/)  */
/* ------------------------------------------------------------------ */

export interface FastViewOpts {
  standalone: boolean;
}

export function renderFastView(p: Profile, opts: FastViewOpts): string {
  const per = p.personal;
  const cvs = p.education;
  const stationName = (slug: string | null) => stationOf(p, slug)?.name ?? 'Project';
  const langLine = per.languages.map((l) => `${l.name} (${l.level.split(' — ')[0]})`).join(' · ');
  const layout = p.featuredLayout;
  const groupById = new Map(layout.groups.map((g) => [g.id, g]));
  const projectBySlug = new Map(p.projects.map((pr) => [pr.slug, pr]));
  const pinnedSlugs = new Set<string>(layout.groups.flatMap((g) => g.slugs));
  for (const id of layout.order) {
    if (projectBySlug.has(id)) pinnedSlugs.add(id);
  }
  const moreProjects = p.projects.filter((pr) => !pinnedSlugs.has(pr.slug));
  const featuredCount = layout.order.length;

  const enterBtn = opts.standalone
    ? `<a class="btn btn-primary btn-sm" href="/">Enter 3D world ${icon('arrow', 16)}</a>`
    : `<button class="btn btn-primary btn-sm" type="button" data-action="enter-world">Enter 3D world ${icon('arrow', 16)}</button>`;

  const projectCardHtml = (pr: Project): string => {
    const lic = licenseText(pr.license);
    return `
      <article class="pcard" id="project-${esc(pr.slug)}" aria-labelledby="pc-${esc(pr.slug)}">
        <div class="pcard-top">
          <p class="eyebrow eyebrow-sm">${esc(stationName(pr.station))}</p>
          ${lic ? `<span class="lic">${esc(lic)}</span>` : ''}
        </div>
        <h3 id="pc-${esc(pr.slug)}"><a href="/projects/${esc(pr.slug)}/">${esc(pr.title)}</a></h3>
        <p class="pcard-short">${esc(pr.short)}</p>
        ${
          pr.results.length
            ? `<ul class="metrics" aria-label="Results">${pr.results
                .map((r) => `<li><strong>${esc(r.value)}</strong><span>${esc(r.label)}</span></li>`)
                .join('')}</ul>`
            : ''
        }
        <ul class="tags" aria-label="Stack">${pr.stack.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <div class="pcard-links">
          <a href="/projects/${esc(pr.slug)}/">Details ${icon('arrow', 14)}</a>
          <a href="${esc(pr.links.repo)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="Repo: ${esc(pr.slug)}">Repository ${icon('external', 14)}</a>
          ${
            pr.links.demo
              ? `<a href="${esc(pr.links.demo)}" target="_blank" rel="noopener noreferrer">Live demo ${icon('external', 14)}</a>`
              : ''
          }
        </div>
      </article>`;
  };

  const groupCardHtml = (g: (typeof layout.groups)[number]): string => `
      <article class="pcard pcard-group" id="project-${esc(g.id)}" aria-labelledby="pc-${esc(g.id)}">
        <div class="pcard-top">
          <p class="eyebrow eyebrow-sm">${esc(stationName(projectBySlug.get(g.slugs[0] ?? '')?.station ?? null))} · ${g.slugs.length} repositories</p>
          <span class="lic">Group</span>
        </div>
        <h3 id="pc-${esc(g.id)}">${esc(g.title)}</h3>
        <p class="pcard-short">${esc(g.short)}</p>
        ${
          g.results.length
            ? `<ul class="metrics" aria-label="Results">${g.results
                .map((r) => `<li><strong>${esc(r.value)}</strong><span>${esc(r.label)}</span></li>`)
                .join('')}</ul>`
            : ''
        }
        <ul class="tags" aria-label="Stack">${g.stack.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <div class="pcard-links">
          ${g.slugs
            .map((slug) => projectBySlug.get(slug))
            .filter((x): x is Project => Boolean(x))
            .map(
              (pr) =>
                `<a href="/projects/${esc(pr.slug)}/">${esc(pr.title)} ${icon('arrow', 14)}</a>`,
            )
            .join('')}
          ${g.links
            .map(
              (l) =>
                `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="Repo: ${esc(l.label)}">${esc(l.label)} ${icon('external', 14)}</a>`,
            )
            .join('')}
        </div>
      </article>`;

  const projectCards = layout.order
    .map((id) => {
      const group = groupById.get(id);
      if (group) return groupCardHtml(group);
      const pr = projectBySlug.get(id);
      return pr ? projectCardHtml(pr) : '';
    })
    .filter(Boolean)
    .join('\n');

  const moreCards = moreProjects.map(projectCardHtml).join('\n');

  const expItems = p.experience
    .map(
      (e) => `
      <article class="timeline-item">
        <p class="when">${esc(e.start)} — ${esc(e.end)}</p>
        <h3>${esc(e.role)}</h3>
        <p class="where">${[e.org, e.location].filter(Boolean).map(esc).join(' · ')}</p>
        ${e.bullets.length ? `<ul class="bullets">${e.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
      </article>`,
    )
    .join('\n');

  const eduItems = cvs
    .map(
      (e) => `
      <article class="timeline-item">
        <p class="when">${esc(e.start)}${e.start && e.end ? ' — ' : ''}${esc(e.end)}</p>
        <h3>${esc(e.degree)}</h3>
        <p class="where">${esc(e.institution)}${e.location ? ` · ${esc(e.location)}` : ''}</p>
        <p class="note">${esc(e.notes)}</p>
      </article>`,
    )
    .join('\n');

  const certItems = p.certifications
    .map(
      (c) =>
        `<li><span class="cert-name">${esc(c.name)}</span><span class="cert-meta">${esc(c.issuer)}${c.date ? ` · ${esc(c.date)}` : ''}</span></li>`,
    )
    .join('');

  const skillBlocks = p.skills
    .map(
      (s) => `
      <section class="skill-group" aria-label="${esc(s.category)}">
        <h3>${esc(s.category)}</h3>
        <ul class="tags tags-lg">${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
      </section>`,
    )
    .join('\n');

  return `
<div class="fv"${opts.standalone ? ' id="fast-view"' : ''} data-standalone="${opts.standalone}">
  <a class="fv-skip" href="#fv-main">Skip to content</a>
  <header class="fv-top" id="top">
    <a class="fv-brand" href="#top" aria-label="ZK Zeyad Kandil — top">
      <span class="fv-mark" aria-hidden="true">ZK</span>
      <span class="fv-brand-name">Zeyad Kandil</span>
    </a>
    <nav class="fv-nav" aria-label="Sections">
      <a href="#about">About</a>
      <a href="#projects">Projects</a>
      <a href="#skills">Skills</a>
      <a href="#experience">Experience</a>
      <a href="#behind-scenes">Behind the scenes</a>
      <a href="#contact">Contact</a>
    </nav>
    <div class="fv-top-actions">
      <a class="btn btn-outline btn-sm hide-sm" href="${esc(p.cv.file)}" download data-gc="cv-download" data-gc-title="CV download (header)">CV</a>
      ${enterBtn}
    </div>
  </header>

  <main id="fv-main">
    <section class="fv-hero" id="about" aria-labelledby="fv-h1">
      <div class="fv-wrap">
        <p class="eyebrow">${esc(per.headline)} · ${esc(per.location)}</p>
        <h1 id="fv-h1">${esc(per.name)}</h1>
        <p class="fv-availability">${esc(per.availability)}</p>
        <p class="fv-lead">${esc(per.subheadline)}</p>
        <p class="fv-summary">${esc(per.summary)}</p>
        <p class="fv-secondary">${esc(citizenshipLine(per.citizenships, per.workAuthorization))}</p>
        <ul class="fv-chips" aria-label="Key facts">
          <li class="chip">Languages: ${esc(langLine)}</li>
        </ul>
        <div class="fv-cta">
          <a class="btn btn-dark" href="#" data-email-link data-gc="contact-email" data-gc-title="Email (hero)">${icon('mail', 18)} Email me</a>
          <a class="btn btn-outline" href="${esc(p.cv.file)}" download data-gc="cv-download" data-gc-title="CV download (hero)">${icon('download', 18)} ${esc(p.cv.label)} <span class="btn-meta">${esc(p.cv.meta)}</span></a>
          <a class="btn btn-outline" href="${esc(per.github)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="GitHub (hero)">GitHub ${icon('external', 16)}</a>
          <a class="btn btn-outline" href="${esc(per.linkedin)}" target="_blank" rel="noopener noreferrer" data-gc="contact-linkedin" data-gc-title="LinkedIn (hero)">LinkedIn ${icon('external', 16)}</a>
        </div>
        <dl class="fv-stats" aria-label="Highlights">
          ${p.about.highlights.map((h) => `<div><dt>${esc(h.value)}</dt><dd>${esc(h.label)}</dd></div>`).join('')}
        </dl>
      </div>
    </section>

    <section class="fv-section" id="projects" aria-labelledby="h-projects">
      <div class="fv-wrap">
        <div class="section-head">
          <div>
            <p class="eyebrow eyebrow-sm">Portfolio</p>
            <h2 id="h-projects">Selected projects</h2>
          </div>
          <p class="section-note">Every number below is reported in the linked repository. ${featuredCount} featured builds; more context on each project page.</p>
        </div>
        <div class="pcards">
${projectCards}
        </div>
        <details class="more-projects">
          <summary>More projects (${moreProjects.length})</summary>
          <div class="pcards more-projects-grid">
${moreCards}
          </div>
        </details>
      </div>
    </section>

    <section class="fv-section fv-section-alt" id="skills" aria-labelledby="h-skills">
      <div class="fv-wrap">
        <div class="section-head">
          <div>
            <p class="eyebrow eyebrow-sm">Toolbox</p>
            <h2 id="h-skills">Skills</h2>
          </div>
        </div>
        <div class="skills-grid">
${skillBlocks}
        </div>
      </div>
    </section>

    <section class="fv-section" id="experience" aria-labelledby="h-experience">
      <div class="fv-wrap">
        <div class="section-head">
          <div>
            <p class="eyebrow eyebrow-sm">Background</p>
            <h2 id="h-experience">Experience &amp; education</h2>
          </div>
        </div>
        <div class="two-col">
          <div>
            <h3 class="col-title">Experience</h3>
            <div class="timeline">
${expItems}
            </div>
          </div>
          <div>
            <h3 class="col-title">Education</h3>
            <div class="timeline">
${eduItems}
            </div>
          </div>
        </div>
        <div class="certs">
          <h3 class="col-title">Courses &amp; certifications</h3>
          <ul class="cert-list">${certItems}</ul>
        </div>
      </div>
    </section>

    <section class="fv-section fv-section-dark" id="contact" aria-labelledby="h-contact">
      <div class="fv-wrap">
        <p class="eyebrow eyebrow-sm">Get in touch</p>
        <h2 id="h-contact">Contact</h2>
        <p class="fv-contact-lead">${esc(per.availability)}</p>
        <div class="contact-grid">
          <a class="contact-card" href="#" data-email-link data-gc="contact-email" data-gc-title="Email (contact)">
            <span class="contact-k">Email</span><span class="contact-v" data-email-text>zeyadwael464 [at] gmail [dot] com</span>
          </a>
          <a class="contact-card" href="${esc(per.github)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="GitHub (contact)">
            <span class="contact-k">GitHub</span><span class="contact-v">github.com/${esc(per.githubHandle)}</span>
          </a>
          <a class="contact-card" href="${esc(per.linkedin)}" target="_blank" rel="noopener noreferrer" data-gc="contact-linkedin" data-gc-title="LinkedIn (contact)">
            <span class="contact-k">LinkedIn</span><span class="contact-v">in/zeyadkandil</span>
          </a>
          <a class="contact-card" href="${esc(p.cv.file)}" download data-gc="cv-download" data-gc-title="CV download (contact)">
            <span class="contact-k">Curriculum vitae</span><span class="contact-v">${esc(p.cv.label)} (${esc(p.cv.meta)})</span>
          </a>
        </div>
        <p class="privacy">No cookies and no tracking. This site uses cookieless GoatCounter analytics to count page views and a few clicks — such as CV downloads — aggregated, never sold or shared. <a href="#top">Back to top ↑</a></p>
        <noscript><p class="noscript-email">Email (copy manually): <code>zeyadwael464 [at] gmail [dot] com</code></p></noscript>
      </div>
    </section>
    <section class="fv-section fv-section-alt" id="behind-scenes" aria-labelledby="h-behind">
      <div class="fv-wrap">
        <div class="section-head">
          <div>
            <p class="eyebrow eyebrow-sm">How this site is made</p>
            <h2 id="h-behind">Behind the scenes</h2>
          </div>
          <p class="section-note">${esc(p.behindTheScenes.intro)}</p>
        </div>
        <div class="bts-grid">
          <section class="bts-card" aria-label="Stack">
            <h3>Stack</h3>
            <ul class="bts-list">${p.behindTheScenes.stack.map((s) => `<li><strong>${esc(s.name)}</strong><span>${esc(s.role)}</span></li>`).join('')}</ul>
          </section>
          <section class="bts-card" aria-label="Procedural parts">
            <h3>Procedural parts</h3>
            <ul class="bts-bullets">${p.behindTheScenes.procedural.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </section>
          <section class="bts-card" aria-label="Performance handling">
            <h3>Performance &amp; accessibility</h3>
            <ul class="bts-bullets">${p.behindTheScenes.performance.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          </section>
          <section class="bts-card" aria-label="Audio and credits">
            <h3>Audio &amp; credits</h3>
            <p class="bts-audio">${esc(p.behindTheScenes.audio)}</p>
            <ul class="bts-bullets">${p.behindTheScenes.credits.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
            <p class="bts-source"><a href="${esc(p.meta.repo)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="Site source (Behind the scenes)">Read the source on GitHub ${icon('external', 14)}</a> · <a href="/cv/#behind-scenes">Permalink to this section</a></p>
          </section>
        </div>
      </div>
    </section>
  </main>

  <footer class="fv-footer">
    <div class="fv-wrap fv-footer-row">
      <p>© ${esc(p.meta.updated.slice(0, 4))} ${esc(per.name)} · ${esc(per.location)}</p>
      <p>Built with Three.js, Rapier and Web Audio · <a href="${esc(p.meta.repo)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="Site source">Source</a> · <a href="${esc(p.meta.siteUrl)}/">3D world</a>${opts.standalone ? '' : ' · <a href="/cv/">Fast view URL</a>'}</p>
    </div>
  </footer>
</div>`;
}

/* ------------------------------------------------------------------ */
/* Head / shell                                                        */
/* ------------------------------------------------------------------ */

export function goatcounterTag(p: Profile): string {
  const code = p.analytics.goatcounterCode.trim();
  if (!code) return '';
  return `<script data-goatcounter="https://${esc(code)}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>`;
}

export function headMeta(p: Profile, o: { title: string; description: string; path: string; image?: string }): string {
  const url = `${origin(p)}${o.path}`;
  const image = `${origin(p)}${o.image ?? p.meta.ogImage}`;
  return `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(o.title)}</title>
    <meta name="description" content="${esc(o.description)}" />
    <link rel="canonical" href="${esc(url)}" />
    <meta name="theme-color" content="#0b1020" />
    <meta name="color-scheme" content="light dark" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="preload" href="/fonts/space-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/jetbrains-mono-latin.woff2" as="font" type="font/woff2" crossorigin />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${esc(p.personal.name)}" />
    <meta property="og:title" content="${esc(o.title)}" />
    <meta property="og:description" content="${esc(o.description)}" />
    <meta property="og:url" content="${esc(url)}" />
    <meta property="og:image" content="${esc(image)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(p.personal.name)} — ${esc(p.personal.headline)} portfolio preview" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(o.title)}" />
    <meta name="twitter:description" content="${esc(o.description)}" />
    <meta name="twitter:image" content="${esc(image)}" />`;
}

export function personJsonLd(p: Profile): string {
  const per = p.personal;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: per.name,
    url: `${origin(p)}/`,
    jobTitle: per.headline,
    description: per.summary,
    address: { '@type': 'PostalAddress', addressLocality: 'Rome', addressCountry: 'IT' },
    sameAs: [per.github, per.linkedin],
    knowsLanguage: ['ar', 'en', 'it'],
    alumniOf: p.education.map((e) => ({ '@type': 'CollegeOrUniversity', name: e.institution })),
    knowsAbout: p.skills.flatMap((s) => s.items).slice(0, 40),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;
}

/* ------------------------------------------------------------------ */
/* Standalone fast page  (/cv/)                                        */
/* ------------------------------------------------------------------ */

export function renderFastPage(p: Profile): string {
  return `<!doctype html>
<html lang="en">
  <head>
    ${headMeta(p, { title: p.meta.title, description: p.meta.description, path: '/cv/' })}
    ${personJsonLd(p)}
  </head>
  <body class="fv-body">
    ${renderFastView(p, { standalone: true })}
    <script type="module" src="/src/fast.ts"></script>
    ${goatcounterTag(p)}
  </body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* Per-project page (/projects/<slug>/)                                */
/* ------------------------------------------------------------------ */

export function renderProjectPage(p: Profile, pr: Project): string {
  const per = p.personal;
  const st = stationOf(p, pr.station);
  const siblings = st ? projectList(p, st.projects).filter((x) => x.slug !== pr.slug) : [];
  const path = `/projects/${pr.slug}/`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareSourceCode',
    name: pr.title,
    description: pr.short,
    codeRepository: pr.links.repo,
    url: `${origin(p)}${path}`,
    author: { '@type': 'Person', name: per.name, url: `${origin(p)}/` },
    keywords: pr.stack.join(', '),
  };

  return `<!doctype html>
<html lang="en">
  <head>
    ${headMeta(p, { title: `${pr.title} — ${per.name}`, description: pr.short, path, image: `/og/project-${pr.slug}.png` })}
    <script type="application/ld+json">${JSON.stringify(jsonLd).replaceAll('<', '\\u003c')}</script>
  </head>
  <body class="fv-body">
    <div class="fv proj-page">
      <a class="fv-skip" href="#proj-main">Skip to content</a>
      <header class="fv-top">
        <a class="fv-brand" href="/" aria-label="ZK Zeyad Kandil — home">
          <span class="fv-mark" aria-hidden="true">ZK</span>
          <span class="fv-brand-name">Zeyad Kandil</span>
        </a>
        <nav class="fv-nav" aria-label="Project navigation">
          <a href="/cv/#projects">All projects</a>
          <a href="/cv/">Fast view</a>
        </nav>
        <div class="fv-top-actions">
          <a class="btn btn-primary btn-sm" href="/?station=${esc(pr.station ?? '')}#station">Open in 3D world ${icon('arrow', 16)}</a>
        </div>
      </header>

      <main id="proj-main" class="proj-main">
        <div class="fv-wrap">
          <p class="eyebrow eyebrow-sm">${esc(st ? `${st.name} · ${st.zone}` : 'Project')}</p>
          <h1 class="proj-title">${esc(pr.title)}</h1>
          <p class="fv-lead">${esc(pr.short)}</p>
          <div class="fv-cta">
            <a class="btn btn-dark" href="${esc(pr.links.repo)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="Repo: ${esc(pr.slug)}">Repository ${icon('external', 16)}</a>
            ${pr.links.demo ? `<a class="btn btn-outline" href="${esc(pr.links.demo)}" target="_blank" rel="noopener noreferrer">Live demo ${icon('external', 16)}</a>` : ''}
            ${st ? `<a class="btn btn-outline" href="/?station=${esc(st.slug)}#station">Explore station in 3D ${icon('arrow', 16)}</a>` : ''}
          </div>

          <div class="proj-grid">
            <section aria-labelledby="proj-about">
              <h2 id="proj-about">What it is</h2>
              <p class="proj-summary">${esc(pr.summary)}</p>
              <h2>Stack</h2>
              <ul class="tags tags-lg">${pr.stack.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
              ${licenseText(pr.license) ? `<p class="note">Licence: ${esc(pr.license)}.</p>` : ''}
            </section>
            <aside aria-labelledby="proj-numbers">
              <h2 id="proj-numbers">Numbers</h2>
              ${
                pr.results.length
                  ? `<ul class="proj-metrics">${pr.results.map((r) => `<li><strong>${esc(r.value)}</strong><span>${esc(r.label)}</span></li>`).join('')}</ul>`
                  : '<p class="note">See the repository for details.</p>'
              }
              ${
                siblings.length
                  ? `<h2>Same station</h2><ul class="sibling-list">${siblings
                      .map((s) => `<li><a href="/projects/${esc(s.slug)}/">${esc(s.title)} ${icon('arrow', 14)}</a></li>`)
                      .join('')}</ul>`
                  : ''
              }
            </aside>
          </div>
        </div>
      </main>

      <footer class="fv-footer">
        <div class="fv-wrap fv-footer-row">
          <p>© ${esc(p.meta.updated.slice(0, 4))} ${esc(per.name)} · ${esc(per.location)}</p>
          <p><a href="/cv/">All projects</a> · <a href="${esc(pr.links.repo)}" target="_blank" rel="noopener noreferrer" data-gc="contact-github" data-gc-title="Repo footer: ${esc(pr.slug)}">Source on GitHub</a> · <a href="/">3D world</a></p>
        </div>
      </footer>
    </div>
    <script type="module" src="/src/fast.ts"></script>
    ${goatcounterTag(p)}
  </body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* World page (/)                                                      */
/* ------------------------------------------------------------------ */

export function renderWorldPage(p: Profile): string {
  const per = p.personal;
  const stationButtons = p.stations
    .map(
      (s) =>
        `<li><button type="button" class="station-btn" data-station="${esc(s.slug)}"><span class="station-dot" data-icon="${esc(s.icon)}" aria-hidden="true"></span><span class="station-btn-text"><strong>${esc(s.name)}</strong><small>${esc(s.zone)}</small></span></button></li>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    ${headMeta(p, { title: p.meta.title, description: p.meta.description, path: '/' })}
    ${personJsonLd(p)}
  </head>
  <body class="world-page">
    <a class="skip-link" href="#fast-view" data-action="fast-view">Skip 3D world and read Fast view</a>

    <div id="world-root" aria-hidden="true">
      <canvas id="scene" tabindex="-1"></canvas>
    </div>

    <div id="loading" class="loading" role="status" aria-live="polite">
      <div class="loading-card">
        <p class="loading-eyebrow">${esc(per.name)} · ${esc(per.headline)}</p>
        <p class="loading-title">Cyanotype Workshop</p>
        <p class="loading-sub" id="loading-step">Waking up the island…</p>
        <div class="loading-bar" role="progressbar" aria-label="Loading 3D world" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="loading-progress"><span id="loading-fill"></span></div>
        <p class="loading-row"><span id="loading-pct">0%</span><span class="loading-tip">Tip: press <kbd>F</kbd> any time for Fast view</span></p>
        <button type="button" class="btn btn-outline btn-sm" id="loading-fast" data-action="fast-view">Skip to Fast view ${icon('arrow', 15)}</button>
      </div>
    </div>

    <header class="hud hud-top" id="hud-top" hidden>
      <a class="brand" href="/" aria-label="${esc(per.name)} — home">
        <span class="brand-mark" aria-hidden="true">ZK</span>
        <span class="brand-text"><strong>${esc(per.name)}</strong><small>${esc(per.headline)}</small></span>
      </a>
      <div class="hud-actions">
        <button type="button" class="btn btn-primary btn-fast" id="btn-fast" data-action="fast-view" data-gc="fast-view-toggle" data-gc-title="Fast view from world" title="Fast view (F)" aria-label="Fast view (F)">${icon('bolt', 17)}<span>Fast view</span></button>
        <a class="btn btn-outline btn-sm btn-cv" id="btn-cv" href="/cv/#contact" data-gc="fast-view-toggle" data-gc-title="CV / Contact">CV / Contact</a>
        <button type="button" class="btn btn-icon" id="btn-achievements" title="Achievements & challenge" aria-label="Achievements and challenge">${icon('trophy')}</button>
        <button type="button" class="btn btn-icon" id="btn-stations" aria-haspopup="dialog" aria-controls="stations-menu" title="Stations (Q)" aria-label="Stations menu">${icon('stations')}</button>
        <button type="button" class="btn btn-icon" id="btn-theme" aria-pressed="false" title="Night mode (N)" aria-label="Switch to night mode">${icon('moon')}</button>
        <button type="button" class="btn btn-icon" id="btn-sound" aria-pressed="false" title="Sound on (L)" aria-label="Turn sound on">${icon('mute')}</button>
        <button type="button" class="btn btn-icon" id="btn-quality" aria-pressed="true" title="Graphics quality: high (P)" aria-label="Graphics quality: high" data-quality="high">${icon('quality')}</button>
        <button type="button" class="btn btn-icon" id="btn-help" title="Controls (?)" aria-label="Controls help">${icon('help')}</button>
      </div>
    </header>

    <aside class="hud hud-map" id="hud-map" aria-label="Minimap" hidden>
      <canvas id="minimap" width="320" height="320" role="img" aria-label="Minimap of the workshop island with your position and the seven stations"></canvas>
      <p class="map-label"><span id="zone-name">Plaza</span><span class="map-gear" id="gear-count" title="Golden gears found">⚙ 0/5</span></p>
    </aside>

    <div class="hud hud-prompt" id="hud-prompt" hidden>
      <button type="button" class="prompt-btn" id="prompt-btn"><kbd>E</kbd><span id="prompt-text">Open station</span></button>
    </div>

    <p class="hud hud-hint" id="hud-hint" hidden>
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / <kbd>←↑↓→</kbd> drive</span>
      <span><kbd>drag</kbd> look</span>
      <span><kbd>E</kbd> open</span>
      <span><kbd>Shift</kbd> boost</span>
      <span><kbd>Space</kbd> jump</span>
      <span><kbd>H</kbd> honk</span>
      <span><kbd>R</kbd> respawn</span>
      <span><kbd>Q</kbd> stations</span>
      <span><kbd>N</kbd> day/night</span>
      <span><kbd>L</kbd> sound</span>
      <span><kbd>M</kbd> map</span>
      <span><kbd>F</kbd> fast view</span>
    </p>

    <div class="hud-touch" id="hud-touch" hidden>
      <div class="joystick" id="joystick" aria-hidden="true"><span class="joystick-knob" id="joystick-knob"></span></div>
      <button type="button" class="btn btn-primary touch-interact" id="touch-interact" hidden>Open</button>
    </div>

    <div id="drawer-root"></div>
    <div id="modal-root" hidden></div>
    <div id="toast" class="toast" role="status" aria-live="polite"></div>

    <div id="stations-menu" class="stations-menu" role="dialog" aria-modal="true" aria-labelledby="stations-title" hidden>
      <div class="stations-card">
        <div class="stations-head">
          <div>
            <p class="eyebrow eyebrow-sm">Workshop index</p>
            <h2 id="stations-title">Stations</h2>
          </div>
          <button type="button" class="btn btn-icon" id="stations-close" aria-label="Close stations menu">${icon('close')}</button>
        </div>
        <p class="stations-note">Open any station directly — the same panels you reach by driving there. <kbd>Q</kbd> or <kbd>Esc</kbd> closes this menu.</p>
        <ul class="station-list">
${stationButtons}
        </ul>
        <div class="stations-foot">
          <button type="button" class="btn btn-outline btn-sm" data-ui-action="achievements">${icon('trophy', 15)} Achievements &amp; challenge</button>
          <button type="button" class="btn btn-outline btn-sm" data-ui-action="behind-scenes">Behind the scenes</button>
          <a class="btn btn-outline btn-sm" href="/cv/#contact" data-gc="fast-view-toggle" data-gc-title="Contact / CV from stations menu">CV / Contact ${icon('arrow', 14)}</a>
        </div>
      </div>
    </div>

    <div id="fast-view" class="fv-host" hidden>
      ${renderFastView(p, { standalone: false })}
    </div>

    <noscript>
      <div class="noscript-card">
        <h1>${esc(per.name)} — ${esc(per.headline)}</h1>
        <p>${esc(per.summary)}</p>
        <p>Email (copy manually): <code>zeyadwael464 [at] gmail [dot] com</code></p>
        <p>The 3D world needs JavaScript. Read the full portfolio in <a href="/cv/">Fast view</a>.</p>
      </div>
    </noscript>

    <script type="module" src="/src/main.ts"></script>
    ${goatcounterTag(p)}
  </body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* 404 page (served by GitHub Pages for unknown paths)                 */
/* ------------------------------------------------------------------ */

export function renderNotFoundPage(p: Profile): string {
  const per = p.personal;
  const featured = p.projects.filter((x) => x.featured).slice(0, 6);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Page not found — ${esc(per.name)}</title>
    <meta name="robots" content="noindex" />
    <meta name="theme-color" content="#0b1020" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 2rem 1.25rem;
        background: #0b1020 radial-gradient(60% 60% at 85% 0%, rgba(0,229,255,.22), transparent 70%);
        color: #f4f1e8; font: 1rem/1.6 Inter, system-ui, -apple-system, 'Segoe UI', sans-serif; }
      main { width: min(46rem, 100%); }
      .eyebrow { font: 600 .74rem/1.4 'JetBrains Mono', ui-monospace, monospace; letter-spacing: .14em; text-transform: uppercase; color: #00e5ff; }
      h1 { margin: .5rem 0 .75rem; font: 700 clamp(2.4rem, 7vw, 4.4rem)/1.02 'Space Grotesk', Inter, system-ui, sans-serif; letter-spacing: -.035em; }
      h1 span { color: #ff6b6b; }
      p { margin: 0 0 1.25rem; color: #c7d2e5; max-width: 52ch; }
      .actions { display: flex; flex-wrap: wrap; gap: .75rem; margin-bottom: 2rem; }
      a.btn { display: inline-flex; align-items: center; gap: .5rem; padding: .7rem 1.15rem; border-radius: 999px;
        font-weight: 700; text-decoration: none; border: 1.5px solid #00e5ff; color: #00e5ff; }
      a.btn.primary { background: #00e5ff; color: #0b1020; }
      a.btn:focus-visible { outline: 3px solid #ffd93d; outline-offset: 3px; }
      h2 { font: 600 .78rem/1.4 'JetBrains Mono', ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; color: #9fb3d9; margin: 0 0 .6rem; }
      ul { list-style: none; margin: 0; padding: 0; display: grid; gap: .4rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); }
      li a { display: block; padding: .55rem .8rem; border-radius: .7rem; border: 1px solid rgba(0,229,255,.22);
        background: rgba(27,36,64,.6); color: #f4f1e8; text-decoration: none; font-weight: 600; }
      li a:hover, li a:focus-visible { border-color: #00e5ff; outline: none; }
    </style>
  </head>
  <body>
    <main>
      <p class="eyebrow">404 · Lost off the island</p>
      <h1>This page drifted <span>out to sea.</span></h1>
      <p>The address you opened does not exist on this site. Head back to the 3D workshop, or read everything in the conventional Fast view.</p>
      <div class="actions">
        <a class="btn primary" href="/">Open the 3D world</a>
        <a class="btn" href="/cv/">Open Fast view</a>
        <a class="btn" href="mailto:${esc(per.email)}">Email ${esc(per.name)}</a>
      </div>
      <h2>Featured projects</h2>
      <ul>
        ${featured.map((pr) => `<li><a href="/projects/${esc(pr.slug)}/">${esc(pr.title)}</a></li>`).join('\n        ')}
      </ul>
    </main>
  </body>
</html>
`;
}
