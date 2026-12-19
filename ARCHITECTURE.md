# Architecture

This document describes how the static site is generated, how the 3D world and the interactive tools are structured, and the main runtime flows. A Cartograph-compatible structural snapshot lives in [`.architecture/tracking/latest.json`](.architecture/tracking/latest.json) (regenerate with `npm run architecture`); rendered diagrams are in [`.architecture/map.md`](.architecture/map.md).

## 1. High-level shape

- One repository, **two JavaScript entry points** plus **one Node build pipeline**:
  - `src/main.ts` → booted by the generated root `index.html` (the 3D world page, with the Fast view markup embedded but hidden).
  - `src/fast.ts` → booted by `cv/index.html` (the standalone Fast view, also the WebGL fallback target).
  - `scripts/build-content.ts` → validates `content/profile.json` and writes every HTML page, `src/generated/profile.ts`, sitemap, robots, manifest-friendly assets and OG images.
- Project pages (`projects/<slug>/index.html`) are pure static HTML plus a tiny inline/utility script for theme and GoatCounter events; they do not load Three.js.
- Vite builds a multi-page bundle; `vite-plugin-wasm` emits the Rapier WASM binary as a hashed asset. Final `dist/` is ~6.7 MB including the 1-page CV PDF and demo WebP tiles.

## 2. Runtime layers

| Layer | Files | Responsibility |
|---|---|---|
| App bootstrap | `src/main.ts`, `src/fast.ts`, `src/analytics.ts` | Loading screen with real progress, world boot, Fast view switch, deep links, global shortcuts, progress/course callbacks, GoatCounter events. |
| World | `src/world/index.ts`, `terrain.ts`, `textures.ts`, `sky.ts`, `stations.ts`, `input.ts`, `player.ts`, `controls.ts`, `recovery.ts`, `quality.ts`, `props.ts`, `course.ts`, `gears.ts`, `minimap.ts`, `audio.ts` | Three.js scene + Rapier physics, island geometry, toon materials, day/night, station meshes/labels, keyboard/mouse/touch/gamepad input, kinematic rover with suspension/jump/boost/brake, stuck/respawn recovery, quality presets, pushable props, timed gate course, collectible gears, minimap canvas, procedural audio. |
| UI | `src/ui/panel.ts`, `focus.ts`, `icons.ts`, `email.ts` | Station drawer, stations menu (Q), help/achievements/Behind-the-scenes modals, toasts, focus trap, URL sync, lazy tool mounting, runtime email assembly. |
| Progress | `src/progress.ts` | Achievements, station/explainer/challenge recording, local-best course time and one-key reset for all progress storage. |
| Tools | `src/tools/registry.ts`, `ik.ts`, `trajectory.ts`, `segmentation.ts`, `nn.ts`, `canvas.ts` | Lazy-loaded interactive explainers. Each exports a mount function returning a dispose function. |
| Lib (pure) | `src/lib/profiles.ts`, `src/lib/mlp.ts` | Deterministic planners (trapezoidal, cubic, quintic, S-curve, multi-segment) and MLP + seeded datasets. No DOM/Three imports → unit-testable in Node. |
| Styles | `src/styles/base.css`, `src/styles/world.css` | Fast view + shared design tokens, world/HUD/drawer/overlay styles, responsive & reduced-motion rules. |
| Content | `content/profile.json`, `content/SOURCES.md`, `scripts/content.ts`, `scripts/html.ts`, `scripts/build-content.ts` | Source of truth, Zod schema, HTML template functions, generator. |

## 3. Content → site pipeline

`npm run content` (also run by `dev` and `build`) executes `scripts/build-content.ts`:

