import * as THREE from 'three';
import {
  ISLAND,
  STATION_ACCENT,
  STATION_ORDER,
  STATION_POS,
  terrainHeight,
} from './terrain';
import {
  HEX,
  makeArcadeTexture,
  makeGlowTexture,
  makeGroundTexture,
  makeLabelTexture,
  makePadTexture,
  makePathTexture,
  makeRigTexture,
  makeTerminalTexture,
  toonMaterial,
} from './textures';

export interface Collider {
  x: number;
  z: number;
  r: number;
  slug: string;
}

export interface StationVisual {
  slug: string;
  name: string;
  zone: string;
  x: number;
  z: number;
  accent: THREE.Color;
  group: THREE.Group;
  label: THREE.Sprite;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  labelScale: number;
  labelBaseY: number;
  update(time: number, dt: number, active: boolean): void;
}

export interface WorldScenery {
  group: THREE.Group;
  stations: StationVisual[];
  colliders: Collider[];
  /** Trees, rocks and lamps that may block the camera-to-rover line. */
  occluders: THREE.Object3D[];
  lampGlows: THREE.SpriteMaterial[];
  crystals: { mesh: THREE.Mesh; baseY: number; phase: number }[];
  update(time: number, dt: number, night: number, activeSlug: string | null): void;
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0,
  rot?: { x?: number; y?: number; z?: number },
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rot) {
    if (rot.x) m.rotation.x = rot.x;
    if (rot.y) m.rotation.y = rot.y;
    if (rot.z) m.rotation.z = rot.z;
  }
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const labelMeta = (slug: string) => {
  // Station names come from content/profile.json; these strings only drive
  // the in-world signage and match the slug 1:1.
  const table: Record<string, { name: string; zone: string; y: number }> = {
    about: { name: 'About Me', zone: 'Plaza', y: 6.4 },
    'robot-arm': { name: 'Robot Arm', zone: 'Robotics Bay', y: 6.3 },
    'control-rig': { name: 'Control Rig', zone: 'Robotics Bay', y: 5.6 },
    'satellite-dish': { name: 'Satellite Dish', zone: 'Earth Observation', y: 6.6 },
    'ops-tower': { name: 'Ops Tower', zone: 'Field Operations', y: 10.4 },
    arcade: { name: 'Arcade Cabinet', zone: 'Graphics Lab', y: 5.6 },
    'study-terminal': { name: 'Study Terminal', zone: 'Graphics Lab', y: 5.6 },
  };
  return table[slug]!;
};

/* ------------------------------------------------------------------ */
/* Station builders (local +Z faces the plaza)                         */
/* ------------------------------------------------------------------ */

interface StationBuild {
  group: THREE.Group;
  labelY: number;
  radius: number;
  update: (time: number, dt: number, active: boolean) => void;
}

function buildAbout(M: Materials, T: Textures): StationBuild {
  const g = new THREE.Group();
  // stepped pedestal
  g.add(mesh(new THREE.CylinderGeometry(2.05, 2.2, 0.26, 24), M.ink3, 0, 0.13, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.55, 1.65, 0.24, 24), M.paper, 0, 0.38, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.5, 20), M.ink, 0, 0.75, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.08, 20), M.cyan, 0, 1.02, 0));

  // floating hologram: octahedron + two rings
  const holo = new THREE.Group();
  holo.position.y = 3.05;
  const octa = mesh(new THREE.OctahedronGeometry(0.62, 0), M.holoCyan, 0, 0, 0);
  octa.castShadow = false;
  holo.add(octa);
  const ring1 = mesh(new THREE.TorusGeometry(1.05, 0.045, 6, 36), M.holoAmber, 0, 0, 0, { x: Math.PI / 2.6 });
  const ring2 = mesh(new THREE.TorusGeometry(1.3, 0.035, 6, 36), M.holoCyan, 0, 0, 0, { x: -Math.PI / 2.2, y: 0.6 });
  ring1.castShadow = false;
  ring2.castShadow = false;
  holo.add(ring1, ring2);
  g.add(holo);
  const holoGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: T.glow, color: 0x00e5ff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  holoGlow.position.y = 3.05;
  holoGlow.scale.setScalar(3.4);
  g.add(holoGlow);

  // welcome sign facing +Z
  const signTex = T.sign;
  const sign = mesh(
    new THREE.BoxGeometry(3.4, 1.0, 0.14),
    [M.ink3, M.ink3, M.ink3, M.ink3, new THREE.MeshBasicMaterial({ map: signTex }), M.ink3],
    0,
    1.9,
    2.75,
  );
  g.add(sign);
  g.add(mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 8), M.paper, -1.25, 0.75, 2.75));
  g.add(mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 8), M.paper, 1.25, 0.75, 2.75));

  // ring of plaza bollards with warm lamps
  const bollards: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.sin(a) * 4.9;
    const pz = Math.cos(a) * 4.9;
    const post = mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.85, 8), M.ink3, px, 0.43, pz);
    g.add(post);
    const cap = mesh(new THREE.SphereGeometry(0.16, 10, 8), i % 2 ? M.glowAmber : M.glowCyan, px, 0.94, pz);
    cap.castShadow = false;
    g.add(cap);
    bollards.push(cap);
  }

  return {
    group: g,
    labelY: 6.4,
    radius: 2.3,
    update(time, _dt, active) {
      octa.rotation.y = time * 0.8;
      octa.rotation.x = Math.sin(time * 0.5) * 0.25;
      octa.position.y = Math.sin(time * 1.4) * 0.14;
      ring1.rotation.z = time * 0.5;
      ring2.rotation.z = -time * 0.4;
      holoGlow.material.opacity = 0.35 + Math.sin(time * 2) * 0.08 + (active ? 0.18 : 0);
      for (let i = 0; i < bollards.length; i++) {
        bollards[i]!.scale.setScalar(1 + Math.sin(time * 2.2 + i) * 0.06);
      }
    },
  };
}

