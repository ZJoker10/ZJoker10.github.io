import * as THREE from 'three';
import type {
  Collider,
  KinematicCharacterController,
  RigidBody,
  World as RapierWorld,
} from '@dimforge/rapier3d';
import { ISLAND, STATION_ORDER, zoneNameAt } from './terrain';
import { createEnvironment } from './sky';
import { buildWorldScenery, type StationVisual, type WorldScenery } from './stations';
import { makeGlowTexture, makeToonGradient, toonMaterial } from './textures';
import { createGears, type GearsHandle } from './gears';
import { createMinimap, type MinimapHandle } from './minimap';
import { createAudio, type AudioHandle } from './audio';
import { createCourse, type CourseEvent, type CourseHandle, type CourseStatus } from './course';
import { createInput, type InputController } from './input';
import { angleDelta, createCameraRig, createRover, damp, orbitOffset, type CameraRig, type RoverVisual } from './player';
import { PROP_SPECS, propResetPose, type PropSpec } from './props';
import { createStuckTracker, nearestSafeSpawn } from './recovery';
import {
  detectQuality,
  loadQualityPreference,
  qualitySettings,
  saveQualityPreference,
  type QualityLevel,
  type QualitySettings,
} from './quality';

export interface WorldOptions {
  canvas: HTMLCanvasElement;
  profileStations: { slug: string; name: string; zone: string }[];
  reducedMotion: boolean;
  isBlocked: () => boolean;
  onProgress(percent: number, label: string): void;
  onPromptChange(text: string | null): void;
  onZoneChange(zone: string): void;
  onGearFound(count: number, total: number): void;
  onOpenStation(slug: string): void;
  onStationsMenu(): void;
  onThemeChange(night: boolean): void;
  onSoundChange(on: boolean): void;
  onMinimapChange(visible: boolean): void;
  onQualityChange?(level: QualityLevel): void;
  onStuck?(stuck: boolean): void;
  onRespawn?(label: string): void;
  onResetObjects?(): void;
  onCourseEvent?(event: CourseEvent): void;
  onEasterEgg?(message: string): void;
  onReady(): void;
}

export interface PropDebugState {
  kind: string;
  x: number;
  y: number;
  z: number;
  enabled: boolean;
}

export interface PlayerDebugState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  grounded: boolean;
}

export interface WorldHandle {
  setPaused(paused: boolean): void;
  toggleDayNight(): boolean;
  toggleSound(): boolean;
  toggleMinimap(): boolean;
  interact(): void;
  focusStation(slug: string): boolean;
  teleport(x: number, z: number, snapCamera?: boolean): void;
  respawn(): void;
  resetObjects(): void;
  setQuality(level: QualityLevel): void;
  quality(): QualityLevel;
  /** Width in CSS px of a side panel covering the right edge (0 when closed). */
  setPanelInset(px: number): void;
  uiSound(open?: boolean): void;
  playerPosition(): { x: number; z: number; yaw: number };
  playerState(): PlayerDebugState;
  propStates(): PropDebugState[];
  courseStatus(): CourseStatus;
  gearStats(): { count: number; total: number };
  resetGears(): void;
  resetCourseBest(): void;
  dispose(): void;
}

interface DynamicProp {
  spec: PropSpec;
  mesh: THREE.Group;
  body: RigidBody;
}

const nextFrameTick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePropMesh(spec: PropSpec, toon: THREE.Texture, black: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const mainMat = toonMaterial({ color: spec.color, gradientMap: toon });
  const accentMat = toonMaterial({ color: spec.accent, gradientMap: toon });
  if (spec.kind === 'crate') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.76, 0.76), mainMat);
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
    for (const y of [-0.3, 0.3]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 0.8), black);
      edge.position.y = y;
      edge.castShadow = true;
      g.add(edge);
    }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 0.1), accentMat);
    stripe.position.z = 0.36;
    g.add(stripe);
  } else if (spec.kind === 'barrel') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.0, 12), mainMat);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    for (const y of [-0.32, 0.32]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.1, 12), accentMat);
      band.position.y = y;
      band.castShadow = true;
      g.add(band);
    }
  } else if (spec.kind === 'cone') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, 0.52), accentMat);
    base.position.y = -0.3;
    base.castShadow = true;
    g.add(base);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.62, 10), mainMat);
    cone.position.y = 0.02;
    cone.castShadow = true;
    g.add(cone);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.19, 0.14, 10), accentMat);
    band.position.y = 0.02;
    g.add(band);
  } else {
    // Small robot part: a chunky servo block with a glowing status cap.
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.46), mainMat);
    block.castShadow = true;
    block.receiveShadow = true;
    g.add(block);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.16, 8), accentMat);
    cap.position.y = 0.26;
    cap.castShadow = true;
    g.add(cap);
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd93d, toneMapped: false }),
    );
    eye.position.set(0, 0.05, 0.24);
    g.add(eye);
  }
  return g;
}