1. `loadProfile()` parses `content/profile.json` through the Zod schema in `scripts/content.ts` (validates references: station projects, tool ids, internal links, URL fields, uniqueness of slugs and ids).
2. Writes `src/generated/profile.ts` — a typed `const` module so the browser bundle needs no runtime file fetch.
3. Renders HTML via template functions in `scripts/html.ts`:
   - `renderWorldPage(P)` → `index.html` (world shell + HUD + hidden Fast view + JSON-LD + noscript content).
   - `renderFastPage(P, { standalone: true })` → `cv/index.html`.
   - `renderProjectPage(P, project)` → `projects/<slug>/index.html` for all 17 projects.
   - `renderNotFoundPage(P)` → `public/404.html`.
   - The Fast view template pins `featuredLayout` projects, collapses the remainder behind “More projects”, renders the Behind-the-scenes section, and emits obfuscated email links with a `<noscript>` fallback.
4. Writes `public/sitemap.xml` (19 URLs), `public/robots.txt`, `public/.nojekyll`.
5. Uses `sharp` to render 18 Open Graph PNGs into `public/og/` (default `og.png` 1200×630 plus one per project).

All pages share consistent `<head>` metadata (`headMeta()`): canonical URL, description, Open Graph/Twitter tags, theme color, favicon, manifest, JSON-LD (`Person`/`WebSite` on Fast view, `CreativeWork` on project pages) and the GoatCounter tag when `analytics.goatcounterCode` is non-empty.

Invariants checked by `tests/unit/content.test.ts`: schema validity, every project slug has a SOURCES.md row, headline metrics appear in SOURCES.md, no phone number in any rendered HTML, no duplicate element IDs, generated `profile.ts` mirrors `profile.json`, Fast view and crawler content present, CV file exists, sitemap/robots populated.

## 4. World boot & frame loop (`src/main.ts` + `src/world/index.ts`)

1. HTML loads with `#loading` overlay (progress bar), HUD hidden, Fast view hidden behind `.fv-host[hidden]`.
2. `main.ts` registers `onReady`, then calls `initWorld(canvas, callbacks)` (via dynamic import so the Fast view is not blocked by Three/Rapier downloads).
3. `initWorld`:
   - creates `WebGLRenderer` (ACES tone mapping, `PCFShadowMap`, pixel ratio capped at 2 / lowered on mobile),
   - builds scene: `terrain.ts` island/sea/rocks/decor, `sky.ts` sunlight + day/night lerp, `stations.ts` 7 station groups, `gears.ts` 5 rotating collectibles (`GEAR_SPOTS`), `course.ts` 6 gate rings/labels, `props.ts` pushable crates/barrels, `player.ts` procedural rover,
   - initializes Rapier (`await RAPIER.init()`), static colliders for terrain/stations/trees/lamps, dynamic sleeping props (7 on Low, all on High), and `KinematicCharacterController` for the rover,
   - wires `input.ts` (camera-relative movement vector, orbit drag, wheel zoom, touch joystick, gamepad polling), `controls.ts` (WASD/arrows, jump/brake/boost/honk, camera speed-FOV and impact feedback) and `recovery.ts` (stuck detection, respawn, help copy helpers),
   - sets up `quality.ts` presets (Low: no shadows, pixel ratio 1.25, fewer particles/props; High: shadows 2048, pixel ratio 2, full particles/props), `minimap.ts` and fully procedural `audio.ts` (WebAudio, enabled only after user gesture),
   - renders frames in a `requestAnimationFrame` loop with clamped delta; forwards rover position to `course.update()`/`props.update()`, applies `setPanelInset()` through `camera.setViewOffset` so the focused station sits beside the drawer on wide screens, pauses via callbacks when Fast view is active, tab hidden, or a modal is blocking input; handles resize and WebGL context loss.
4. Progress callbacks update `#loading-bar` and status text; when ready, `onReady` hides the loader, reveals HUD (`revealWorldHud()`), sets `documentElement.dataset.worldReady = 'true'`, and resolves an optional `?station=` deep link.

### World geometry constants (`src/world/terrain.ts`)

