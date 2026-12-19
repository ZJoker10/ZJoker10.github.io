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
import { createInput, type InputController } from './input';
import { angleDelta, createCameraRig, createRover, damp, orbitOffset, type CameraRig, type RoverVisual } from './player';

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
  onReady(): void;
}

export interface WorldHandle {
  setPaused(paused: boolean): void;
  toggleDayNight(): boolean;
  toggleSound(): boolean;
  toggleMinimap(): boolean;
  interact(): void;
  focusStation(slug: string): boolean;
  teleport(x: number, z: number, snapCamera?: boolean): void;
  playerPosition(): { x: number; z: number; yaw: number };
  dispose(): void;
}

/* ------------------------------------------------------------------ */
/* Dynamic props (crates + barrels pushed by the rover)                */
/* ------------------------------------------------------------------ */

interface PropSpec {
  x: number;
  z: number;
  kind: 'crate' | 'barrel';
  color: number;
  accent: number;
}

const PROPS: PropSpec[] = [
  { x: 3.4, z: 2.8, kind: 'crate', color: 0xffd93d, accent: 0x1b2440 },
  { x: -3.5, z: 3.3, kind: 'crate', color: 0x00e5ff, accent: 0x1b2440 },
  { x: 4.5, z: -2.4, kind: 'barrel', color: 0xff6b6b, accent: 0xf4f1e8 },
  { x: -4.9, z: -1.7, kind: 'crate', color: 0xf4f1e8, accent: 0xff6b6b },
  { x: 6.6, z: 6.0, kind: 'barrel', color: 0x00e5ff, accent: 0x1b2440 },
  { x: -6.3, z: 6.1, kind: 'crate', color: 0xff6b6b, accent: 0xf4f1e8 },
  { x: 10.6, z: -4.6, kind: 'crate', color: 0xffd93d, accent: 0x1b2440 },
  { x: -9.6, z: -6.2, kind: 'barrel', color: 0xf4f1e8, accent: 0x00e5ff },
  { x: 12.4, z: 9.4, kind: 'crate', color: 0x00e5ff, accent: 0x1b2440 },
  { x: -12.4, z: 2.4, kind: 'crate', color: 0xffd93d, accent: 0x1b2440 },
  { x: 4.6, z: 12.4, kind: 'barrel', color: 0xff6b6b, accent: 0xf4f1e8 },
  { x: -5.6, z: 13.2, kind: 'crate', color: 0xf4f1e8, accent: 0x1b2440 },
  { x: 15.2, z: 3.4, kind: 'barrel', color: 0xffd93d, accent: 0x1b2440 },
  { x: -13.2, z: 11.8, kind: 'crate', color: 0x00e5ff, accent: 0xf4f1e8 },
];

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

/* ------------------------------------------------------------------ */
/* World bootstrap                                                     */
/* ------------------------------------------------------------------ */