/* ------------------------------------------------------------------ */
/* World bootstrap                                                     */
/* ------------------------------------------------------------------ */

export async function initWorld(opts: WorldOptions): Promise<WorldHandle> {
  const { canvas } = opts;
  const stationNames: Record<string, string> = {};
  for (const s of opts.profileStations) stationNames[s.slug] = s.name;

  const isSmall = window.innerWidth < 760 || window.matchMedia('(pointer: coarse)').matches;
  const osReducedMotion = opts.reducedMotion;

  let qualityLevel: QualityLevel = detectQuality({
    stored: loadQualityPreference(),
    isSmall,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    reducedMotion: osReducedMotion,
  });
  let quality: QualitySettings = qualitySettings(qualityLevel);

  const report = async (pct: number, label: string) => {
    opts.onProgress(pct, label);
    await nextFrameTick();
  };

  await report(6, 'Unrolling the blueprint…');

  /* ------------------------------ renderer ----------------------------- */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 420);

  let panelInset = 0;
  const resize = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (panelInset > 0 && w > 760) camera.setViewOffset(w, h, panelInset / 2, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  resize();

  /* ------------------------------ textures ----------------------------- */
  const glowTex = makeGlowTexture();
  const toon = makeToonGradient();

  /* ----------------------------- environment --------------------------- */
  const env = createEnvironment(scene, glowTex);
  env.sunLight.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  env.sunLight.castShadow = quality.shadows;

  await report(18, 'Raising the workshop island…');

  /* ------------------------------ scenery ------------------------------ */
  const scenery: WorldScenery = buildWorldScenery(opts.profileStations);
  scene.add(scenery.group);

  await report(38, 'Packing golden gears…');
  const gears: GearsHandle = createGears(toon, glowTex);
  scene.add(gears.group);

  const course: CourseHandle = createCourse();
  scene.add(course.group);

  /* --------------------------- ambient particles ----------------------- */
  const dustCount = 150;
  const dustRand = seeded(4242);
  const dustPos = new Float32Array(dustCount * 3);
  const dustPhase = new Float32Array(dustCount);
  const dustSpeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    const a = dustRand() * Math.PI * 2;
    const r = 3 + dustRand() * 21;
    dustPos[i * 3] = Math.sin(a) * r;
    dustPos[i * 3 + 1] = 0.4 + dustRand() * 6;
    dustPos[i * 3 + 2] = Math.cos(a) * r;
    dustPhase[i] = dustRand() * Math.PI * 2;
    dustSpeed[i] = 0.15 + dustRand() * 0.35;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setDrawRange(0, quality.ambientParticles);
  const dustMat = new THREE.PointsMaterial({
    map: glowTex,
    color: 0x9fefff,
    size: 0.34,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  /* --------------------------- effect particles ------------------------ */
  const FX_MAX = 96;
  const fxPos = new Float32Array(FX_MAX * 3);
  const fxCol = new Float32Array(FX_MAX * 3);
  const fxBase = new Float32Array(FX_MAX * 3);
  const fxVel = new Float32Array(FX_MAX * 3);
  const fxLife = new Float32Array(FX_MAX);
  const fxMaxLife = new Float32Array(FX_MAX);
  for (let i = 0; i < FX_MAX; i++) fxPos[i * 3 + 1] = -50;
  const fxGeo = new THREE.BufferGeometry();
  fxGeo.setAttribute('position', new THREE.BufferAttribute(fxPos, 3));
  fxGeo.setAttribute('color', new THREE.BufferAttribute(fxCol, 3));
  const fxMat = new THREE.PointsMaterial({
    map: glowTex,
    size: 0.3,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
  });
  const fx = new THREE.Points(fxGeo, fxMat);
  fx.frustumCulled = false;
  scene.add(fx);
  let fxCursor = 0;
  const tmpColor = new THREE.Color();
  const spawnFx = (x: number, y: number, z: number, count: number, color: number, spread = 1, up = 1) => {
    if (osReducedMotion || quality.effectParticles <= 0) return;
    const n = Math.min(count, Math.ceil(quality.effectParticles / 5) + 1);
    tmpColor.setHex(color);
    for (let i = 0; i < n; i++) {
      const idx = fxCursor++ % FX_MAX;
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * spread * 0.4;
      fxPos[idx * 3] = x + Math.cos(ang) * r;
      fxPos[idx * 3 + 1] = y + Math.random() * 0.18;
      fxPos[idx * 3 + 2] = z + Math.sin(ang) * r;
      fxVel[idx * 3] = Math.cos(ang) * spread * (0.6 + Math.random() * 1.1);
      fxVel[idx * 3 + 1] = up * (0.4 + Math.random() * 1.2);
      fxVel[idx * 3 + 2] = Math.sin(ang) * spread * (0.6 + Math.random() * 1.1);
      fxLife[idx] = 0.32 + Math.random() * 0.4;
      fxMaxLife[idx] = fxLife[idx];
      fxBase[idx * 3] = tmpColor.r;
      fxBase[idx * 3 + 1] = tmpColor.g;
      fxBase[idx * 3 + 2] = tmpColor.b;
      fxCol[idx * 3] = tmpColor.r;
      fxCol[idx * 3 + 1] = tmpColor.g;
      fxCol[idx * 3 + 2] = tmpColor.b;
    }
  };

  await report(48, 'Spinning up the physics engine…');

  /* ------------------------------- physics ----------------------------- */
  const RAPIER = (await import('@dimforge/rapier3d')).default;
  const world: RapierWorld = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

  // Ground slab
  {
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0);
    const body = world.createRigidBody(bodyDesc);
    world.createCollider(RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setFriction(1.0), body);
  }

  // Static obstacles: stations, trees, lamps (from scenery colliders)
  const stationSlugs = new Set<string>(STATION_ORDER);
  for (const c of scenery.colliders) {
    if (stationSlugs.has(c.slug)) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, 2, c.z));
      world.createCollider(RAPIER.ColliderDesc.cylinder(2, c.r).setFriction(0.6), body);
    } else {
      // trees + lamps: simple low cylinders
      const h = c.slug === 'tree' ? 2.5 : 1.4;
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, h / 2, c.z));
      world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, c.r).setFriction(0.6), body);
    }
  }

  // Dynamic props: crates, barrels, traffic cones and robot parts
  const props: DynamicProp[] = [];
  {
    const black = toonMaterial({ color: 0x1b2440, gradientMap: toon });
    PROP_SPECS.forEach((spec, i) => {
      const g = makePropMesh(spec, toon, black);
      scene.add(g);
      const pose = propResetPose(spec);
      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pose.x, pose.y, pose.z)
        .setLinearDamping(0.35)
        .setAngularDamping(0.6)
        .setCanSleep(true);
      const body = world.createRigidBody(rbDesc);
      const colDesc =
        spec.kind === 'crate'
          ? RAPIER.ColliderDesc.cuboid(0.38, 0.38, 0.38)
          : spec.kind === 'barrel'
            ? RAPIER.ColliderDesc.cylinder(0.5, 0.35)
            : spec.kind === 'cone'
              ? RAPIER.ColliderDesc.cylinder(0.34, 0.24)
              : RAPIER.ColliderDesc.cuboid(0.25, 0.24, 0.25);
      world.createCollider(colDesc.setDensity(0.55).setFriction(0.7).setRestitution(0.15), body);
      g.position.set(pose.x, pose.y, pose.z);
      g.userData.index = i;
      props.push({ spec, mesh: g, body });
    });
  }

  const resetProp = (p: DynamicProp) => {
    const pose = propResetPose(p.spec);
    p.body.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, true);
    p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.mesh.position.set(pose.x, pose.y, pose.z);
    p.mesh.quaternion.identity();
  };

  const applyPropQuality = () => {
    props.forEach((p, i) => {
      const active = i < quality.maxProps;
      p.mesh.visible = active;
      if (p.body.isEnabled() !== active) p.body.setEnabled(active);
    });
  };
  applyPropQuality();

  /* --------------------------- rover + physics ------------------------- */
  await report(62, 'Charging the workshop rover…');

  const rover: RoverVisual = createRover(toon);
  if (gears.count() === gears.total) rover.setSkin('gold');
  scene.add(rover.group);

  const START = { x: 0, z: 10.4 };
  const PLAYER_Y = 0.58;
  const playerBody: RigidBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(START.x, PLAYER_Y, START.z),
  );
  const playerCollider: Collider = world.createCollider(RAPIER.ColliderDesc.ball(0.52), playerBody);
  const controller: KinematicCharacterController = world.createCharacterController(0.02);
  controller.enableAutostep(0.35, 0.2, true);
  controller.enableSnapToGround(0.45);
  controller.setApplyImpulsesToDynamicBodies(true);
  controller.setCharacterMass(7);
  controller.setMaxSlopeClimbAngle((Math.PI * 50) / 180);
  controller.setMinSlopeSlideAngle((Math.PI * 35) / 180);

  const player = {
    x: START.x,
    z: START.z,
    y: 0,
    vy: 0,
    grounded: true,
    yaw: Math.PI, // facing the plaza (-Z)
    speed: 0,
    moving: false,
  };

  /* ------------------------------ camera ------------------------------- */
  const rig: CameraRig = createCameraRig(new THREE.Vector3(player.x, 0, player.z));
  const offsetVec = new THREE.Vector3();
  const camTarget = new THREE.Vector3(player.x, 0, player.z);

  /* ------------------------------- input ------------------------------- */
  const joystickEl = document.getElementById('joystick')!;
  const joystickKnob = document.getElementById('joystick-knob')!;
  const touchEl = document.getElementById('hud-touch')!;
  const coarse = window.matchMedia('(hover: none) and (pointer: coarse)').matches || isSmall;
  if (coarse) touchEl.hidden = false;

  const audio: AudioHandle = createAudio();
  opts.onSoundChange(audio.enabled());
  let lastHonkAt = 0;
  let honkStreak = 0;

  const input: InputController = createInput({
    canvas,
    joystick: joystickEl,
    knob: joystickKnob,
    isBlocked: () => opts.isBlocked() || paused,
    onInteract: () => handle.interact(),
    onStationsMenu: () => {
      if (!opts.isBlocked()) opts.onStationsMenu();
    },
    onHonk: () => {
      audio.honk();
      rover.bounce(0.45);
      spawnFx(player.x, 0.9, player.z, 4, 0xffd93d, 0.5, 0.8);
      const now = performance.now();
      if (now - lastHonkAt < 2200) {
        honkStreak++;
      } else {
        honkStreak = 1;
      }
      lastHonkAt = now;
      if (honkStreak === 3) {
        honkStreak = 0;
        spawnFx(player.x, 1.2, player.z, 24, 0xff6b6b, 2.2, 1.8);
        spawnFx(player.x, 1.2, player.z, 24, 0x00e5ff, 2.2, 1.8);
        opts.onEasterEgg?.('Three honks — the workshop echoes back!');
      }
    },
    onRespawn: () => {
      if (!opts.isBlocked() && !paused) handle.respawn();
    },
  });
  input.setCamera(0, 0.56, 12.6);

  /* -------------------------- minimap -------------------------- */
  const minimapEl = document.getElementById('hud-map') as HTMLElement | null;
  const minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement | null;
  const minimap: MinimapHandle | null = minimapCanvas ? createMinimap(minimapCanvas, scenery.stations) : null;
  let mapVisible = window.innerWidth > 760;
  const applyMinimap = () => {
    if (minimapEl) minimapEl.hidden = !mapVisible;
    opts.onMinimapChange(mapVisible);
  };
  applyMinimap();

  /* ------------------------------- state ------------------------------- */
  let paused = false;
  let disposed = false;
  let rafId = 0;
  let lastTime = performance.now();
  const startTime = performance.now();
  let nightTarget = 0;
  let night = 0;
  let activeStation: StationVisual | null = null;
  let promptSlug: string | null = null;
  let lastZone = '';
  let minimapFrame = 0;
  let lastImpactAt = -10;
  let shakeT = 0;
  let skidTimer = 0;
  let lastFov = 48;

  const stationBySlug = new Map<string, StationVisual>();
  for (const s of scenery.stations) stationBySlug.set(s.slug, s);

  const stuck = createStuckTracker(START.x, START.z);
  let stuckAdvised = false;

  const setPrompt = (station: StationVisual | null) => {
    const slug = station?.slug ?? null;
    if (slug === promptSlug) return;
    promptSlug = slug;
    opts.onPromptChange(station ? `Open ${station.name}` : null);
  };

  const applyPlayerPhysics = (dx: number, dz: number, dt: number) => {
    // Clamp the desired destination to the walkable disc.
    const tx = player.x + dx;
    const tz = player.z + dz;
    const tr = Math.hypot(tx, tz);
    if (tr > ISLAND.maxWalkRadius) {
      const k = ISLAND.maxWalkRadius / tr;
      dx = tx * k - player.x;
      dz = tz * k - player.z;
    }
    controller.computeColliderMovement(playerCollider, { x: dx, y: -0.35 * dt, z: dz });
    const mv = controller.computedMovement();
    let nx = player.x + mv.x;
    let nz = player.z + mv.z;
    const nr = Math.hypot(nx, nz);
    if (nr > ISLAND.maxWalkRadius) {
      nx = (nx / nr) * ISLAND.maxWalkRadius;
      nz = (nz / nr) * ISLAND.maxWalkRadius;
    }
    player.x = nx;
    player.z = nz;
    playerBody.setNextKinematicTranslation({ x: nx, y: PLAYER_Y, z: nz });
  };

  const teleport = (x: number, z: number, snapCamera = true) => {
    const r = Math.hypot(x, z);
    const maxR = ISLAND.maxWalkRadius;
    if (r > maxR) {
      x = (x / r) * maxR;
      z = (z / r) * maxR;
    }
    player.x = x;
    player.z = z;
    player.y = 0;
    player.vy = 0;
    player.grounded = true;
    player.speed = 0;
    playerBody.setTranslation({ x, y: PLAYER_Y, z }, true);
    playerBody.setNextKinematicTranslation({ x, y: PLAYER_Y, z });
    rover.group.position.set(x, 0, z);
    if (snapCamera) {
      camTarget.set(x, 0, z);
      rig.snap(camTarget);
    }
  };

  const setQuality = (level: QualityLevel, persist = true) => {
    const next = qualitySettings(level);
    const shadowsChanged = next.shadows !== quality.shadows;
    quality = next;
    qualityLevel = level;
    if (persist) saveQualityPreference(level);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));
    env.sunLight.castShadow = quality.shadows;
    env.sunLight.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    if (shadowsChanged) {
      renderer.shadowMap.enabled = quality.shadows;
      env.sunLight.shadow.map?.dispose();
      env.sunLight.shadow.map = null;
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
        else if (mat) mat.needsUpdate = true;
      });
      renderer.shadowMap.needsUpdate = true;
    }
    dustGeo.setDrawRange(0, Math.min(dustCount, quality.ambientParticles));
    dust.visible = quality.ambientParticles > 0;
    applyPropQuality();
    opts.onQualityChange?.(level);
    resize();
  };

  const handle: WorldHandle = {
    setPaused(p) {
      if (paused === p) return;
      paused = p;
      lastTime = performance.now();
    },
    toggleDayNight() {
      nightTarget = nightTarget > 0.5 ? 0 : 1;
      const isNight = nightTarget > 0.5;
      opts.onThemeChange(isNight);
      return isNight;
    },
    toggleSound() {
      const on = audio.toggle();
      opts.onSoundChange(on);
      if (on) audio.chime();
      return on;
    },
    toggleMinimap() {
      if (window.innerHeight <= 560) return mapVisible;
      mapVisible = !mapVisible;
      applyMinimap();
      return mapVisible;
    },
    interact() {
      if (opts.isBlocked() || paused) return;
      if (activeStation) {
        audio.chime();
        opts.onOpenStation(activeStation.slug);
      }
    },
    focusStation(slug) {
      const s = stationBySlug.get(slug);
      if (!s) return false;
      const dist = Math.hypot(s.x, s.z);
      if (dist < 0.5) {
        teleport(0, 5.6, false);
        player.yaw = Math.PI;
        input.setCamera(0, 0.52, 12.8);
      } else {
        const d = Math.min(4.7, dist);
        const k = (dist - d) / dist;
        teleport(s.x * k, s.z * k, false);
        // Face the station, camera behind the rover.
        const fx = s.x - player.x;
        const fz = s.z - player.z;
        player.yaw = Math.atan2(fx, fz);
        rover.group.rotation.y = player.yaw;
        input.setCamera(Math.atan2(-fx, -fz), 0.52, 12.8);
      }
      stuck.reset(player.x, player.z);
      camTarget.set(player.x, 0, player.z);
      rig.snap(camTarget);
      // Render one frame immediately so the deep link lands on the right view.
      orbitOffset(input.yaw, input.pitch, input.dist, offsetVec);
      rig.apply(camera, offsetVec, 0, false, osReducedMotion);
      renderer.render(scene, camera);
      return true;
    },
    respawn() {
      const spawn = nearestSafeSpawn(player.x, player.z);
      teleport(spawn.x, spawn.z, true);
      stuck.reset(player.x, player.z);
      stuckAdvised = false;
      opts.onStuck?.(false);
      rover.bounce(0.8);
      audio.ui(false);
      spawnFx(spawn.x, 0.15, spawn.z, 10, 0x00e5ff, 1.3, 0.9);
      opts.onRespawn?.(spawn.label);
    },
    resetObjects() {
      for (const p of props) resetProp(p);
      stuck.reset(player.x, player.z);
      stuckAdvised = false;
      opts.onStuck?.(false);
      audio.ui(false);
      opts.onResetObjects?.();
    },
    setQuality(level) {
      setQuality(level, true);
    },
    quality: () => qualityLevel,
    setPanelInset(px) {
      const next = Math.max(0, Math.round(px));
      if (next === panelInset) return;
      panelInset = next;
      resize();
    },
    uiSound(open = true) {
      audio.ui(open);
    },
    teleport,
    playerPosition: () => ({ x: player.x, z: player.z, yaw: player.yaw }),
    playerState: () => ({
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      speed: player.speed,
      grounded: player.grounded,
    }),
    propStates: () =>
      props.map((p) => {
        const t = p.body.translation();
        return { kind: p.spec.kind, x: t.x, y: t.y, z: t.z, enabled: p.body.isEnabled() };
      }),
    courseStatus: () => course.status(),
    gearStats: () => ({ count: gears.count(), total: gears.total }),
    resetGears() {
      gears.reset();
      rover.setSkin('default');
      opts.onGearFound(0, gears.total);
    },
    resetCourseBest() {
      course.resetBest();
    },
    dispose,
  };

  /* -------------------------- initial callbacks ------------------------ */
  opts.onGearFound(gears.count(), gears.total);
  opts.onQualityChange?.(qualityLevel);

  /* ----------------------------- warm-up ------------------------------- */
  await report(76, 'Warming up the shaders…');
  orbitOffset(input.yaw, input.pitch, input.dist, offsetVec);
  rig.apply(camera, offsetVec, 0, false, osReducedMotion);
  rover.group.position.set(player.x, 0, player.z);
  rover.group.rotation.y = player.yaw;
  try {
    renderer.compile(scene, camera);
  } catch {
    /* compile() unavailable — first render compiles instead */
  }
  renderer.render(scene, camera);

  await report(92, 'Opening the workshop gates…');

  /* ------------------------- camera occlusion -------------------------- */
  // Trees and rocks that block the camera-to-rover line fade out instead of
  // hard-toggling: the old 5-frame throttle plus `visible = false` read as
  // laggy trees popping in and out of existence.
  const raycaster = new THREE.Raycaster();
  const rayDir = new THREE.Vector3();
  const occluderSet = new Set(scenery.occluders);

  interface OccluderFade {
    group: THREE.Object3D;
    materials: THREE.Material[];
    alpha: number;
    target: number;
  }

  const occluderFades: OccluderFade[] = scenery.occluders.map((group) => {
    const materials: THREE.Material[] = [];
    group.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      // Own material per occluder: trees share a palette, so mutating the
      // shared material would fade every tree of that colour at once.
      const source = m.material as THREE.Material | THREE.Material[];
      const own = Array.isArray(source) ? source.map((mat) => mat.clone()) : source.clone();
      m.material = own;
      if (Array.isArray(own)) materials.push(...own);
      else materials.push(own);
    });
    return { group, materials, alpha: 1, target: 1 };
  });

  const updateOcclusion = () => {
    rayDir.set(rig.target.x - camera.position.x, rig.target.y + 1.0 - camera.position.y, rig.target.z - camera.position.z);
    const dist = rayDir.length();
    if (dist < 0.01) return;
    rayDir.divideScalar(dist);
    raycaster.set(camera.position, rayDir);
    raycaster.far = Math.max(0.1, dist - 1.6);
    const hits = raycaster.intersectObjects(scenery.occluders, true);
    const blocked = new Set<THREE.Object3D>();
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !occluderSet.has(o)) o = o.parent;
      if (o) blocked.add(o);
    }
    for (const f of occluderFades) {
      // A tree touching the rover must stay visible: fading it out made the
      // rover stop at what looked like an invisible wall.
      const nearRover =
        Math.hypot(f.group.position.x - player.x, f.group.position.z - player.z) < 3.5;
      f.target = blocked.has(f.group) && !nearRover ? 0 : 1;
    }
  };

  const fadeOccluders = (dt: number) => {
    for (const f of occluderFades) {
      if (f.alpha === f.target) continue;
      f.alpha = damp(f.alpha, f.target, 18, dt);
      if (Math.abs(f.alpha - f.target) < 0.01) f.alpha = f.target;
      const alpha = f.alpha;
      f.group.visible = alpha > 0.01;
      const transparent = alpha < 0.999;
      for (const material of f.materials) {
        material.opacity = alpha;
        material.transparent = transparent;
      }
    }
  };

  /* ------------------------------ game loop ---------------------------- */
  let prevJump = false;
  const tick = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (paused || document.hidden) {
      lastTime = now;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
    lastTime = now;
    const time = (now - startTime) / 1000;

    /* input + movement */
    const blocked = opts.isBlocked();
    const move = input.sample(dt);
    const mag = Math.min(1, Math.hypot(move.moveX, move.moveZ));
    let worldX = 0;
    let worldZ = 0;
    if (mag > 0.001 && !blocked) {
      // camera-relative: forward is where the camera looks
      const fx = -Math.sin(input.yaw);
      const fz = -Math.cos(input.yaw);
      const rx = Math.cos(input.yaw);
      const rz = -Math.sin(input.yaw);
      worldX = fx * move.moveZ + rx * move.moveX;
      worldZ = fz * move.moveZ + rz * move.moveX;
      const len = Math.hypot(worldX, worldZ);
      if (len > 1) {
        worldX /= len;
        worldZ /= len;
      }
    }

    const baseSpeed = 6.4;
    const maxSpeed = baseSpeed * (move.boost && !move.brake ? 1.7 : 1);
    const wantsMove = mag > 0.001 && !blocked && !move.brake;
    const targetSpeed = wantsMove ? maxSpeed : 0;
    const prevSpeed = player.speed;
    const accelLambda = targetSpeed > player.speed ? (move.boost ? 7 : 9) : move.brake ? 22 : 11;
    player.speed = damp(player.speed, targetSpeed, accelLambda, dt);
    if (targetSpeed === 0 && player.speed < 0.03) player.speed = 0;
    const moving = player.speed > 0.25 && wantsMove;
    player.moving = moving;

    // Jump — edge-triggered so holding Space doesn't auto-bounce.
    const jumpPressed = move.jump && !prevJump;
    prevJump = move.jump;
    if (jumpPressed && !blocked && player.grounded) {
      player.vy = 6.6;
      player.grounded = false;
      audio.jump();
      spawnFx(player.x, 0.12, player.z, 6, 0xf4f1e8, 0.9, 0.7);
    }
    if (!player.grounded) {
      player.vy -= 18.5 * dt;
      player.y += player.vy * dt;
      if (player.y <= 0) {
        const landing = Math.min(1, -player.vy / 9);
        player.y = 0;
        player.vy = 0;
        player.grounded = true;
        rover.bounce(1 + landing * 0.6);
        audio.impact(0.3 + landing * 0.35);
        spawnFx(player.x, 0.08, player.z, 10, 0xf4f1e8, 1.5, 0.8);
      }
    }

    let steer = 0;
    if (moving) {
      const step = player.speed * dt;
      const bx = player.x;
      const bz = player.z;
      applyPlayerPhysics(worldX * step, worldZ * step, dt);
      const moved = Math.hypot(player.x - bx, player.z - bz);
      // Collision impact: pushing hard but not advancing much.
      if (player.speed > 3.2 && moved < step * 0.35 && time - lastImpactAt > 0.6) {
        lastImpactAt = time;
        const force = Math.min(1, (player.speed - 2.4) / 7);
        player.speed *= 0.35;
        shakeT = 0.55 + force * 0.5;
        rover.bounce(1.3 + force * 0.6);
        audio.impact(0.3 + force * 0.7);
        spawnFx(bx + worldX * 0.8, 0.45, bz + worldZ * 0.8, 10, 0xffd93d, 1.5, 1.1);
      }
      // face travel direction
      const targetYaw = Math.atan2(worldX, worldZ);
      const dyaw = angleDelta(player.yaw, targetYaw);
      steer = Math.max(-1, Math.min(1, dyaw * 1.2));
      player.yaw += dyaw * Math.min(1, dt * 10);
    } else if (!blocked) {
      // settle against the ground / obstacles
      applyPlayerPhysics(0, 0, dt);
    }

    // Rover visual + suspension weight transfer.
    const baseMax = baseSpeed * 1.7;
    const speedRatio = Math.min(1, player.speed / baseMax);
    const accel = Math.max(-1, Math.min(1, (player.speed - prevSpeed) / (dt * 30)));
    rover.group.position.set(player.x, player.y, player.z);
    rover.group.rotation.y = player.yaw;
    rover.update(time, dt, {
      speedRatio,
      moving,
      reducedMotion: osReducedMotion,
      accel,
      brake: move.brake && mag > 0.01 ? 1 : 0,
      airborne: !player.grounded,
      steer,
    });

    // Dust / skid puffs behind the wheels.
    skidTimer -= dt;
    const skidding = !osReducedMotion && player.grounded && ((move.brake && player.speed > 2) || (speedRatio > 0.72 && Math.abs(steer) > 0.25));
    if (skidding && skidTimer <= 0 && quality.effectParticles > 0) {
      skidTimer = 0.055;
      spawnFx(player.x - Math.sin(player.yaw) * 0.55, 0.1, player.z - Math.cos(player.yaw) * 0.55, 3, 0x9fefff, 0.7, 0.6);
    }

    // Stuck detection → suggest respawn once.
    const inputActive = mag > 0.15 && !blocked && player.grounded;
    const stuckResult = stuck.update({ x: player.x, z: player.z, input: inputActive, dt });
    if (stuckResult.suggest && !stuckAdvised) {
      stuckAdvised = true;
      opts.onStuck?.(true);
    }

    /* physics step + prop sync */
    world.timestep = dt;
    world.step();
    for (const p of props) {
      if (!p.mesh.visible) continue;
      const t = p.body.translation();
      const q = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }

    /* effect particles */
    let fxDirty = false;
    for (let i = 0; i < FX_MAX; i++) {
      if (fxLife[i]! <= 0) continue;
      fxLife[i] = fxLife[i]! - dt;
      fxDirty = true;
      if (fxLife[i]! <= 0) {
        fxPos[i * 3 + 1] = -50;
        fxCol[i * 3] = 0;
        fxCol[i * 3 + 1] = 0;
        fxCol[i * 3 + 2] = 0;
        continue;
      }
      fxVel[i * 3 + 1] = fxVel[i * 3 + 1]! - 2.8 * dt;
      fxPos[i * 3] = fxPos[i * 3]! + fxVel[i * 3]! * dt;
      fxPos[i * 3 + 1] = fxPos[i * 3 + 1]! + fxVel[i * 3 + 1]! * dt;
      fxPos[i * 3 + 2] = fxPos[i * 3 + 2]! + fxVel[i * 3 + 2]! * dt;
      const k = Math.max(0, fxLife[i]! / fxMaxLife[i]!);
      fxCol[i * 3] = fxBase[i * 3]! * k;
      fxCol[i * 3 + 1] = fxBase[i * 3 + 1]! * k;
      fxCol[i * 3 + 2] = fxBase[i * 3 + 2]! * k;
    }
    if (fxDirty) {
      fxGeo.attributes.position!.needsUpdate = true;
      fxGeo.attributes.color!.needsUpdate = true;
    }

    /* day / night blend */
    if (Math.abs(night - nightTarget) > 0.001) {
      night = damp(night, nightTarget, 2.6, dt);
      if (Math.abs(night - nightTarget) < 0.004) night = nightTarget;
      env.setNight(night);
    }

    /* environment + scenery */
    env.update(time, camera);
    scenery.update(time, dt, night, opts.isBlocked() ? null : activeStation?.slug ?? null);

    /* gears */
    const found = gears.update(time, dt, player.x, player.z);
    if (found > 0) {
      const count = gears.count();
      rover.bounce();
      audio.pickup();
      spawnFx(player.x, 0.8, player.z, 10, 0xffd93d, 1.1, 1.2);
      if (count === gears.total) {
        rover.setSkin('gold');
        audio.chime();
      }
      opts.onGearFound(count, gears.total);
    }

    /* course: timed gate loop */
    const courseEvent = course.update(time, dt, player.x, player.z);
    if (courseEvent) {
      if (courseEvent.type === 'checkpoint') audio.pickup();
      else if (courseEvent.type === 'finished') audio.chime();
      opts.onCourseEvent?.(courseEvent);
    }

    /* stations: prompt + zone */
    let nearest: StationVisual | null = null;
    let nearestDist = Infinity;
    for (const s of scenery.stations) {
      const d = Math.hypot(player.x - s.x, player.z - s.z);
      if (d < ISLAND.stationInteractRadius && d < nearestDist) {
        nearestDist = d;
        nearest = s;
      }
    }
    activeStation = nearest;
    setPrompt(blocked ? null : nearest);
    const zone = zoneNameAt(player.x, player.z, stationNames);
    if (zone !== lastZone) {
      lastZone = zone;
      opts.onZoneChange(zone);
    }

    /* dust motes */
    if (!osReducedMotion) {
      const arr = dustGeo.attributes.position!.array as Float32Array;
      for (let i = 0; i < dustCount; i++) {
        const base = i * 3;
        arr[base + 1] = (arr[base + 1]! + dt * dustSpeed[i]!) % 7;
        arr[base] += Math.sin(time * 0.4 + dustPhase[i]!) * dt * 0.25;
        arr[base + 2] += Math.cos(time * 0.33 + dustPhase[i]!) * dt * 0.25;
      }
      dustGeo.attributes.position!.needsUpdate = true;
      dustMat.opacity = 0.32 + night * 0.3;
      dustMat.color.setHex(night > 0.5 ? 0xffe9a8 : 0x9fefff);
    } else {
      dustMat.opacity = 0.35;
    }

    /* audio */
    audio.setMotion(speedRatio, night > 0.5);

    /* camera: follow, speed FOV + distance, shake, occlusion fade */
    camTarget.set(player.x, player.y * 0.55, player.z);
    rig.update(camTarget, dt);
    const camDist = input.dist + speedRatio * 1.15;
    orbitOffset(input.yaw, input.pitch, camDist, offsetVec);
    if (shakeT > 0) shakeT = Math.max(0, shakeT - dt * 2.6);
    const shake = (moving ? Math.sin(time * 11) * 0.008 * speedRatio : 0) + shakeT * 0.09;
    camera.position.set(
      rig.target.x + offsetVec.x,
      Math.max(1.7, rig.target.y + offsetVec.y),
      rig.target.z + offsetVec.z,
    );
    if (!osReducedMotion && moving) camera.position.y += Math.sin(time * 9) * 0.025;
    camera.lookAt(rig.target.x + shake * Math.sin(time * 37), rig.target.y + 1.15 + shake * Math.cos(time * 29), rig.target.z + shake * Math.cos(time * 41));
    const fovTarget = 48 + speedRatio * 7 + (move.boost && moving ? 2 : 0);
    camera.fov = damp(camera.fov, fovTarget, 4, dt);
    if (Math.abs(camera.fov - lastFov) > 0.02) {
      camera.updateProjectionMatrix();
      lastFov = camera.fov;
    }
    updateOcclusion();
    fadeOccluders(dt);

    /* minimap (throttle to ~20 Hz) */
    minimapFrame++;
    if (minimap && mapVisible && minimapFrame % 3 === 0) {
      minimap.draw({ x: player.x, z: player.z, yaw: input.yaw }, gears.states(), time);
    }

    /* render */
    renderer.render(scene, camera);
  };

  /* ---------------------------- resize handler ------------------------- */
  const onResize = () => resize();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
    input.dispose();
    audio.dispose();
    minimap?.dispose();
    gears.dispose();
    course.dispose();
    world.free();
    renderer.dispose();
  }

  lastTime = performance.now();
  rafId = requestAnimationFrame(tick);
  opts.onReady();
  opts.onProgress(100, 'Ready');

  return handle;
}