function buildRobotArm(M: Materials, _T: Textures): StationBuild {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(1.35, 1.5, 0.36, 10), M.ink3, 0, 0.18, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.5, 12), M.amber, 0, 0.6, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.1, 12), M.ink, 0, 0.88, 0));

  const swing = new THREE.Group();
  swing.position.y = 0.95;
  g.add(swing);
  swing.add(mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.75, 12), M.amber, 0, 0.38, 0));
  swing.add(mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.86, 10), M.cyan, 0, 0.78, 0, { z: Math.PI / 2 }));

  const upper = new THREE.Group();
  upper.position.y = 0.78;
  swing.add(upper);
  upper.rotation.z = -0.55;
  upper.add(mesh(new THREE.BoxGeometry(0.52, 2.5, 0.62), M.paper, 0, 1.25, 0));
  upper.add(mesh(new THREE.BoxGeometry(0.56, 0.18, 0.66), M.amber, 0, 2.35, 0));
  upper.add(mesh(new THREE.BoxGeometry(0.56, 0.18, 0.66), M.amber, 0, 0.15, 0));

  const elbow = new THREE.Group();
  elbow.position.y = 2.5;
  upper.add(elbow);
  elbow.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.82, 10), M.ink, 0, 0, 0, { z: Math.PI / 2 }));
  elbow.rotation.z = 1.15;
  elbow.add(mesh(new THREE.BoxGeometry(0.4, 2.1, 0.48), M.amber, 0, 1.05, 0));
  elbow.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.66, 10), M.cyan, 0, 2.15, 0, { z: Math.PI / 2 }));

  const wrist = new THREE.Group();
  wrist.position.y = 2.15;
  elbow.add(wrist);
  wrist.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.36, 8), M.ink, 0, 0.2, 0));
  wrist.add(mesh(new THREE.BoxGeometry(0.72, 0.16, 0.26), M.coral, 0, 0.45, 0));
  wrist.add(mesh(new THREE.BoxGeometry(0.14, 0.42, 0.22), M.coral, -0.32, 0.66, 0));
  wrist.add(mesh(new THREE.BoxGeometry(0.14, 0.42, 0.22), M.coral, 0.32, 0.66, 0));

  // target cube on the pad
  const target = mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), M.glowCyan, 0.95, 0.24, 1.75, { y: 0.6 });
  target.castShadow = false;
  g.add(target);

  return {
    group: g,
    labelY: 6.3,
    radius: 1.7,
    update(time, _dt, active) {
      swing.rotation.y = 0.6 + Math.sin(time * 0.45) * 1.1;
      upper.rotation.z = -0.55 + Math.sin(time * 0.7) * 0.16;
      elbow.rotation.z = 1.15 + Math.sin(time * 0.9 + 1) * 0.28;
      wrist.rotation.y = time * 0.8;
      target.position.y = 0.24 + (active ? 0.25 + Math.sin(time * 3) * 0.12 : 0);
      target.rotation.y = time * 0.6;
    },
  };
}