- Flat plateau walkable radius 25, shore radius 35, sea level −1.15, sea floor −2.8; walk clamp radius 23.6.
- Plaza radius 4.4; station pad radius 3.3; interact radius 3.6.
- Stations: `about` (0, 0), `robot-arm` (−16, −12), `control-rig` (−22, 8), `satellite-dish` (16, −12), `ops-tower` (22, 8), `arcade` (−8, 22), `study-terminal` (8, 22).
- Gears: 5 spots (`(-10,3)`, `(12,5)`, `(-2,-19)`, `(-14.5,15.5)`, `(19,-2)`), all inside the walkable disc and away from station pads.
- `zoneNameAt(x, z)` drives the HUD zone label: station name within 5.4 units, "Plaza" within 6.9, otherwise shore/meadow/ridge names.
- Tests in `tests/unit/world-layout.test.ts` enforce these relationships.

## 5. Interaction and UI flows

### Station drawer

- Opened by pressing `E`/`Enter` near a station, clicking a station, choosing from the stations menu, or a `?station=<slug>` deep link.
- `panel.ts` builds a right-side `<aside class="drawer" role="dialog" aria-modal="true">` with backdrop; `focus.ts` traps Tab/Shift+Tab and restores focus on close.
- Opening sets `history.replaceState` (or `pushState` from menu) to `?station=<slug>`; closing with `Esc`, backdrop or close button clears the query (`/`).
- Drawer content blocks: about grid, custom blocks, metric-chip project cards linking to `/projects/<slug>/`, contact/CV row, and (if the station defines `tool`) a tool CTA with `#tool-open-btn`. Clicking it dynamically imports the tool module via `registry.ts`, mounts it into `#tool-host`, and swaps in the dispose function when the drawer closes.
- The world loop pauses movement input while `isBlocking()` is true (`drawer`, `stations-menu`, or `modal` open). `main.ts` calls `world.setPanelInset(drawerWidth)` on open/resize and clears it on close; `focusStation()` moves the rover/camera, so the station remains visible beside the drawer on wide screens.
- Opening a station calls `recordStationVisit(slug)`; opening a tool calls `recordExplainerOpened(id)`. The HUD trophy and the stations menu both open the achievements modal, which renders progress from `src/progress.ts` and resets `zk-achievements-v1`, `zk-gears-v1` and `zk-course-best-v1` together.

### Timed course and achievements

- `course.ts` owns six gate visuals: the yellow `START · FINISH` gate at `(8, 8.5)` and five numbered checkpoints. `update()` receives the rover position each frame; crossing the start starts a timer, gates 1–5 must be crossed in order, and re-entering the start finishes and optionally saves `zk-course-best-v1`.
- Course events are forwarded through `initWorld` callbacks to `main.ts`, which shows toasts with `formatMs()` and records `challengeTried` in `zk-achievements-v1`. Gate colours pulse to show the next target.
- `src/progress.ts` computes four achievements (`stations`, `explainers`, `gears`, `challenge`) from local state plus live gear stats; all writes are wrapped in `try/catch`. `resetGears()` removes the gear key rather than storing an all-false array, so a reset leaves no stored progress.
- Easter eggs are gated behind a callback in `main.ts`; no fabricated personal claims are emitted. The only active egg is a harmless three-honk rover response.

### Fast view

- Standalone `/cv/`: `src/fast.ts` imports base CSS and analytics, preloads self-hosted variable WOFF2 fonts from `/fonts/`, and installs runtime `mailto:` links; the markup is pre-rendered HTML, so first contentful paint does not wait for JavaScript. `font-display: optional` avoids layout shift from late font swaps.
- In-place from world: `main.ts` toggles `body.fast-mode`, sets `aria-hidden`/`inert` on `#world-root`, hides the canvas, pauses the world, moves focus to `#fv-h1`, and updates the URL to `/cv/` with `history.pushState`; toggling back restores state without reloading (the JS context and world instance are preserved).
- `#fast-view` markup is duplicated into `index.html` at build time by the same `fastView()` template used for `/cv/`, so content is identical and crawlable at both URLs.

### Keyboard & focus

