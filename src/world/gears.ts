import * as THREE from 'three';
import { GEAR_SPOTS } from './terrain';
import { toonMaterial } from './textures';

const STORAGE_KEY = 'zk-gears-v1';
const TOTAL = GEAR_SPOTS.length;
const COLLECT_RADIUS = 1.55;

export interface GearState {
  x: number;
  z: number;
  found: boolean;
}

export interface GearsHandle {
  group: THREE.Group;
  total: number;
  count(): number;
  states(): GearState[];
  /** Advance animations and collect any gear the rover touches. Returns number newly collected (0 or 1). */
  update(time: number, dt: number, px: number, pz: number): number;
  reset(): void;
  dispose(): void;
}

function loadFound(): boolean[] {
  const arr = new Array<boolean>(TOTAL).fill(false);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return arr;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (let i = 0; i < TOTAL; i++) {
        if (parsed[i] === true) arr[i] = true;
      }
    }
  } catch {
    /* storage unavailable — progress just isn't persisted */
  }
  return arr;
}

function saveFound(found: boolean[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(found));
  } catch {
    /* ignore */
  }
}

interface GearVisual {
  group: THREE.Group;
  body: THREE.Group;
  glow: THREE.Sprite;
  baseY: number;
  phase: number;
  found: boolean;
  collectT: number;
}

export function createGears(toon: THREE.Texture, glowTex: THREE.Texture): GearsHandle {
  const group = new THREE.Group();
  const found = loadFound();

  const gold = toonMaterial({color: '#ffd93d',
    gradientMap: toon,
    emissive: '#7a5200',
    emissiveIntensity: 0.35});
  const inner = toonMaterial({color: '#1b2440', gradientMap: toon});

  const toothGeo = new THREE.BoxGeometry(0.16, 0.2, 0.16);
  const coreGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.14, 14);
  const holeGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.17, 10);
  const ringGeo = new THREE.TorusGeometry(0.24, 0.035, 6, 20);
  const glowMatBase = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xffd93d,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const visuals: GearVisual[] = GEAR_SPOTS.map((spot, i) => {
    const g = new THREE.Group();
    g.position.set(spot.x, 0.9, spot.z);

    const body = new THREE.Group();
    const core = new THREE.Mesh(coreGeo, gold);
    core.rotation.x = Math.PI / 2;
    core.castShadow = true;
    body.add(core);
    const hole = new THREE.Mesh(holeGeo, inner);
    hole.rotation.x = Math.PI / 2;
    body.add(hole);
    for (let t = 0; t < 10; t++) {
      const a = (t / 10) * Math.PI * 2;
      const tooth = new THREE.Mesh(toothGeo, gold);
      tooth.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0);
      tooth.rotation.z = a;
      tooth.castShadow = true;
      body.add(tooth);
    }
    const ring = new THREE.Mesh(ringGeo, inner);
    body.add(ring);
    g.add(body);

    const glow = new THREE.Sprite(glowMatBase.clone());
    glow.scale.setScalar(2.1);
    g.add(glow);

    group.add(g);
    const isFound = found[i] === true;
    if (isFound) g.visible = false;
    return {
      group: g,
      body,
      glow,
      baseY: 0.9,
      phase: i * 1.37,
      found: isFound,
      collectT: -1,
    };
  });

  const handle: GearsHandle = {
    group,
    total: TOTAL,
    count: () => visuals.filter((v) => v.found).length,
    states: () => GEAR_SPOTS.map((s, i) => ({ x: s.x, z: s.z, found: visuals[i]!.found })),
    update(time, dt, px, pz) {
      let collected = 0;
      for (const v of visuals) {
        if (v.found && v.collectT < 0) continue;
        if (v.collectT >= 0) {
          // brief collection flourish, then hide
          v.collectT += dt;
          const k = Math.min(1, v.collectT / 0.45);
          v.body.scale.setScalar(1 + k * 0.9);
          v.body.rotation.z += dt * 12;
          v.group.position.y = v.baseY + k * 1.4;
          (v.glow.material as THREE.SpriteMaterial).opacity = (1 - k) * 0.8;
          if (k >= 1) {
            v.collectT = -1;
            v.group.visible = false;
          }
          continue;
        }
        const d = Math.hypot(px - v.group.position.x, pz - v.group.position.z);
        if (d < COLLECT_RADIUS) {
          v.found = true;
          v.collectT = 0;
          found[visuals.indexOf(v)] = true;
          saveFound(found);
          collected++;
          continue;
        }
        v.body.rotation.z = time * 1.3 + v.phase;
        v.group.position.y = v.baseY + Math.sin(time * 2 + v.phase) * 0.16;
        (v.glow.material as THREE.SpriteMaterial).opacity = 0.38 + Math.sin(time * 3 + v.phase) * 0.12;
        v.glow.scale.setScalar(2.0 + Math.sin(time * 2.4 + v.phase) * 0.2);
      }
      return collected;
    },
    reset() {
      for (let i = 0; i < visuals.length; i++) {
        const v = visuals[i]!;
        v.found = false;
        v.collectT = -1;
        v.group.visible = true;
        v.body.scale.setScalar(1);
        v.group.position.y = v.baseY;
        (v.glow.material as THREE.SpriteMaterial).opacity = 0.5;
        found[i] = false;
      }
      // Remove the key entirely so a progress reset leaves no stored state.
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      gold.dispose();
      inner.dispose();
      glowMatBase.dispose();
    },
  };

  return handle;
}