function buildControlRig(M: Materials, T: Textures): StationBuild {
  const g = new THREE.Group();
  // desk
  g.add(mesh(new THREE.BoxGeometry(3.3, 0.9, 1.5), M.ink3, 0, 0.45, 0));
  g.add(mesh(new THREE.BoxGeometry(3.5, 0.12, 1.7), M.paper, 0, 0.96, 0));
  g.add(mesh(new THREE.BoxGeometry(0.14, 0.62, 1.3), M.amber, -1.68, 0.45, 0));
  g.add(mesh(new THREE.BoxGeometry(0.14, 0.62, 1.3), M.amber, 1.68, 0.45, 0));
  // screen housing + glowing plot
  const screen = new THREE.Group();
  screen.position.set(0, 1.95, -0.35);
  screen.rotation.x = -0.14;
  const panel = mesh(new THREE.BoxGeometry(2.7, 1.7, 0.18), M.ink, 0, 0, 0);
  screen.add(panel);
  const plot = mesh(
    new THREE.PlaneGeometry(2.42, 1.45),
    new THREE.MeshBasicMaterial({ map: T.rig, toneMapped: false }),
    0,
    0,
    0.095,
  );
  plot.castShadow = false;
  screen.add(plot);
  screen.add(mesh(new THREE.BoxGeometry(0.3, 0.5, 0.3), M.ink3, 0, -1.05, 0));
  g.add(screen);

  // levers
  const levers: THREE.Group[] = [];
  const leverCols = [M.cyan, M.amber, M.coral];
  for (let i = 0; i < 3; i++) {
    const lv = new THREE.Group();
    lv.position.set(-0.85 + i * 0.85, 1.02, 0.42);
    lv.add(mesh(new THREE.BoxGeometry(0.42, 0.06, 0.3), M.ink, 0, 0.03, 0));
    lv.add(mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.72, 8), M.ink3, 0, 0.4, 0));
    lv.add(mesh(new THREE.SphereGeometry(0.12, 10, 8), leverCols[i]!, 0, 0.8, 0));
    g.add(lv);
    levers.push(lv);
  }
  // signal pylon behind
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.3, 8), M.ink3, 1.45, 1.15, -0.6));
  const blinker = mesh(new THREE.SphereGeometry(0.2, 10, 8), M.glowCoral, 1.45, 2.4, -0.6);
  blinker.castShadow = false;
  g.add(blinker);

  return {
    group: g,
    labelY: 5.6,
    radius: 2.1,
    update(time, _dt, active) {
      levers[0]!.rotation.x = Math.sin(time * 1.1) * 0.35;
      levers[1]!.rotation.x = Math.sin(time * 1.6 + 1.4) * 0.4;
      levers[2]!.rotation.x = Math.sin(time * 0.8 + 2.2) * 0.3;
      blinker.scale.setScalar(0.8 + (Math.sin(time * 4) > 0.4 ? 0.45 : 0) + (active ? 0.2 : 0));
      (plot.material as THREE.MeshBasicMaterial).opacity = 1;
    },
  };
}

function buildSatelliteDish(M: Materials, T: Textures): StationBuild {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 12), M.ink3, 0, 0.15, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.95, 1.15, 1.1, 10), M.paper, 0, 0.85, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.14, 10), M.cyan, 0, 1.15, 0));
  // tripod braces
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    g.add(
      mesh(
        new THREE.CylinderGeometry(0.07, 0.08, 1.5, 6),
        M.ink,
        Math.sin(a) * 0.75,
        0.85,
        Math.cos(a) * 0.75,
        { z: Math.cos(a) * 0.5, x: -Math.sin(a) * 0.5 },
      ),
    );
  }
  const mount = new THREE.Group();
  mount.position.y = 2.05;
  g.add(mount);
  mount.add(mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.7, 10), M.ink3, 0, -0.1, 0));

  const tilt = new THREE.Group();
  tilt.position.y = 0.5;
  mount.add(tilt);
  tilt.rotation.x = 0.85;
  const dishMat = toonMaterial({color: 0xf4f1e8,
    gradientMap: T.toon,
    side: THREE.DoubleSide});
  const bowl = mesh(
    new THREE.SphereGeometry(2.25, 20, 10, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44),
    dishMat,
    0,
    -1.0,
    0,
  );
  bowl.scale.y = 1.15;
  tilt.add(bowl);
  // bowl struts from rim to feed
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const rim = new THREE.Vector3(Math.sin(a) * 2.05, -0.32, Math.cos(a) * 2.05);
    const feed = new THREE.Vector3(0, 1.25, 0);
    const mid = rim.clone().add(feed).multiplyScalar(0.5);
    const len = rim.distanceTo(feed);
    const rod = mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 6), M.ink3, mid.x, mid.y, mid.z);
    rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), feed.clone().sub(rim).normalize());
    tilt.add(rod);
  }
  const feedGlow = mesh(new THREE.SphereGeometry(0.24, 10, 8), M.glowCyan, 0, 1.28, 0);
  feedGlow.castShadow = false;
  tilt.add(feedGlow);
  // rim ring
  tilt.add(mesh(new THREE.TorusGeometry(2.08, 0.07, 8, 40), M.cyan, 0, -0.32, 0, { x: Math.PI / 2 }));

  // faint signal beam
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 5.5, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  beam.position.set(0, 4.2, 0);
  tilt.add(beam);

  return {
    group: g,
    labelY: 6.6,
    radius: 2.3,
    update(time, _dt, active) {
      mount.rotation.y = Math.sin(time * 0.3) * 0.9 + 0.5;
      tilt.rotation.x = 0.85 + Math.sin(time * 0.45) * 0.12;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
      feedGlow.scale.setScalar(0.85 + pulse * 0.35 + (active ? 0.25 : 0));
      beam.material.opacity = 0.08 + pulse * 0.1 + (active ? 0.08 : 0);
    },
  };
}