- Global shortcuts live in `main.ts`: `F` fast view, `Esc` close/return, `Q` stations menu, `?` help, `H` honk, `L` sound (`O` hidden alias), `M` minimap, `N` day/night, `P` quality, `R` respawn, `E`/`Enter` interact, `Space` jump, `Shift` boost, `Ctrl`/`B` brake. `input.ts` ignores keydown when the event target is a form control/contenteditable, and ignores Enter/Space/Arrows on focused buttons/links so native activation still works while WASD/arrows remain available.
- Focus-visible outlines are shown for keyboard users everywhere except the programmatically focused Fast view `<h1>`.

### Fallbacks

- If `canvas.getContext('webgl2') ?? getContext('webgl')` returns null, or the initial WebGL context is lost during boot (`webglcontextlost` sets `documentElement.dataset.contextLost`), `main.ts` calls `fallbackToFastView()`: fast mode on, loader hidden, toast explains that the site switched to Fast view. The relative URL stays `/` so the fallback is non-destructive; the content is also at `/cv/`.
- During runtime, `webglcontextlost` on the world canvas triggers the same fallback path.
- Runtime errors in `initWorld` reject the boot promise and are caught to trigger the same fallback.

## 6. Deep links

`main.ts` parses `new URLSearchParams(location.search).get('station')` after the world is ready:

1. Look up slug in station metadata. Valid → `handle.focusStation(slug)` (teleports rover 4.7 units toward the origin-facing side of the station, snaps camera, renders one frame) then `ui.openStation(slug, { updateUrl: false })`; the drawer is open with focus inside.
2. Invalid slug → `history.replaceState` to `/` and a toast: `No station named "<slug>" — explore the island instead.`

If `?station=` is present with fast mode initially enabled (e.g. fallback), the deep link is ignored.

## 7. Tools

| Tool | Module | Notes |
|---|---|---|
| Inverse kinematics | `src/tools/ik.ts` | 2-link planar arm canvas; drag target, analytic IK, joint angle readouts, elbow toggle, reach clamping. |
| Trajectory playground | `src/tools/trajectory.ts` | Shared Canvas 2D helpers + pure planners in `src/lib/profiles.ts`; plots position/velocity/acceleration; presets and sliders for `T`, `vMax`, `aMax`, `jMax`. |
| Segmentation viewer | `src/tools/segmentation.ts` | Preloads WebP tiles from `/demo/`; toggles input / prediction / ground truth and a split view; WHU/LoveDA credits shown. |
| Neural network explainer | `src/tools/nn.ts` | Trains a 2→H→1 MLP from `src/lib/mlp.ts` in a `requestAnimationFrame` loop; dataset/seed/learning-rate/width controls; live loss & accuracy. |

Each tool mounts into a host element, is responsive to its container via `ResizeObserver`/canvas scaling, disposes listeners and RAF on close, and degrades to a text fallback (`.tool-fallback`) if canvas 2D or the module fails.

## 8. Testing & quality gates

- **Unit (Vitest, node env, 69 tests)**: `profiles.test.ts` (planner boundary conditions, monotonicity, limits, S-curve and multi-segment), `mlp.test.ts` (determinism, dataset bounds, XOR/circles learning), `content.test.ts` (schema/link/source/canonical/CV invariants), `world-layout.test.ts` (station/gear/terrain invariants), `controls-recovery.test.ts` (arrow/WASD parity, combinations, focus guards, stuck/respawn and copy helpers).
- **E2E (Playwright, Chromium + SwiftShader WebGL, 24 tests)**: Fast view within 2 s, standalone `/cv/` + axe, pinned featured layout/hidden licence labels/email fallback/BTS, in-place toggle preserving JS state and URL, keyboard toggles, world boot/HUD, station deep links and focus trap, stations menu/help, arrow keys + jump, sound defaults, quality/reset props, all 4 tools, gear collection, WebGL fallback, mobile and reduced motion, static files, achievements/reset, Behind-the-scenes panel, full timed course with persisted best time, and the CV/Contact HUD button.
- **Lighthouse (`scripts/lighthouse.mjs`)**: serves `dist/` itself on an ephemeral port, audits `/cv/` desktop and mobile with all four categories enforced at ≥ 90 (performance, accessibility, best practices, SEO); `--world`/`--all` add `/` and `/projects/ik-moe/`. Uses the cached Chromium binary when present or `CHROME_PATH`.
- **Visual capture (`scripts/capture.mjs`, `npm run capture`)**: build-only artifact (not part of `verify`). Serves `dist/` on an ephemeral port, launches Playwright Chromium with SwiftShader flags, holds the Rapier WASM request to photograph the loader, then captures spawn, pushable props, every station (focused rover + camera with drawer open), achievements, Behind the scenes, the timed-course gates, the 390×844 touch world and mobile Fast view. Records `console.error`, `pageerror` and failed requests into `console-errors.json`, exports raw Lighthouse JSON for `/cv/` desktop, `/cv/` mobile and informational `/` into `lighthouse/`, and writes `summary.json` + `index.html` into `capture-output/` (git-ignored). Software-WebGL frame rates are not representative of real GPU performance.
- **CI/CD**: `.github/workflows/ci.yml` runs all of the above on PR/push; `.github/workflows/deploy.yml` builds and deploys `dist/` to GitHub Pages on `main`.

