# Zeyad Kandil — Interactive 3D Portfolio

A Bruno Simon–inspired, game-like 3D workshop portfolio with a **Fast view** conventional portfolio that is always one click (or `F`) away. Deployed at **https://zjoker10.github.io**.

**About this project**: Interactive 3D portfolio and Fast-view CV for Zeyad Kandil — a 3D game-like world (Three.js, Rapier, Web Audio) with a conventional CV view at `/cv/`. Features physical rover driving, procedural audio, gears/achievements/course, and content edits across 7 phases.
- **Fast view (`/cv/`)** — the same content as clean semantic HTML: hero, about, experience, education, skills, featured projects, a collapsed “More projects” list, a Behind the scenes section, contact and CV download. Also available in place from the world via **Fast view** in the HUD, the loading screen, or the `F` key.
- **Project pages (`/projects/<slug>/`)** — 17 static, crawlable, per-project pages with Open Graph images and JSON-LD.
- **Fallbacks** — no WebGL / context loss → automatic switch to Fast view with a notice; `prefers-reduced-motion` respected; mobile touch controls (virtual joystick) and a desktop/console gamepad path.

## Quick start

Requirements: Node 22+ and npm.

```bash
npm install
npm run dev        # generate content + Vite dev server on http://127.0.0.1:5173
npm run build      # content + typecheck + production build into dist/
npm run preview    # serve dist/ on http://127.0.0.1:4173
```

`npm run build` also regenerates every HTML entry point from `content/profile.json`, so edit content there — never in generated files.

## Scripts

| Script | What it does |
|---|---|
| `npm run content` | Runs `scripts/build-content.ts`: validates `content/profile.json` with Zod, writes `index.html`, `cv/index.html`, `projects/*/index.html`, `public/404.html`, `src/generated/profile.ts`, `public/sitemap.xml`, `public/robots.txt`, `public/.nojekyll` and the OG images. |
| `npm run dev` | Content generation then the Vite dev server. |
| `npm run build` | Content generation, `tsc --noEmit`, then Vite production build into `dist/`. |
| `npm run preview` | Static preview server for `dist/` (port 4173). |
| `npm run lint` | ESLint over the repository (generated output ignored). |
| `npm run typecheck` | `tsc --noEmit` (app, scripts, tests). |
| `npm run test` | Vitest unit tests (`tests/unit`, 69 tests). |
| `npm run test:e2e` | Playwright smoke suite (`tests/e2e`, 24 tests). |
| `npm run lighthouse` | Lighthouse gate on `/cv/` (desktop + mobile, thresholds ≥ 90 for performance, accessibility, best practices and SEO). `-- --world` also reports `/`; `-- --all` adds a project page gate. |
| `npm run capture` | Builds, then runs `scripts/capture.mjs`: saves repeatable screenshots (loader, spawn, all 7 stations, physics props, achievements, Behind the scenes, timed-course gates, mobile spawn + mobile Fast view), `console-errors.json` and Lighthouse JSON reports into `capture-output/` with an `index.html` overview. |
| `npm run architecture` | Writes the structure snapshot to `.architecture/tracking/latest.json`. |
| `npm run check:links` | Checks every external URL in `content/profile.json` and the built `dist/` HTML. Fails on 404/410 and unreachable hosts; reports bot-protected hosts (LinkedIn answers 999) as skipped. |
| `npm run verify` | Full gate: lint → typecheck → unit → build → e2e → lighthouse → architecture. |

`npm run capture` uses headless Chromium with SwiftShader software WebGL (`--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader --ignore-gpu-blocklist --no-sandbox`) and holds the Rapier WASM request so the loading screen is captured at its physics step. Frame rates measured this way are **not** representative of real GPU performance. Pass `-- --out <dir>` to choose another output folder or `-- --no-lighthouse` to skip the audits; `node scripts/capture.mjs` re-captures the current `dist/` without rebuilding. `capture-output/` and `capture-output*.zip` are git-ignored.

