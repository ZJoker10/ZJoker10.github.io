import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const linkSchema = z.object({
  repo: z.string().url(),
  demo: z.string().url().optional(),
});

const resultSchema = z.object({
  value: z.string().min(1),
  label: z.string().min(1),
});

export const projectSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  station: z.string().nullable(),
  featured: z.boolean(),
  short: z.string().min(1),
  summary: z.string().min(1),
  results: z.array(resultSchema),
  stack: z.array(z.string()),
  links: linkSchema,
  license: z.string(),
});

export const stationSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  zone: z.string().min(1),
  tagline: z.string().min(1),
  icon: z.string(),
  projects: z.array(z.string()),
  tool: z.string().nullable(),
});

export const toolSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  station: z.string().min(1),
  relatedRepos: z.array(z.string()),
  short: z.string().min(1),
  explainer: z.string().min(1),
});

export const profileSchema = z.object({
  meta: z.object({
    siteUrl: z.string().url(),
    repo: z.string().url(),
    title: z.string().min(1),
    description: z.string().min(1),
    ogImage: z.string().startsWith('/'),
    updated: z.string(),
  }),
  cv: z.object({
    file: z.string().startsWith('/'),
    label: z.string().min(1),
    meta: z.string(),
  }),
  personal: z.object({
    name: z.string().min(1),
    headline: z.string().min(1),
    subheadline: z.string().min(1),
    location: z.string().min(1),
    email: z.string().email(),
    github: z.string().url(),
    githubHandle: z.string(),
    linkedin: z.string().url(),
    citizenships: z.array(z.string()).min(1),
    workAuthorization: z.string().min(1),
    languages: z.array(z.object({ name: z.string(), level: z.string() })),
    summary: z.string().min(1),
    focus: z.array(z.string()),
    availability: z.string().min(1),
  }),
  about: z.object({
    paragraphs: z.array(z.string()).min(1),
    highlights: z.array(z.object({ value: z.string(), label: z.string() })),
  }),
  education: z.array(
    z.object({
      institution: z.string().min(1),
      degree: z.string().min(1),
      location: z.string(),
      start: z.string(),
      end: z.string(),
      notes: z.string(),
    }),
  ),
  experience: z.array(
    z.object({
      role: z.string().min(1),
      org: z.string().min(1),
      location: z.string(),
      start: z.string(),
      end: z.string(),
      bullets: z.array(z.string()),
    }),
  ),
  certifications: z.array(
    z.object({ name: z.string().min(1), issuer: z.string().min(1), date: z.string() }),
  ),
  skills: z.array(z.object({ category: z.string().min(1), items: z.array(z.string()) })),
  stations: z.array(stationSchema).min(1),
  projects: z.array(projectSchema).min(1),
  tools: z.array(toolSchema),
  featuredLayout: z.object({
    order: z.array(z.string()).min(1),
    groups: z.array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        short: z.string().min(1),
        slugs: z.array(z.string()).min(1),
        stack: z.array(z.string()),
        results: z.array(resultSchema),
        links: z.array(z.object({ label: z.string().min(1), url: z.string().url() })),
      }),
    ),
  }),
  behindTheScenes: z.object({
    intro: z.string().min(1),
    stack: z.array(z.object({ name: z.string().min(1), role: z.string().min(1) })),
    procedural: z.array(z.string()),
    performance: z.array(z.string()),
    audio: z.string(),
    credits: z.array(z.string()),
  }),
  analytics: z.object({ goatcounterCode: z.string() }),
});

export type Profile = z.infer<typeof profileSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Station = z.infer<typeof stationSchema>;
export type Tool = z.infer<typeof toolSchema>;

export const PROFILE_PATH = resolve(process.cwd(), 'content/profile.json');

export function loadProfile(path: string = PROFILE_PATH): Profile {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`content/profile.json failed validation:\n${issues}`);
  }
  return validateReferences(parsed.data);
}

/** Cross-reference integrity checks: slugs in stations/tools must exist. */
export function validateReferences(p: Profile): Profile {
  const projectSlugs = new Set(p.projects.map((x) => x.slug));
  const stationSlugs = new Set(p.stations.map((x) => x.slug));
  const toolIds = new Set(p.tools.map((x) => x.id));
  const errors: string[] = [];

  if (projectSlugs.size !== p.projects.length) errors.push('duplicate project slug');
  if (stationSlugs.size !== p.stations.length) errors.push('duplicate station slug');
  if (toolIds.size !== p.tools.length) errors.push('duplicate tool id');

  for (const s of p.stations) {
    for (const slug of s.projects) {
      if (!projectSlugs.has(slug)) errors.push(`station "${s.slug}" references unknown project "${slug}"`);
    }
    if (s.tool && !toolIds.has(s.tool)) errors.push(`station "${s.slug}" references unknown tool "${s.tool}"`);
  }
  for (const pr of p.projects) {
    if (pr.station && !stationSlugs.has(pr.station)) {
      errors.push(`project "${pr.slug}" references unknown station "${pr.station}"`);
    }
  }
  for (const t of p.tools) {
    if (!stationSlugs.has(t.station)) errors.push(`tool "${t.id}" references unknown station "${t.station}"`);
    for (const r of t.relatedRepos) {
      if (!projectSlugs.has(r)) errors.push(`tool "${t.id}" references unknown repo "${r}"`);
    }
  }
  const layoutIds = new Set<string>([...projectSlugs, ...p.featuredLayout.groups.map((g) => g.id)]);
  for (const id of p.featuredLayout.order) {
    if (!layoutIds.has(id)) errors.push(`featuredLayout.order references unknown project/group "${id}"`);
  }
  for (const g of p.featuredLayout.groups) {
    for (const slug of g.slugs) {
      if (!projectSlugs.has(slug)) errors.push(`featured group "${g.id}" references unknown project "${slug}"`);
    }
  }
  if (errors.length) throw new Error(`profile.json reference errors:\n  - ${errors.join('\n  - ')}`);
  return p;
}