export async function initWorld(opts: WorldOptions): Promise<WorldHandle> {
  const { canvas } = opts;
  const stationNames: Record<string, string> = {};
  for (const s of opts.profileStations) stationNames[s.slug] = s.name;

  const isSmall = window.innerWidth < 760 || window.matchMedia('(pointer: coarse)').matches;
  const osReducedMotion = opts.reducedMotion;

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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const pixelRatioCap = isSmall ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 420);

  const resize = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

  /* ------------------------------ textures ----------------------------- */
  const glowTex = makeGlowTexture();
  const toon = makeToonGradient();

  /* ----------------------------- environment --------------------------- */
  const env = createEnvironment(scene, glowTex);
  if (isSmall) {
    env.sunLight.shadow.mapSize.set(1024, 1024);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  }

  await report(18, 'Raising the workshop island…');

  /* ------------------------------ scenery ------------------------------ */
  const scenery: WorldScenery = buildWorldScenery(opts.profileStations);
  scene.add(scenery.group);

  await report(38, 'Packing golden gears…');
  const gears: GearsHandle = createGears(toon, glowTex);
  scene.add(gears.group);

  /* --------------------------- ambient particles ----------------------- */
  const dustCount = osReducedMotion ? 40 : 150;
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

  // Dynamic crates and barrels
  const props: DynamicProp[] = [];
  {
    const black = toonMaterial({color: 0x1b2440, gradientMap: toon});
    const crateBodyGeo = new THREE.BoxGeometry(0.76, 0.76, 0.76);
    const crateEdgeGeo = new THREE.BoxGeometry(0.8, 0.12, 0.8);
    const barrelGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.0, 12);
    const bandGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.1, 12);
    PROPS.forEach((spec, i) => {
      const g = new THREE.Group();
      const mainMat = toonMaterial({color: spec.color, gradientMap: toon});
      const accentMat = toonMaterial({color: spec.accent, gradientMap: toon});
      if (spec.kind === 'crate') {
        const box = new THREE.Mesh(crateBodyGeo, mainMat);
        box.castShadow = true;
        box.receiveShadow = true;
        g.add(box);
        for (const y of [-0.3, 0.3]) {
          const edge = new THREE.Mesh(crateEdgeGeo, black);
          edge.position.y = y;
          edge.castShadow = true;
          g.add(edge);
        }
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 0.1), accentMat);
        stripe.position.z = 0.36;
        g.add(stripe);
      } else {
        const body = new THREE.Mesh(barrelGeo, mainMat);
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);
        for (const y of [-0.32, 0.32]) {
          const band = new THREE.Mesh(bandGeo, accentMat);
          band.position.y = y;
          band.castShadow = true;
          g.add(band);
        }
      }
      scene.add(g);

      const y = spec.kind === 'crate' ? 0.44 : 0.56;
      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spec.x, y + 0.15, spec.z)
        .setLinearDamping(0.35)
        .setAngularDamping(0.6)
        .setCanSleep(true);
      const body = world.createRigidBody(rbDesc);
      const colDesc =
        spec.kind === 'crate'
          ? RAPIER.ColliderDesc.cuboid(0.38, 0.38, 0.38)
          : RAPIER.ColliderDesc.cylinder(0.5, 0.35);
      world.createCollider(colDesc.setDensity(0.55).setFriction(0.7).setRestitution(0.15), body);
      g.userData.index = i;
      props.push({ spec, mesh: g, body });
    });
  }

  /* --------------------------- rover + physics ------------------------- */
  await report(62, 'Charging the workshop rover…');

  const rover: RoverVisual = createRover(toon);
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

  const input: InputController = createInput({
    canvas,
    joystick: joystickEl,
    knob: joystickKnob,
    isBlocked: () => opts.isBlocked() || paused,
    onInteract: () => handle.interact(),
    onStationsMenu: () => {
      if (!opts.isBlocked()) opts.onStationsMenu();
    },
  });
  input.setCamera(0, 0.56, 12.6);

  /* -------------------------- minimap + audio -------------------------- */
  const minimapEl = document.getElementById('hud-map') as HTMLElement | null;
  const minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement | null;
  const minimap: MinimapHandle | null = minimapCanvas ? createMinimap(minimapCanvas, scenery.stations) : null;
  let mapVisible = window.innerWidth > 760;
  const applyMinimap = () => {
    if (minimapEl) minimapEl.hidden = !mapVisible;
    opts.onMinimapChange(mapVisible);
  };
  applyMinimap();

  const audio: AudioHandle = createAudio();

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

  const stationBySlug = new Map<string, StationVisual>();
  for (const s of scenery.stations) stationBySlug.set(s.slug, s);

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
    player.speed = 0;
    playerBody.setTranslation({ x, y: PLAYER_Y, z }, true);
    playerBody.setNextKinematicTranslation({ x, y: PLAYER_Y, z });
    rover.group.position.set(x, 0, z);
    if (snapCamera) {
      camTarget.set(x, 0, z);
      rig.snap(camTarget);
    }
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
      camTarget.set(player.x, 0, player.z);
      rig.snap(camTarget);
      // Render one frame immediately so the deep link lands on the right view.
      orbitOffset(input.yaw, input.pitch, input.dist, offsetVec);
      rig.apply(camera, offsetVec, 0, false, osReducedMotion);
      renderer.render(scene, camera);
      return true;
    },
    teleport,
    playerPosition: () => ({ x: player.x, z: player.z, yaw: player.yaw }),
    dispose,
  };

  /* -------------------------- initial callbacks ------------------------ */
  opts.onGearFound(gears.count(), gears.total);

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

  /* ------------------------------ game loop ---------------------------- */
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
    const maxSpeed = baseSpeed * (move.boost ? 1.7 : 1);
    const targetSpeed = mag > 0.001 && !blocked ? maxSpeed : 0;
    player.speed = damp(player.speed, targetSpeed, targetSpeed > player.speed ? 8 : 10, dt);
    const moving = player.speed > 0.25 && mag > 0.001 && !blocked;
    if (moving) {
      const step = player.speed * dt;
      applyPlayerPhysics(worldX * step, worldZ * step, dt);
      // face travel direction
      const targetYaw = Math.atan2(worldX, worldZ);
      player.yaw += angleDelta(player.yaw, targetYaw) * Math.min(1, dt * 10);
    } else if (!blocked) {
      // settle against the ground / obstacles
      applyPlayerPhysics(0, 0, dt);
    }
    player.moving = moving;

    // slightly kick props awake when the rover is near so they don't feel frozen
    rover.group.position.set(player.x, 0, player.z);
    rover.group.rotation.y = player.yaw;
    const speedRatio = Math.min(1, player.speed / (baseSpeed * 1.7));
    rover.update(time, dt, speedRatio, moving, osReducedMotion);

    /* physics step + prop sync */
    world.timestep = dt;
    world.step();
    for (const p of props) {
      const t = p.body.translation();
      const q = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(q.x, q.y, q.z, q.w);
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
      opts.onGearFound(count, gears.total);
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

    /* camera */
    camTarget.set(player.x, 0, player.z);
    rig.update(camTarget, dt);
    const shake = moving ? Math.sin(time * 11) * 0.008 * speedRatio : 0;
    camera.position.set(
      rig.target.x + Math.sin(input.yaw) * Math.cos(input.pitch) * input.dist,
      Math.max(1.7, rig.target.y + Math.sin(input.pitch) * input.dist),
      rig.target.z + Math.cos(input.yaw) * Math.cos(input.pitch) * input.dist,
    );
    if (!osReducedMotion && moving) camera.position.y += Math.sin(time * 9) * 0.025;
    camera.lookAt(rig.target.x + shake, rig.target.y + 1.15, rig.target.z + shake);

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
    world.free();
    renderer.dispose();
  }

  lastTime = performance.now();
  rafId = requestAnimationFrame(tick);
  opts.onReady();
  opts.onProgress(100, 'Ready');

  return handle;
}