function buildOpsTower(M: Materials, T: Textures): StationBuild {
  const g = new THREE.Group();
  // base block
  g.add(mesh(new THREE.BoxGeometry(3.4, 2.5, 3.4), M.ink, 0, 1.25, 0));
  for (const [px, pz] of [
    [-1.6, -1.6],
    [1.6, -1.6],
    [-1.6, 1.6],
    [1.6, 1.6],
  ] as const) {
    g.add(mesh(new THREE.BoxGeometry(0.36, 2.62, 0.36), M.paper, px, 1.31, pz));
  }
  // door + windows on the front (+z)
  g.add(mesh(new THREE.BoxGeometry(0.95, 1.5, 0.12), M.ink3, 0, 0.78, 1.72));
  g.add(mesh(new THREE.BoxGeometry(0.78, 0.12, 0.16), M.amber, 0, 1.5, 1.74));
  const winMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, toneMapped: false });
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.62, 0.1), winMat, -1.12, 1.85, 1.72));
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.62, 0.1), winMat, 1.12, 1.85, 1.72));

  // upper cabin
  g.add(mesh(new THREE.BoxGeometry(2.5, 1.5, 2.5), M.ink3, 0, 3.3, 0));
  g.add(mesh(new THREE.BoxGeometry(2.62, 0.14, 2.62), M.paper, 0, 4.1, 0));
  const bandMat = new THREE.MeshBasicMaterial({ color: 0xffd93d, toneMapped: false });
  g.add(mesh(new THREE.BoxGeometry(2.56, 0.5, 2.56), bandMat, 0, 3.36, 0));
  // corner rails
  for (const [px, pz] of [
    [-1.28, -1.28],
    [1.28, -1.28],
    [-1.28, 1.28],
    [1.28, 1.28],
  ] as const) {
    g.add(mesh(new THREE.BoxGeometry(0.2, 1.56, 0.2), M.paper, px, 3.3, pz));
  }
  // roof
  const roof = mesh(new THREE.ConeGeometry(2.25, 1.25, 4), M.coral, 0, 4.8, 0, { y: Math.PI / 4 });
  g.add(roof);
  // mast
  g.add(mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.6, 6), M.ink3, 0, 7.1, 0));
  g.add(mesh(new THREE.BoxGeometry(1.5, 0.08, 0.08), M.paper, 0, 7.6, 0));
  g.add(mesh(new THREE.BoxGeometry(1.0, 0.08, 0.08), M.paper, 0, 8.2, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 10), M.paper, 0.72, 7.6, 0, { z: Math.PI / 2 }));
  const beacon = mesh(new THREE.SphereGeometry(0.26, 12, 8), M.glowCoral, 0, 9.0, 0);
  beacon.castShadow = false;
  g.add(beacon);
  const beaconGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: T.glow, color: 0xff6b6b, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  beaconGlow.position.set(0, 9.0, 0);
  beaconGlow.scale.setScalar(2.4);
  g.add(beaconGlow);

  return {
    group: g,
    labelY: 10.4,
    radius: 2.9,
    update(time, _dt, active) {
      const blink = Math.sin(time * 3.2) > 0.35 ? 1.25 : 0.85;
      beacon.scale.setScalar(blink + (active ? 0.25 : 0));
      beaconGlow.material.opacity = (blink - 0.85) * 1.4 + 0.4 + (active ? 0.2 : 0);
      bandMat.color.setHex(Math.sin(time * 1.5) > 0 ? 0xffd93d : 0xffb84d);
      winMat.color.setHex(Math.sin(time * 0.9 + 1) > -0.3 ? 0x00e5ff : 0x0e5e73);
    },
  };
}

function buildArcade(M: Materials, T: Textures): StationBuild {
  const g = new THREE.Group();
  // body
  g.add(mesh(new THREE.BoxGeometry(2.1, 3.0, 1.15), M.ink, 0, 1.5, 0));
  g.add(mesh(new THREE.BoxGeometry(2.2, 3.06, 0.32), M.coral, 0, 1.54, -0.42));
  g.add(mesh(new THREE.BoxGeometry(2.16, 0.5, 1.2), M.amber, 0, 3.2, 0));
  // side stripes
  g.add(mesh(new THREE.BoxGeometry(0.08, 2.4, 0.7), M.cyan, -1.07, 1.5, 0.05));
  g.add(mesh(new THREE.BoxGeometry(0.08, 2.4, 0.7), M.cyan, 1.07, 1.5, 0.05));

  // screen (slightly recessed)
  const screen = mesh(
    new THREE.PlaneGeometry(1.66, 1.86),
    new THREE.MeshBasicMaterial({ map: T.arcade, toneMapped: false }),
    0,
    2.02,
    0.585,
  );
  screen.castShadow = false;
  g.add(screen);
  // bezel
  g.add(mesh(new THREE.BoxGeometry(1.86, 0.12, 0.1), M.ink3, 0, 3.02, 0.58));
  g.add(mesh(new THREE.BoxGeometry(0.14, 1.9, 0.1), M.ink3, -0.9, 2.02, 0.58));
  g.add(mesh(new THREE.BoxGeometry(0.14, 1.9, 0.1), M.ink3, 0.9, 2.02, 0.58));

  // control deck sloping toward the player
  const deck = new THREE.Group();
  deck.position.set(0, 1.12, 0.82);
  deck.rotation.x = 0.28;
  deck.add(mesh(new THREE.BoxGeometry(2.1, 0.18, 0.72), M.ink3, 0, 0, 0));
  deck.add(mesh(new THREE.BoxGeometry(2.14, 0.08, 0.12), M.cyan, 0, 0.08, 0.34));
  g.add(deck);

  const stick = new THREE.Group();
  stick.position.set(-0.55, 0.1, 0.0);
  stick.add(mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 8), M.ink, 0, 0.17, 0));
  stick.add(mesh(new THREE.SphereGeometry(0.14, 12, 10), M.coral, 0, 0.38, 0));
  deck.add(stick);
  const buttons = [M.amber, M.cyan, M.coral].map((mat, i) => {
    const b = mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.1, 12), mat, 0.2 + i * 0.32, 0.13, 0.06);
    deck.add(b);
    return b;
  });

  // coin door
  g.add(mesh(new THREE.BoxGeometry(0.9, 0.5, 0.08), M.ink3, 0, 0.55, 0.6));
  g.add(mesh(new THREE.BoxGeometry(0.08, 0.22, 0.04), M.glowAmber, -0.22, 0.55, 0.65));
  g.add(mesh(new THREE.BoxGeometry(0.08, 0.22, 0.04), M.glowAmber, 0.22, 0.55, 0.65));

  // stool
  g.add(mesh(new THREE.CylinderGeometry(0.36, 0.32, 0.16, 12), M.coral, 0, 0.75, 2.05));
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.7, 8), M.ink3, 0, 0.35, 2.05));
  g.add(mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.08, 12), M.ink, 0, 0.04, 2.05));

  return {
    group: g,
    labelY: 5.6,
    radius: 2.0,
    update(time, _dt, active) {
      stick.rotation.z = Math.sin(time * 2.2) * 0.25;
      stick.rotation.x = Math.cos(time * 1.7) * 0.2;
      buttons.forEach((b, i) => {
        b.position.y = 0.13 - (Math.sin(time * 5 + i * 1.4) > 0.7 ? 0.05 : 0);
      });
      screen.scale.setScalar(1 + (active ? 0.012 + Math.sin(time * 8) * 0.004 : 0));
    },
  };
}