`npm run test:e2e` automatically starts `npm run preview` (or reuses a running server on port 4173) and needs a Chromium binary. The Playwright config reuses a locally cached Chromium (`chromium-1248`) when present, or `PLAYWRIGHT_CHROMIUM_EXECUTABLE`; on CI `npx playwright install chromium` provides the managed one.

## Content pipeline (single source of truth)

```
content/profile.json ──► scripts/content.ts (Zod schema) ──► scripts/build-content.ts
                                                                 │
                    ┌────────────────────────────────────────────┼───────────────────────────┐
                    ▼                                            ▼                           ▼
        index.html, cv/index.html,                src/generated/profile.ts        public/sitemap.xml,
        projects/*/index.html,                     (typed data for the app)       robots.txt, .nojekyll,
        public/404.html                                                            public/og/*.png
```

- `content/profile.json` holds **all** site content: personal info, about, experience, education, skills, 17 projects (with a pinned featured layout), 7 stations, 4 tools, Behind the scenes copy, CV and analytics settings.
- `content/SOURCES.md` maps every factual claim to its source (CV v4, GitHub API/READMEs, direct statements). Nothing on the site is invented; edit the JSON and rebuild if a fact changes.
- Generated files (`index.html`, `cv/`, `projects/`, `src/generated/`, `public/sitemap.xml`, `public/robots.txt`, `public/og/`, `public/.nojekyll`, `public/404.html`) are git-ignored and rebuilt by `npm run content`. Exception: `public/404.html` lives in tracked `public/`; it is regenerated on every build.

## Using the site

### Fast view

- Visible within two seconds of navigation: **Fast view** on the loading screen (`#loading-fast`) and in the HUD (`#btn-fast`, `F` key).
- From `/`, switching is **in place** — the world is paused and hidden without a reload, the URL becomes `/cv/` via `history.pushState`/`replaceState`, and the content stays addressable at the standalone `/cv/` page.
- **Enter 3D world** returns to `/` (in place when the world is loaded, otherwise navigates).
- On `/cv/`: sections for About, Experience, Education, Skills, Projects (6 pinned cards + a collapsed “More projects” disclosure), Behind the scenes, and Contact, plus a CV download and links.

### 3D world controls

| Input | Action |
|---|---|
| `W A S D` / arrow keys | Drive the rover (camera-relative); arrows mirror WASD, including combinations |
| `Shift` | Boost · `Ctrl` or `B` brakes |
| `Space` | Jump · `R` respawns at the nearest safe spot |
| `H` | Honk the horn · `?` opens controls help |
| Mouse drag | Orbit camera · wheel zooms |
| `E` / `Enter` near a station | Open that station |
| `Q` | Stations menu (all 7 stations, achievements and Behind the scenes) |
| `F` | Fast view · `M` minimap · `N` day / night |
| `L` | Toggle sound (`O` is a hidden alias) · `P` graphics quality |
| `Esc` | Close drawer / menu / dialog; return from in-place Fast view |
| Gamepad | Left stick move, right stick camera, `A` interact, `B` brake, `X` jump, `Y` honk, `Start` stations menu |
| Touch | On-screen joystick + camera drag, **Open** interact button |

Accessibility: drawer, stations menu, help, achievements and Behind the scenes dialogs trap focus and restore it on close; all controls are real buttons with labels; contrast meets WCAG AA; `prefers-reduced-motion` disables non-essential motion. Audio is fully procedurally synthesised, off by default, and starts only after a user gesture. No tracking cookies are used — only privacy-friendly GoatCounter page counts and `localStorage` (wrapped in `try/catch`) for gears (`zk-gears-v1`), achievements (`zk-achievements-v1`) and the course best (`zk-course-best-v1`); the HUD trophy button resets all three.

### Deep links

