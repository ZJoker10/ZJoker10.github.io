# Sources — where every fact in `profile.json` comes from

Last compiled: 2026-12-19. Rule: **nothing on this site is invented.** If a fact here is
wrong or missing, edit `content/profile.json` and rebuild.

## Source key

| Key | Source |
|---|---|
| `CV4` | `Final_Zeyad_Kandil_CV_v4.pdf` (4 Dec 2026), `Z:\Cv & Linkedin\Final_Zeyad_Kandil_CV_v4.pdf` — **canonical CV**, confirmed by Zeyad 2026-12-19. Served at `/cv/Zeyad_Kandil_CV_v4.pdf`. |
| `GHAPI` | GitHub REST API, `GET /users/ZJoker10` and `GET /users/ZJoker10/repos?per_page=100`, fetched 2026-12-19 |
| `GHREADME` | Repository `README.md` fetched from `raw.githubusercontent.com/ZJoker10/<repo>/main/README.md`, 2026-12-19 |
| `PROFILE` | GitHub profile README of `ZJoker10/ZJoker10`, fetched 2026-12-19 |
| `USER` | Direct statement from Zeyad in this session, 2026-12-19 |
| `LOCAL` | Files on disk in `/home/zeyad` (read-only reference) |

Older tailored CVs in `~/CVs_Tailored/` and `Z:\Cv & Linkedin\` disagree with `CV4` in places
(Italian level B2 vs A2, hospital name, no Rome Business School, no HA Consulting). They are
**superseded** by `CV4` and are not used.

---

## Personal (`personal`)

| Fact | Value | Source |
|---|---|---|
| Name | Zeyad Kandil | `CV4`, `GHAPI` |
| Headline | AI & Robotics Engineer | `GHAPI` bio, `PROFILE` |
| Location | Rome, Italy | `CV4`, `GHAPI` |
| Email (public) | zeyadwael464@gmail.com | `CV4`; public display confirmed by `USER` ("email only") |
| Phone | **hidden** — `CV4` lists +39 351 694 4715; not rendered as text. Note: the downloadable CV PDF still contains it. | `CV4`, `USER` ("email only") |
| LinkedIn | linkedin.com/in/zeyadkandil | `USER` (2026-12-19), `CV4` |
| GitHub | github.com/ZJoker10 | `CV4`, `GHAPI` |
| Citizenships | Italy, Egypt | `USER` (2026-12-19). Older ESA-tailored CV also said "Italian citizen". |
| EU work eligibility | “Authorised to work in the EU, no visa sponsorship required” (citizenship appears separately in the subtle line) | `USER` (2026-12-19) |
| Languages | Arabic native · English C1 · Italian A2 | `CV4` (v4 says A2; older CVs said B2 — superseded) |
| Summary | Leads with ROS 2 trajectory control (143 tests / 6 suites), 1 kHz rehab exoskeleton control, 0.8841 test IoU WHU, the explainable MoE IK negative result (0% held-out success within 10 mm / 10° vs 94.75% for DLS), and the FleetOps Java/FastAPI/Docker+Ansible stack; education and languages follow | `CV4`, `GHREADME` (`trajectory-control-ros2`, `rehab-exoskeleton`, `remote-sensing-segmentation`, `fleetops-*`), local `ik_moe` README + `results/ee_eval.json` (2027-01-01, branch `eval/honest-end-effector`) |
| Focus areas | ML for perception, inverse kinematics, motion control, remote sensing | `PROFILE` (`self.focus`) |
| Availability | "Open to internships and graduate roles…" | `USER` picked email-only contact and portfolio purpose; phrasing is a presentation of `CV4`'s job-seeking context — **edit if inaccurate** |
| Driving licence (B) | present in `CV4`; intentionally not displayed on the site | `CV4` |

## About (`about`)

- Paragraph 1–2: `CV4` education + `PROFILE` "I build systems that perceive, reason, and move…".
- Paragraph 3: describes this website itself (`USER` brief) and quotes the measurement-first stance from `PROFILE` ("IoU on a held-out split, RMSE against a baseline, tests that fail when isolation breaks").
- Highlights: numbers taken verbatim from `GHREADME` (`remote-sensing-segmentation`, `ik_moe`, `trajectory-control-ros2`, `rehab-exoskeleton`).

## Education (`education`)

| # | Fact | Source |
|---|---|---|
| 1 | MSc Artificial Intelligence & Robotics, Sapienza University of Rome, 2025 – Present; focus ML, CV, DL for perception, robotic control | `CV4` |
| 2 | Master's in Artificial Intelligence, Rome Business School, Rome, 10/2026 – Present, followed in parallel with the MSc | `CV4` |
| 3 | B.Sc. Mechatronics Engineering, Tanta University, Tanta, Egypt, graduated 2023; graduation project Elbow & Shoulder Rehabilitation Robot (A+); SolidWorks, DH kinematics, electrical integration, assembly & testing | `CV4` |

## Experience (`experience`)

| # | Fact | Source |
|---|---|---|
| 1 | Industrial Automation Intern (Practical Training), HA Consulting Group, 09/2023 – 11/2023; Classic Control, PLC Basic Programming, Electric Motor & Drive Programming | `CV4` |
| 2 | Industrial Engineer Intern — HVAC & Fire Safety Systems, New Surgeries Hospital, Tanta, Egypt, 2020 – 2021 | `CV4` |

No other employment is listed in any source.

## Certifications (`certifications`)

All entries copied from `CV4` → COURSES & CERTIFICATIONS. Nothing added.

## Skills (`skills`)

- Categories 1, 3, 5 and parts of 2/4: `CV4` → IT & TECHNICAL SKILLS.
- Added from `PROFILE` / `GHREADME` / `GHAPI`: JavaScript (from `PROFILE` stack + languages), MuJoCo,
  Three.js, WebGL, GLSL, real-time control (from `PROFILE` + repos), GitHub Actions (from CI badges in `GHREADME`),
  Java 21 / Spring Boot, ONNX Runtime, Ansible, MQTT, Prometheus, Grafana, Loki (from `fleetops-*` repos' `GHREADME`/`GHAPI`),
  semantic segmentation, vision transformers, CNNs (from remote-sensing repos).

### Skills audit (read-only record)

| Skill | Evidence | Status |
|---|---|---|
| C++, Python, Embedded C, GLSL | `CV4` → Programming: C++, Python, Embedded C, GLSL; Embedded C also fits `rehab-exoskeleton` (`GHREADME`) | Kept |
| ROS 2 (Jazzy), kinematics & DH, trajectory planning, real-time control | `CV4` + `trajectory-control-ros2`, `ik-arm-ros2`, `rehab-exoskeleton` (`GHREADME`) | Kept |
| MuJoCo | `ik_moe`, `learned-tracking` (`GHREADME`) | Kept |
| Three.js, WebGL, JavaScript | `PROFILE` stack + `drone-lab-v2`, `interactive-space-exploration`, this site | Kept |
| PyTorch, scikit-learn, NumPy, OpenCV, CNNs, semantic segmentation | `CV4` + `remote-sensing-segmentation`, `distilml` (`GHREADME`) | Kept |
| Vision transformers | `satellite-building-segmentation` → SatMAE++ ViT-L (`GHREADME`) | Kept |
| MATLAB, Simulink, SolidWorks, TIA Portal, IO Factory, PLC programming | `CV4` → IT & Technical Skills / engineering tools | Kept |
| Docker, FastAPI, Linux, WSL2, Git, GitHub Actions | `CV4` and/or `PROFILE`; GitHub Actions from CI config in `GHREADME` | Kept |
| Java 21 / Spring Boot, ONNX Runtime, Ansible, MQTT, Prometheus, Grafana, Loki | `fleetops-*` repositories (`GHREADME`/`GHAPI`) | Kept |
| **Go** | `PROFILE` stack/languages only; not in `CV4` and no reviewed repository README shows Go as a primary implementation language | **Removed** from `skills[]` per user confirmation (2026-12-19). |

## Stations (`stations`)

Authored for this site by the assistant from the project clusters; each station's `projects` list
references slugs in `projects`. Zone names are presentation copy. Confirmed as part of the build.

## Projects (`projects`)

All project facts (`summary`, `results`, `stack`, `license`, links) come from each repository's
`README.md` (`GHREADME`) and the GitHub API metadata (`GHAPI`, fetched 2026-12-19). Licence column
comes from the GitHub API `license` field (`MIT` or "No licence file"); the negative "No licence file"
label is hidden in rendered cards for `ik_moe`, `ik_sim`, `vark-check` and `failure-mode-atlas` until
Zeyad supplies the actual licence — their `content/profile.json` values are blank placeholders, not new facts.

| Slug | Repo | Key numbers (verbatim from README) |
|---|---|---|
| `ik-moe` | `ik_moe` | Honest held-out EE eval on 2000 samples (seed 12345): MoE 0% success ≤10 mm & ≤10° (median 249.6 mm, p95 559.5 mm; orientation median 120.9°, p95 174.9°); MLP 0%; DLS 94.75% (median 0.006 mm; ori p95 4.87°); joint RMSE MoE 1.39 vs DLS 1.74 rad; 4 experts; checkpoint hidden_dim 256 (3→256→256→6); ST estimator; k-means init; oracle loss; `results/ee_eval.json` |
| `ik-arm-ros2` | `ik-arm-inverse-kinematics-ros2-node` | 6-DOF, SVD damped pseudo-inverse (Levenberg–Marquardt), `/compute_ik` action, `/joint_states`, `/ee_pose` |
| `ik-sim` | `ik_sim` | MuJoCo backend, visualize + physics modes |
| `trajectory-control-ros2` | `trajectory-control-ros2` | 5 planners, 100 Hz, 143 tests / 6 suites, Google Benchmark, CI |
| `learned-tracking` | `learned-tracking` | ~7× (6e-4 vs 4.4e-3 rad), 55× with 2 kg payload, ~19× under 10 ms latency, 25× friction |
| `rehab-exoskeleton` | `rehab-exoskeleton` | 1 kHz loop, E-stop, watchdog, impedance/admittance, 1–2 DOF |
| `remote-sensing-segmentation` | `remote-sensing-segmentation` | 0.8841 test IoU (0.9385 F1) WHU; 0.7064 water IoU LoveDA; 512 px tiles |
| `satellite-building-segmentation` | `satellite-building-segmentation` | SatMAE++ ViT-L + SwinUNet, 0.8083 test IoU WHU, SAM pseudo-labels, GNN refinement, 16×16→256×256 |
| `fleetops-backend` | `fleetops-backend` | Java 21, Spring Boot 3.5, REST/MQTT, SSE, JWT RBAC, PostgreSQL, Prometheus |
| `fleetops-infra` | `fleetops-infra` | Docker Compose + Ansible, Caddy TLS, Prometheus/Grafana/Loki/Alloy, restic backups + restore drills |
| `fleetops-inference` | `fleetops-inference` | FastAPI + ONNX Runtime, anomaly detection + RUL, quantisation benchmarks |
| `ros2-demo-doctor` | `ros2-demo-doctor` | 47 unit tests, 14/14 acceptance, v0.2.0, bubblewrap read-only, exit codes 0/1/2 |
| `drone-lab-v2` | `Drone_Lab_V2` | Three.js, procedural models/textures, 5-level scene graph, PBR maps, live demo `zjoker10.github.io/Drone_Lab_V2/` |
| `interactive-space-exploration` | `interactive-space-exploration` | Three.js orbital system, articulated satellite, PBR, GUI, live demo `zjoker10.github.io/interactive-space-exploration/` |
| `distilml` | `distilml` | Pure NumPy: linear/logistic regression, 2-layer MLP with hand-written backprop, CART tree; validated vs scikit-learn |
| `vark-check` | `vark-check` | 4 formats + 4 quizzes, guardrails; Reply Student Tech Clash 2026 — AI on Campus (Level 2 · Build, Path B · Coding) |
| `failure-mode-atlas` | `failure-mode-atlas` | 17 rules, 27 entries, 82 tests, no LLM calls; BESTech Student Tech Clash 2026 draft entry; team Zeyad Kandil, Maxime Kerger, Berk Ateşlap, Angelica Corbalán |

BESTech Rome 2026 context (event date Sat 14 Nov 2026, Facoltà di Ingegneria, Rome; "Team Minerva" =
Zeyad Kandil · Maxime Kerger · Berk Ateşlap · Angie) is from the local kit at
`/home/zeyad/bestech-2026/README.md` (`LOCAL`). It is not shown as a separate experience entry on the
site; the project entries above carry the BESTech/Reply mention.

Not featured (excluded from the site as thin, old, or placeholder): `Drone_Lab`,
`interactive-solar-system`, `Pythoning`, `Test_Repo`. Local-only projects with no public repo
(`chess-mcts`, `edge_vision_3d`, `robot-soccer-perception`, `odyssey`, …) are **not** listed as
projects. The profile README lists a few of these; they can be added later if made public.

## Tools (`tools`)

- Explainer paragraphs are original copy written for this site; they describe **only** mechanics
  actually implemented in `src/tools/*` and the related repository README.
- `ik` relates to `ik-arm-ros2` + `ik-moe`; `segmentation` to `remote-sensing-segmentation` +
  `satellite-building-segmentation`; `trajectory` to `trajectory-control-ros2`; `nn` to `distilml`.
- The segmentation viewer uses real figure panels from `remote-sensing-segmentation/docs/`
  (`building_example.png` WHU tile, `phase5_predictions.png` LoveDA rows), cropped and converted
  to WebP. Provenance is shown inside the tool (WHU / LoveDA credits, as in the repo README).
- The trajectory playground re-implements the profile definitions from
  `ros2_ws/src/trajectory_control` (MIT, Zeyad Kandil); it is an illustrative in-browser
  implementation, not the compiled C++ node.

## Site metadata (`featuredLayout`, `behindTheScenes`)

- `featuredLayout` is a presentation decision, not a factual claim: six pinned cards (`ik-moe`, `trajectory-control-ros2`, `learned-tracking`, `remote-sensing-segmentation`, `rehab-exoskeleton`, FleetOps group) and nine projects under “More projects”. Grouping FleetOps follows its three public repositories (`GHREADME`).
- `behindTheScenes` describes the implementation in this repository: Vite/TypeScript/Three.js/Rapier, runtime-generated geometry/audio, self-hosted fonts, quality presets and accessibility fallbacks. It is sourced from `src/`, `package.json` and `ASSETS.md`, not from an external claim.

## Analytics (`analytics`)

- GoatCounter, cookieless. Site code `zjoker10` — chosen by the user (`USER`); the account at
  `https://zjoker10.goatcounter.com` exists (verified 2026-12-20). If the code changes, update
  `analytics.goatcounterCode`; an empty string disables analytics entirely.
- Events tracked (restricted set, `USER`): `cv-download`, `fast-view-toggle`, project-panel opens, `contact-email`, `contact-github`, `contact-linkedin`. Station and tool opens are deliberately **not** tracked.

## Outdated / TODO

- No `TODO(confirm)` markers remain in `profile.json` as of 2026-12-19. The markers in this file are the outstanding confirmations, listed below.
- **TODO(confirm)** — licences for `ik_moe`, `ik_sim`, `vark-check`, `failure-mode-atlas` (currently hidden/blank in `profile.json`). Decision (2026-12-19): keep hidden.
- **Resolved (2026-12-19, `USER`)** — experience gap: military service, `2023 – Early 2025` (as stated by Zeyad: “from 2023 to early 2025 i was doing the military service”). Added as a factual experience entry; no other details invented.
- **Resolved (2026-12-19, `USER`)** — Tanta Elbow & Shoulder Rehabilitation Robot is a separate graduation project; `rehab-exoskeleton` remains a separate public repository entry.
- **Resolved (2026-12-19, `USER`)** — `Go` removed from `skills[]` (profile-only evidence, no CV/repo evidence).
- **Resolved (2026-12-19, `USER`)** — audio stays fully procedural (no recorded track).
- **Resolved (2026-12-19, `USER`)** — `/` and `/cv/` remain self-canonical.
- **TODO(confirm)** — easter-egg copy must be written in Zeyad's own voice before any personalised egg is added; only the benign three-honk response is active.
- **Resolved (2026-12-20, `USER`)** — hero paragraph replaced with Zeyad's exact text (`profile.summary`): "I build robotics and AI systems and measure them: ROS 2 trajectory control with 143 tests, a 1 kHz control loop for a rehabilitation exoskeleton, building segmentation at 0.8841 test IoU, and explainable mixture-of-experts inverse kinematics that matches its MLP baseline. I also built FleetOps, a robot-fleet stack for telemetry, inference and observability." Every figure is single-sourced from the projects below.
- **Superseded (2027-01-01)** — the `ik_moe` "matches its MLP baseline (1.39 rad)" claim was withdrawn after a held-out end-effector evaluation (`ik_moe/results/ee_eval.json`): MoE and MLP both reach 0% of targets within 10 mm / 10°, DLS reaches 94.75%. `profile.summary`, the `ik-moe` project entry and highlights now cite the honest result.
- `personal.availability` is presentation phrasing derived from context — adjust the wording if desired.
- **Resolved (2026-12-20)** — canonical/site URLs stay on `zjoker10.github.io`: GitHub Pages user-site URLs follow the account name, so `zeyadkandil.github.io` returns 404 until the account is renamed or a custom domain is configured. Metadata, sitemap, robots and tests were reverted to match.
- **Resolved (2026-12-20)** — the "Read the source on GitHub" links pointed at `github.com/ZJoker10/zeyadkandil.io`, a repository that does not exist; they now point at `github.com/ZJoker10/ZJoker10.github.io`. `npm run check:links` guards this class of bug in CI.