function buildStudyTerminal(M: Materials, T: Textures): StationBuild {
  const g = new THREE.Group();
  // desk top + legs
  g.add(mesh(new THREE.BoxGeometry(3.3, 0.16, 1.6), M.paper, 0, 1.05, 0));
  g.add(mesh(new THREE.BoxGeometry(3.1, 0.5, 0.1), M.ink3, 0, 0.72, -0.68));
  for (const [px, pz] of [
    [-1.48, -0.68],
    [1.48, -0.68],
    [-1.48, 0.68],
    [1.48, 0.68],
  ] as const) {
    g.add(mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), M.ink, px, 0.5, pz));
  }
  // CRT monitor
  const monitor = new THREE.Group();
  monitor.position.set(-0.15, 1.86, -0.22);
  monitor.add(mesh(new THREE.BoxGeometry(2.0, 1.56, 1.0), M.ink3, 0, 0, 0));
  monitor.add(mesh(new THREE.BoxGeometry(1.5, 1.1, 0.5), M.ink, 0, -0.05, -0.6));
  monitor.add(mesh(new THREE.BoxGeometry(1.7, 0.14, 0.86), M.ink, 0, -0.82, 0.05));
  const screen = mesh(
    new THREE.PlaneGeometry(1.7, 1.28),
    new THREE.MeshBasicMaterial({ map: T.terminal, toneMapped: false }),
    0,
    0.02,
    0.505,
  );
  screen.castShadow = false;
  monitor.add(screen);
  g.add(monitor);
  // keyboard
  const kb = new THREE.Group();
  kb.position.set(-0.05, 1.14, 0.52);
  kb.add(mesh(new THREE.BoxGeometry(1.7, 0.08, 0.56), M.paper, 0, 0, 0));
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 11; c++) {
      kb.add(mesh(new THREE.BoxGeometry(0.11, 0.05, 0.11), M.ink3, -0.72 + c * 0.144, 0.065, -0.16 + r * 0.16));
    }
  }
  g.add(kb);
  // mug + books + trophy gear
  g.add(mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.34, 12), M.coral, 1.25, 1.3, 0.35));
  g.add(mesh(new THREE.BoxGeometry(0.62, 0.1, 0.42), M.cyan, 1.2, 1.18, -0.35, { y: 0.2 }));
  g.add(mesh(new THREE.BoxGeometry(0.58, 0.09, 0.4), M.amber, 1.2, 1.28, -0.34, { y: -0.1 }));
  g.add(mesh(new THREE.BoxGeometry(0.54, 0.08, 0.38), M.coral, 1.22, 1.37, -0.32, { y: 0.12 }));

  const gear = new THREE.Group();
  gear.position.set(0.95, 1.95, 0.15);
  const gearMat = new THREE.MeshBasicMaterial({ color: 0xffd93d, toneMapped: false });
  gear.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12), gearMat, 0, 0, 0, { x: Math.PI / 2 }));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    gear.add(mesh(new THREE.BoxGeometry(0.14, 0.14, 0.12), gearMat, Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0, { z: a }));
  }
  gear.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 10), M.ink, 0, 0, 0, { x: Math.PI / 2 }));
  g.add(gear);
  // desk plant
  g.add(mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.3, 10), M.amber, -1.35, 1.28, 0.3));
  g.add(mesh(new THREE.ConeGeometry(0.3, 0.7, 6), M.leaf, -1.35, 1.72, 0.3));

  return {
    group: g,
    labelY: 5.6,
    radius: 2.2,
    update(time, _dt, active) {
      gear.rotation.z = time * 1.4;
      gear.position.y = 1.95 + Math.sin(time * 1.8) * 0.08;
      gearMat.color.setHex(active ? 0xffe36b : 0xffd93d);
      (screen.material as THREE.MeshBasicMaterial).color.setScalar(0.92 + Math.sin(time * 11) * 0.04);
    },
  };
}