- `/?station=<slug>` boots the world, moves the rover next to that station and opens its drawer. Valid slugs: `about`, `robot-arm`, `control-rig`, `satellite-dish`, `ops-tower`, `arcade`, `study-terminal`. Unknown slugs fall back to the world with a notice.
- From the drawer, the URL becomes `?station=<slug>`; closing clears it.

### Interactive explainers

| Station | Tool | What it does |
|---|---|---|
| Robot Arm | `ik` | Drag the target; 2-link inverse kinematics with analytic solution, reach and elbow-up/down toggles. |
| Control Rig | `trajectory` | Five planners from `src/lib/profiles.ts` (trapezoidal, cubic, quintic, S-curve, multi-segment) plotted live with tunable duration and limits. |
| Satellite Dish | `segmentation` | Viewer comparing input / prediction / ground truth tiles from real remote-sensing figures (WHU + LoveDA, shipped as WebP in `public/demo/`). |
| Study Terminal | `nn` | Train a small MLP in-browser on XOR / circles / spiral / moons with loss and accuracy charts. |

Tools load lazily from `src/tools/registry.ts` only when opened.

### Physics, progression and course

- The rover uses a Rapier kinematic controller with suspension/weight cues, camera speed-FOV and bob suppression, and contact particles on landing/impact. Crates and barrels are dynamic sleeping bodies that can be pushed and reset from the help panel.
- Quality is auto-detected and can be toggled with `P`: Low disables shadows, caps pixel ratio at 1.25 and reduces particles/props; High enables shadows at 2048, pixel ratio 2 and the full prop set.
- Five gears unlock a gold rover skin when all are collected. The HUD trophy opens the achievements modal (island tour, explainers, gears, challenge) and can reset all local progress.
- The timed course starts at the yellow **START · FINISH** gate at `(8, 8.5)`, passes checkpoints `(-12, 12)`, `(-13, -7)`, `(0, -15)`, `(13, -7)`, `(14, 11)` in order, and returns through the start gate. The best time is kept only in `localStorage`.
- Easter eggs remain dormant unless they are written in Zeyad's own voice; the only current one is a benign three-honk response.

### Audio and credits

- All sound is generated in `src/world/audio.ts` with the Web Audio API — ambient pad/bells, filtered-noise wind, speed hum, horn, impacts, jump, pickups and UI ticks. There are no audio files to download. Sources and licences are recorded in [`ASSETS.md`](ASSETS.md).
- The visual direction studies Bruno Simon's `brunosimon/folio-2025` MIT architecture; no code, models, textures or audio were copied. A credit is recorded in `ASSETS.md`.

## Deployment

- **GitHub Pages** serves the `dist/` artifact from the `main` branch via `.github/workflows/deploy.yml` (build → `actions/configure-pages` → `upload-pages-artifact` → `deploy-pages`).
- `.github/workflows/ci.yml` runs on pushes to `main`, pull requests and manual dispatch: content → lint → typecheck → unit → build → link check → Playwright e2e → Lighthouse gate → architecture snapshot check.
- `public/.nojekyll` is included so Pages serves hashed assets as-is.
- Custom 404: `public/404.html` is copied to `dist/404.html` and served by Pages for unknown paths, linking back to `/`, `/cv/` and featured projects.

### Repository settings required once

1. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Branch `main` pushed to `https://github.com/ZJoker10/ZJoker10.github.io`.

### Canonical URLs

`/` and `/cv/` are deliberately **self-canonical**. `/` is the primary 3D experience; `/cv/` is a first-class standalone résumé. Because the in-place Fast-view switch changes the address bar without a reload, each page declares the URL that is actually visible rather than pointing users/crawlers to the other representation. This is a product decision, not an oversight; revisit it if Search Console reports an actual duplication problem.

## Lighthouse (local run, desktop unless noted)

| Page | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Fast view `/cv/` (gate, desktop) | 96 | 100 | 100 | 100 |
| Fast view `/cv/` (gate, mobile) | 100 | 100 | 100 | 100 |
| Project page `/projects/ik-moe/` | 98 | 100 | 100 | 100 |
| 3D world `/` (info only — WebGL world) | measured in `capture-output/` | 100 | 100 | 100 |