## 9. Decisions and trade-offs

- **Single-file JSON content with generated HTML** rather than runtime rendering: crawlers and no-JS visitors get complete content, first paint on `/cv/` is fast (no hydration), and facts stay in one validated place. The cost is a build step (`npm run content`) and git-ignored generated HTML.
- **Vanilla TypeScript + Three.js** (no framework): the 3D loop needs full control over lifecycle and memory; UI is small enough that direct DOM templates with strict text escaping (`esc()`) suffice.
- **Rapier 3D WASM** for believable pushing of crates/barrels with a kinematic character controller; the WASM is the largest single asset (~3 MB, ~1.2 MB gzipped) and loads only on the world page.
- **Procedural toon geometry & canvas textures** instead of model downloads: keeps the payload small and the art direction ("Cyanotype Workshop": `#0B1020`, `#1B2440`, `#00E5FF`, `#FF6B6B`, `#FFD93D`, `#F4F1E8`) consistent with zero external art licensing issues.
- **Fast view first**: the conventional portfolio is real HTML in both `/` and `/cv/`; the 3D world is an enhancement layer with automatic fallback. This is why the Lighthouse contract is enforced on `/cv/`.
- **No backend**: contact is a runtime-assembled `mailto:` link with a `<noscript>` fallback; analytics is GoatCounter with events limited to CV downloads, Fast-view toggles, project-panel opens and contact/GitHub/LinkedIn clicks; all progress persistence is `localStorage` wrapped in `try/catch`.
- **Self-canonical `/` and `/cv/`**: `/` is the primary 3D experience, `/cv/` is a first-class standalone résumé, and the in-place Fast-view toggle changes the visible URL without reloading. Each page therefore declares itself canonical rather than redirecting authority to the other representation. Revisit only if Search Console reports actual duplication.
- **Procedural audio only**: no audio files or samples ship; all sounds are generated in `src/world/audio.ts`, off by default and lazily started after a gesture, so the initial payload has no media downloads and provenance/licensing are unambiguous.
- **Bruno Simon study, no copying**: the architecture of `brunosimon/folio-2025` (MIT) was studied for its game-like world/fast-content separation, but no code, models, textures or audio were copied. `ASSETS.md` records the credit.

## 10. Known limitations

- The 3D world's Lighthouse performance score is low by design (WebGL + WASM under simulated throttling and software rendering); accessibility, best practices and SEO still score 100 in the local audit.
- The trajectory playground in the browser is a TypeScript re-implementation of the planner definitions from the ROS 2 package, not the compiled C++ node.
- The downloadable CV PDF (CV v4) is the canonical document and still contains the phone number, although the site HTML intentionally hides it.
- Screenshot/visual regression testing is not automated; E2E asserts structural and behavioral state. Headless Chromium cannot validate real GPU frame rate, speaker output, haptics, physical gamepad feel, or iOS/Safari touch behaviour; those remain on the manual phone/desktop checklist.