interface Materials {
  ink: THREE.MeshToonMaterial;
  ink3: THREE.MeshToonMaterial;
  paper: THREE.MeshToonMaterial;
  cyan: THREE.MeshToonMaterial;
  coral: THREE.MeshToonMaterial;
  amber: THREE.MeshToonMaterial;
  leaf: THREE.MeshToonMaterial;
  glowCyan: THREE.MeshBasicMaterial;
  glowAmber: THREE.MeshBasicMaterial;
  glowCoral: THREE.MeshBasicMaterial;
  holoCyan: THREE.MeshBasicMaterial;
  holoAmber: THREE.MeshBasicMaterial;
}

interface Textures {
  toon: THREE.DataTexture;
  glow: THREE.CanvasTexture;
  sign: THREE.CanvasTexture;
  rig: THREE.CanvasTexture;
  arcade: THREE.CanvasTexture;
  terminal: THREE.CanvasTexture;
}

function makeSignTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 640;
  cv.height = 190;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#111a33';
  g.fillRect(0, 0, 640, 190);
  g.strokeStyle = '#00e5ff';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 624, 174);
  g.fillStyle = '#ffd93d';
  g.font = '700 26px "JetBrains Mono Variable", monospace';
  g.fillText('CYANOTYPE WORKSHOP', 34, 62);
  g.fillStyle = '#f4f1e8';
  g.font = '700 58px "Space Grotesk Variable", sans-serif';
  g.fillText('Zeyad Kandil', 32, 132);
  g.fillStyle = '#00e5ff';
  g.font = '600 22px "JetBrains Mono Variable", monospace';
  g.textAlign = 'right';
  g.fillText('7 STATIONS', 606, 62);
  g.fillText('AI · ROBOTICS', 606, 132);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildWorldScenery(profileStations: { slug: string; name: string; zone: string }[]): WorldScenery {
  const group = new THREE.Group();
  const rand = seeded(20261219);

  /* ------------------------------ textures ------------------------------ */
  const glow = makeGlowTexture();
  const toon = makeToonGradientSafe();
  const T: Textures = {
    toon,
    glow,
    sign: makeSignTexture(),
    rig: makeRigTexture(),
    arcade: makeArcadeTexture(),
    terminal: makeTerminalTexture(),
  };

  /* ------------------------------ materials ----------------------------- */
  const mkToon = (color: string, extra: Partial<THREE.MeshToonMaterialParameters> & { flatShading?: boolean } = {}) =>
    toonMaterial({ color, gradientMap: toon, ...extra });
  const M: Materials = {
    ink: mkToon(HEX.ink, { flatShading: true }),
    ink3: mkToon(HEX.ink3, { flatShading: true }),
    paper: mkToon(HEX.paper, { flatShading: true }),
    cyan: mkToon(HEX.cyan, { flatShading: true }),
    coral: mkToon(HEX.coral, { flatShading: true }),
    amber: mkToon(HEX.amber, { flatShading: true }),
    leaf: mkToon('#1f7d86', { flatShading: true }),
    glowCyan: new THREE.MeshBasicMaterial({ color: 0x00e5ff, toneMapped: false }),
    glowAmber: new THREE.MeshBasicMaterial({ color: 0xffd93d, toneMapped: false }),
    glowCoral: new THREE.MeshBasicMaterial({ color: 0xff6b6b, toneMapped: false }),
    holoCyan: new THREE.MeshBasicMaterial({ color: 0x6ff2ff, toneMapped: false }),
    holoAmber: new THREE.MeshBasicMaterial({ color: 0xffd93d, toneMapped: false }),
  };

  /* ------------------------------ terrain ------------------------------- */
  // Outer low-poly terrain with vertex colours (beach ring, seabed).
  const outerGeo = new THREE.PlaneGeometry(94, 94, 94, 94);
  outerGeo.rotateX(-Math.PI / 2);
  const pos = outerGeo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const cPlateau = new THREE.Color('#1c3e5b');
  const cGrass = new THREE.Color('#1f5b6b');
  const cSand = new THREE.Color('#c9b78c');
  const cWet = new THREE.Color('#4f6f82');
  const cDeep = new THREE.Color('#0f2c46');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const y = terrainHeight(x, z);
    pos.setY(i, y);
    if (r < 25.3) col.copy(cPlateau);
    else if (r < 28.2) col.copy(cPlateau).lerp(cGrass, (r - 25.3) / 2.9);
    else if (r < 30.5) col.copy(cGrass).lerp(cSand, (r - 28.2) / 2.3);
    else if (r < 33.8) col.copy(cSand).lerp(cWet, (r - 30.5) / 3.3);
    else col.copy(cWet).lerp(cDeep, Math.min(1, (r - 33.8) / 6));
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  outerGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  outerGeo.computeVertexNormals();
  const outerMat = toonMaterial({vertexColors: true, gradientMap: toon});
  const outer = new THREE.Mesh(outerGeo, outerMat);
  outer.receiveShadow = true;
  group.add(outer);

  // Flat blueprint plateau disc
  const groundTex = makeGroundTexture();
  groundTex.repeat.set(6.3, 6.3);
  const plateau = new THREE.Mesh(
    new THREE.CircleGeometry(25.35, 80),
    toonMaterial({ map: groundTex, gradientMap: toon, flatShading: false }),
  );
  plateau.rotation.x = -Math.PI / 2;
  plateau.position.y = 0.015;
  plateau.receiveShadow = true;
  group.add(plateau);

  // Plaza disc
  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(ISLAND.plazaRadius + 1.6, 64),
    new THREE.MeshBasicMaterial({
      map: makePadTexture('#f4f1e8'),
      transparent: true,
      depthWrite: false,
    }),
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.035;
  group.add(plaza);

  /* ------------------------- paths + pads + stations --------------------- */
  const basePath = makePathTexture();
  const stations: StationVisual[] = [];
  const colliders: Collider[] = [];
  const occluders: THREE.Object3D[] = [];

  const builders: Record<string, (m: Materials, t: Textures) => StationBuild> = {
    about: buildAbout,
    'robot-arm': buildRobotArm,
    'control-rig': buildControlRig,
    'satellite-dish': buildSatelliteDish,
    'ops-tower': buildOpsTower,
    arcade: buildArcade,
    'study-terminal': buildStudyTerminal,
  };

  for (const slug of STATION_ORDER) {
    const p = STATION_POS[slug]!;
    const accentHex = STATION_ACCENT[slug] ?? '#00e5ff';
    const accent = new THREE.Color(accentHex);

    // pad
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(ISLAND.padRadius + 0.8, 48),
      new THREE.MeshBasicMaterial({
        map: makePadTexture(accentHex),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(p.x, 0.045, p.z);
    group.add(pad);

    // path from plaza to pad
    const dist = Math.hypot(p.x, p.z);
    if (dist > 1) {
      const ux = p.x / dist;
      const uz = p.z / dist;
      const r0 = ISLAND.plazaRadius + 1.2;
      const r1 = dist - (ISLAND.padRadius + 0.6);
      const len = r1 - r0;
      if (len > 0.5) {
        const tex = basePath.clone();
        tex.needsUpdate = true;
        tex.repeat.set(1, Math.max(1, Math.round(len / 3.2)));
        const path = new THREE.Mesh(
          new THREE.PlaneGeometry(1.7, len),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
        );
        path.rotation.x = -Math.PI / 2;
        path.rotation.z = Math.atan2(ux, uz) + Math.PI;
        path.position.set(ux * (r0 + len / 2), 0.03, uz * (r0 + len / 2));
        group.add(path);
      }
    }

    // station visual
    const built = builders[slug]!(M, T);
    const holder = new THREE.Group();
    holder.position.set(p.x, 0, p.z);
    holder.rotation.y = Math.atan2(-p.x, -p.z); // front faces the plaza
    holder.add(built.group);
    group.add(holder);

    // floating label
    const meta = labelMeta(slug);
    const labelTex = makeLabelTexture(meta.zone, meta.name, accentHex);
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    label.position.set(p.x, meta.y, p.z);
    label.scale.set(4.6, 1.29, 1);
    label.renderOrder = 5;
    group.add(label);

    // beacon beam
    const beamMat = new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.62, 11, 12, 1, true), beamMat);
    beam.position.set(p.x, 5.5, p.z);
    group.add(beam);

    colliders.push({ x: p.x, z: p.z, r: built.radius, slug });
    stations.push({
      slug,
      name: profileStations.find((s) => s.slug === slug)?.name ?? meta.name,
      zone: profileStations.find((s) => s.slug === slug)?.zone ?? meta.zone,
      x: p.x,
      z: p.z,
      accent,
      group: holder,
      label,
      beam,
      beamMat,
      labelScale: 4.6,
      labelBaseY: meta.y,
      update: built.update,
    });
  }

  /* ---------------------------- decorations ----------------------------- */
  const occupied = (x: number, z: number): boolean => {
    for (const s of stations) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < 6.6) return true;
      // keep clear of the path corridor from plaza to station
      const distC = Math.hypot(s.x, s.z);
      if (distC > 1) {
        const ux = s.x / distC;
        const uz = s.z / distC;
        const t = x * ux + z * uz;
        if (t > 4 && t < distC - 3.5) {
          const perp = Math.abs(x * uz - z * ux);
          if (perp < 2.6) return true;
        }
      }
    }
    return Math.hypot(x, z) < 7.2;
  };

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.1, 6);
  const coneGeo = new THREE.ConeGeometry(1.15, 2.5, 6);
  const coneGeo2 = new THREE.ConeGeometry(0.85, 1.9, 6);
  const treeMats = [mkToon('#1f6f7d', { flatShading: true }), mkToon('#286f63', { flatShading: true }), mkToon('#1b5f83', { flatShading: true })];
  const treePositions: [number, number, number][] = [];
  let attempts = 0;
  while (treePositions.length < 22 && attempts < 400) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const radius = 9 + rand() * 14.5;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    if (occupied(x, z)) continue;
    if (treePositions.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 3)) continue;
    const sc = 0.85 + rand() * 0.6;
    const ty = terrainHeight(x, z);
    const t = new THREE.Group();
    t.position.set(x, ty, z);
    t.scale.setScalar(sc);
    t.rotation.y = rand() * Math.PI * 2;
    const trunk = mesh(trunkGeo, M.ink3, 0, 0.55, 0);
    const tier1 = mesh(coneGeo, treeMats[Math.floor(rand() * treeMats.length)]!, 0, 2.1, 0);
    const tier2 = mesh(coneGeo2, treeMats[Math.floor(rand() * treeMats.length)]!, 0, 3.35, 0);
    t.add(trunk, tier1, tier2);
    group.add(t);
    occluders.push(t);
    treePositions.push([x, z, sc]);
    colliders.push({ x, z, r: 0.55 * sc, slug: 'tree' });
  }

  // rocks
  const rockGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const rockMats = [mkToon('#3a4c6e', { flatShading: true }), mkToon('#55688a', { flatShading: true })];
  let rocks = 0;
  attempts = 0;
  while (rocks < 16 && attempts < 300) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const radius = 7 + rand() * 17.5;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    if (occupied(x, z)) continue;
    const sc = 0.5 + rand() * 0.9;
    const rock = mesh(rockGeo, rockMats[rocks % 2]!, x, 0.18 * sc, z, { x: rand() * 2, y: rand() * 3 });
    rock.scale.set(sc, sc * (0.6 + rand() * 0.5), sc);
    group.add(rock);
    occluders.push(rock);
    rocks++;
  }

  // glowing crystals
  const crystalGeo = new THREE.OctahedronGeometry(0.34, 0);
  const crystalMat = new THREE.MeshBasicMaterial({ color: 0x6ff2ff, toneMapped: false });
  const crystals: WorldScenery['crystals'] = [];
  let placedCrystals = 0;
  attempts = 0;
  while (placedCrystals < 8 && attempts < 200) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const radius = 8.5 + rand() * 15;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    if (occupied(x, z)) continue;
    const baseY = 0.5;
    const c = mesh(crystalGeo, crystalMat, x, baseY, z, { y: rand() * 3 });
    c.scale.set(0.7 + rand() * 0.5, 1.4 + rand() * 0.8, 0.7 + rand() * 0.5);
    c.castShadow = false;
    group.add(c);
    crystals.push({ mesh: c, baseY, phase: rand() * 6.28 });
    placedCrystals++;
  }

  // lamp posts around the plaza ring
  const lampGlows: THREE.SpriteMaterial[] = [];
  const lampPositions: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    lampPositions.push([Math.sin(a) * 7.2, Math.cos(a) * 7.2]);
  }
  for (const [lx, lz] of lampPositions) {
    const post = mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.8, 6), M.ink3, lx, 1.4, lz);
    group.add(post);
    const lamp = mesh(new THREE.SphereGeometry(0.24, 10, 8), M.glowAmber, lx, 2.92, lz);
    lamp.castShadow = false;
    group.add(lamp);
    const glowMat = new THREE.SpriteMaterial({
      map: glow,
      color: 0xffd93d,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(glowMat);
    sprite.position.set(lx, 2.92, lz);
    sprite.scale.setScalar(2.2);
    group.add(sprite);
    lampGlows.push(glowMat);
    colliders.push({ x: lx, z: lz, r: 0.35, slug: 'lamp' });
  }

  return {
    group,
    stations,
    colliders,
    occluders,
    lampGlows,
    crystals,
    update(time, dt, night, activeSlug) {
      for (const s of stations) {
        const active = s.slug === activeSlug;
        s.update(time, dt, active);
        const targetScale = active ? 1.12 : 1;
        const cur = s.label.scale.x / 4.6;
        const next = cur + (targetScale - cur) * Math.min(1, dt * 6);
        s.label.scale.set(4.6 * next, 1.29 * next, 1);
        s.label.position.y = s.labelBaseY + Math.sin(time * 1.1 + s.x) * 0.12;
        s.beamMat.opacity = (active ? 0.38 : 0.1) + night * 0.08 + Math.sin(time * 2 + s.z) * 0.02;
        s.beam.rotation.y = time * 0.3;
      }
      for (const c of crystals) {
        c.mesh.position.y = c.baseY + Math.sin(time * 1.5 + c.phase) * 0.12;
        c.mesh.rotation.y = time * 0.7 + c.phase;
      }
      for (const g of lampGlows) {
        g.opacity = 0.22 + night * 0.55 + Math.sin(time * 3.1) * 0.03;
      }
    },
  };
}

/** Imported lazily to avoid a circular import in tests. */
function makeToonGradientSafe(): THREE.DataTexture {
  const steps = new Uint8Array([70, 128, 196, 255]);
  const t = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