\* The world's performance score is dominated by downloading and compiling the Three.js + Rapier WASM payload on a throttled simulated connection; the Fast view gate is the contractual ≥ 90 target. Lighthouse was measured under software WebGL (SwiftShader), which is slower than a mid-range GPU.

## Project layout

```
content/            profile.json (source of truth) + SOURCES.md (fact map)
scripts/            content schema, HTML templates + generator, lighthouse gate, capture script, architecture snapshot
src/
  main.ts           world page bootstrap, fast-mode toggle, deep links, global keys
  fast.ts           standalone Fast view entry (/cv/)
  analytics.ts      GoatCounter event tracking (no cookies)
  generated/        typed profile (generated; git-ignored)
  world/            Three.js scene, Rapier physics, terrain, stations, input, player, controls, recovery, quality, props, course, minimap, gears, sky, audio
  tools/            lazy-loaded interactive explainers (ik, trajectory, segmentation, nn) + shared canvas helpers
  ui/               station drawer / menus / dialogs (panel.ts), focus trap, icons, runtime email assembly
  lib/              pure TS logic: trajectory planners (profiles.ts), MLP + datasets (mlp.ts)
  progress.ts       achievements, gear/course reset and local-best helpers (localStorage)
  styles/           base.css (Fast view + shared UI), world.css (HUD, drawer, overlays)
public/             CV PDF, self-hosted fonts, demo WebP tiles, favicon, manifest, generated OG images/sitemap/robots/.nojekyll
tests/unit/         Vitest: planners, MLP, content invariants, world layout, controls/recovery
tests/e2e/          Playwright smoke: Fast view, deep links, tools, physics, progress, course, fallbacks, mobile
.architecture/      Architecture docs (Mermaid) + tracking snapshot
.github/workflows/  ci.yml, deploy.yml
```

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the module map and runtime flows, and [`ASSETS.md`](ASSETS.md) for third-party assets and licenses.

## Content editing

1. Edit `content/profile.json` (and add the source row in `content/SOURCES.md`).
2. `npm run build` — regenerates HTML, typed data, sitemap, robots and OG images.
3. `npm run test` — `tests/unit/content.test.ts` guards the content contract (schema, links, source coverage, no phone number in rendered HTML, duplicate IDs, canonical/JSON-LD tags, CV file presence).

Key content fields:

- `meta.siteUrl`, `meta.title`, `meta.description`, `meta.ogImage`, `meta.updated` (used as sitemap lastmod).
- `cv: { file, label, meta }` — file must exist under `public/`.
- `analytics.goatcounterCode` — set to `""` to disable analytics entirely.
- `stations[]` — `slug`, `title`, `accent`, `blurb`, `blocks` (about/grid/projects/custom), optional `tool` id (`ik`, `trajectory`, `segmentation`, `nn`) and optional `projects` slugs.
- `tools[]`, `projects[]`, `experience[]`, `education[]`, `skills[]`.
- `featuredLayout` — pins six featured project ids/groups; every other project is listed under “More projects”.
- `behindTheScenes` — copy for the `/cv/#behind-scenes` section and the world modal (stack, procedural parts, performance, audio, credits).

## Privacy

- No tracking cookies, no fingerprinting, no ad scripts.
- Analytics is GoatCounter (cookie-free, aggregate counts) loaded from `gc.zgo.at`; custom events are restricted to CV downloads, Fast-view toggles, project-panel opens, and contact/GitHub/LinkedIn clicks, declared with `data-gc` attributes. Station/tool opens are deliberately not tracked.
- Phone number is intentionally not rendered on the site (it remains inside the downloadable CV PDF, which is the canonical CV v4 file).

## License

Site code: MIT — see [`LICENSE`](LICENSE). Third-party components and content: see [`ASSETS.md`](ASSETS.md). CV and personal content © Zeyad Kandil.
