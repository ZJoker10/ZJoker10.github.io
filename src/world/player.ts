import * as THREE from 'three';
import { toonMaterial } from './textures';

export interface RoverFrame {
  speedRatio: number;
  moving: boolean;
  reducedMotion: boolean;
  /** Longitudinal acceleration (-1 braking … +1 accelerating). */
  accel: number;
  brake: number;
  airborne: boolean;
  /** Steering input (-1 … +1) for body roll. */
  steer: number;
}

export interface RoverVisual {
  group: THREE.Group;
  /** Smoothly turns wheels, tilts the chassis and animates the antenna. */
  update(time: number, dt: number, frame: RoverFrame): void;
  /** Suspension/landing bounce. Strength 1 = normal, up to ~2 for hard impacts. */
  bounce(strength?: number): void;
  /** Golden-blueprint reward skin unlocked by collecting every gear. */
  setSkin(skin: 'default' | 'gold'): void;
}

export interface CameraRig {
  target: THREE.Vector3;
  /** Smoothly follow the rover; `snap` jumps instantly (teleport / deep link). */
  update(target: THREE.Vector3, dt: number): void;
  snap(target: THREE.Vector3): void;
  /** Place the camera from the current smoothed target, orbit offset and optional bob. */
  apply(camera: THREE.PerspectiveCamera, offset: THREE.Vector3, time: number, moving: boolean, reducedMotion: boolean): void;
}

export function orbitOffset(yaw: number, pitch: number, dist: number, out: THREE.Vector3): THREE.Vector3 {
  const cp = Math.cos(pitch);
  return out.set(Math.sin(yaw) * cp * dist, Math.sin(pitch) * dist, Math.cos(yaw) * cp * dist);
}

/** Shortest signed angle difference from `from` to `to` in radians. */
export function angleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function createRover(toon: THREE.Texture): RoverVisual {
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);

  const mat = (color: string, extra: Partial<THREE.MeshToonMaterialParameters> = {}) =>
    toonMaterial({ color, gradientMap: toon, ...extra });

  const paper = mat('#f4f1e8');
  const cyan = mat('#00e5ff');
  const ink = mat('#1b2440');
  const inkDark = mat('#0e1526');
  const coral = mat('#ff6b6b');
  const amber = mat('#ffd93d');
  const glass = mat('#7fe9ff', { emissive: '#0f6b80', emissiveIntensity: 0.4 });
  const wheelMat = mat('#141b30');
  const hubMat = mat('#8b9cc4');

  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = chassis) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  /* body */
  add(new THREE.BoxGeometry(1.16, 0.34, 1.56), paper, 0, 0.62, 0);
  add(new THREE.BoxGeometry(1.2, 0.12, 0.34), cyan, 0, 0.62, 0.78);
  add(new THREE.BoxGeometry(1.2, 0.12, 0.34), cyan, 0, 0.62, -0.78);
  // undercarriage
  add(new THREE.BoxGeometry(0.9, 0.16, 1.3), inkDark, 0, 0.42, 0);
  // side stripe
  add(new THREE.BoxGeometry(1.19, 0.08, 1.1), cyan, 0, 0.74, 0);

  /* cabin */
  const cabin = new THREE.Group();
  cabin.position.set(0, 0.86, -0.08);
  chassis.add(cabin);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    glass,
  );
  dome.scale.set(1, 0.82, 1.15);
  dome.castShadow = true;
  cabin.add(dome);
  const domeBase = add(new THREE.CylinderGeometry(0.47, 0.5, 0.14, 14), ink, 0, 0.02, 0, cabin);
  domeBase.scale.z = 1.15;
  // little robot head inside
  const head = add(new THREE.SphereGeometry(0.17, 10, 8), paper, 0, 0.15, 0.02, cabin);
  const eyeL = add(new THREE.SphereGeometry(0.045, 6, 5), inkDark, -0.07, 0.17, 0.15, cabin);
  const eyeR = add(new THREE.SphereGeometry(0.045, 6, 5), inkDark, 0.07, 0.17, 0.15, cabin);
  eyeL.castShadow = false;
  eyeR.castShadow = false;

  /* antenna + pennant */
  const antenna = new THREE.Group();
  antenna.position.set(-0.38, 0.9, -0.5);
  chassis.add(antenna);
  add(new THREE.CylinderGeometry(0.022, 0.03, 0.9, 6), ink, 0, 0.45, 0, antenna);
  const flag = add(new THREE.ConeGeometry(0.12, 0.3, 4), coral, 0.09, 0.82, 0, antenna);
  flag.rotation.z = -Math.PI / 2;
  const tip = add(new THREE.SphereGeometry(0.06, 8, 6), amber, 0, 0.92, 0, antenna);
  tip.castShadow = false;

  /* front headlights + rear light bar */
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false });
  add(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10), headMat, -0.36, 0.66, 0.8).rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10), headMat, 0.36, 0.66, 0.8).rotation.x = Math.PI / 2;
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff6b6b, toneMapped: false });
  add(new THREE.BoxGeometry(0.44, 0.07, 0.05), tailMat, 0, 0.68, -0.82);

  /* cargo rack + crate on the back */
  add(new THREE.BoxGeometry(0.8, 0.06, 0.06), ink, 0, 0.86, -0.54);
  add(new THREE.BoxGeometry(0.8, 0.06, 0.06), ink, 0, 0.86, -0.84);
  add(new THREE.BoxGeometry(0.44, 0.24, 0.34), amber, 0.14, 0.92, -0.7);
  add(new THREE.BoxGeometry(0.46, 0.05, 0.36), ink, 0.14, 0.92, -0.7);

  /* wheels */
  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.28, 8);
  hubGeo.rotateZ(Math.PI / 2);
  const treadGeo = new THREE.BoxGeometry(0.28, 0.1, 0.14);

  interface Wheel {
    pivot: THREE.Group;
    spin: THREE.Group;
  }
  const wheels: Wheel[] = [];
  for (const [wx, wz] of [
    [-0.68, 0.52],
    [0.68, 0.52],
    [-0.68, -0.52],
    [0.68, -0.52],
  ] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.36, wz);
    chassis.add(pivot);
    // fender
    add(new THREE.BoxGeometry(0.12, 0.14, 0.86), cyan, 0, 0.3, 0, pivot);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(wheelGeo, wheelMat);
    tire.castShadow = true;
    spin.add(tire);
    const hub = new THREE.Mesh(hubGeo, hubMat);
    spin.add(hub);
    for (let t = 0; t < 5; t++) {
      const a = (t / 5) * Math.PI * 2;
      const tread = new THREE.Mesh(treadGeo, ink);
      tread.position.set(0, Math.sin(a) * 0.3, Math.cos(a) * 0.3);
      tread.rotation.x = -a;
      spin.add(tread);
    }
    wheels.push({ pivot, spin });
  }

  /* hover glow under the rover */
  const underGlow = new THREE.Mesh(
    new THREE.CircleGeometry(0.85, 20),
    new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  underGlow.rotation.x = -Math.PI / 2;
  underGlow.position.y = 0.06;
  group.add(underGlow);

  let wheelSpin = 0;
  let antennaSwing = 0;
  let bobT = 0;
  let bounceT = -1;
  let bounceStrength = 1;
  let pitchTilt = 0;
  let rollTilt = 0;
  let skin: 'default' | 'gold' = 'default';

  return {
    group,
    bounce(strength = 1) {
      bounceT = 0;
      bounceStrength = Math.max(0.4, Math.min(2.2, strength));
    },
    setSkin(next) {
      skin = next;
      const gold = next === 'gold';
      cyan.color.set(gold ? '#ffd93d' : '#00e5ff');
      cyan.emissive.set(gold ? '#6b4b00' : '#000000');
      cyan.emissiveIntensity = gold ? 0.28 : 0;
      amber.color.set(gold ? '#f4f1e8' : '#ffd93d');
      (underGlow.material as THREE.MeshBasicMaterial).color.set(gold ? '#ffd93d' : '#00e5ff');
    },
    update(time, dt, frame) {
      const { speedRatio, moving, reducedMotion, accel, brake, airborne, steer } = frame;
      wheelSpin += speedRatio * dt * 9;
      for (const w of wheels) w.spin.rotation.x = wheelSpin;

      const targetSwing = moving ? -0.28 * speedRatio : 0;
      antennaSwing = damp(antennaSwing, targetSwing, 7, dt);
      antenna.rotation.x = antennaSwing + (reducedMotion ? 0 : Math.sin(time * 5) * 0.05 * (0.3 + speedRatio));
      antenna.rotation.z = Math.sin(time * 3.1) * 0.04;

      // Weight transfer: nose lifts under acceleration, dips under braking;
      // the chassis rolls into turns. Kept tiny so it reads as suspension.
      const targetPitch = reducedMotion ? 0 : -accel * 0.035 - brake * 0.045 + (airborne ? 0.08 : 0);
      const targetRoll = reducedMotion ? 0 : -steer * 0.045;
      pitchTilt = damp(pitchTilt, targetPitch, 8, dt);
      rollTilt = damp(rollTilt, targetRoll, 8, dt);

      if (bounceT >= 0) {
        bounceT += dt;
        const k = Math.min(1, bounceT / 0.35);
        chassis.position.y = Math.sin(k * Math.PI) * 0.18 * bounceStrength;
        if (k >= 1) {
          bounceT = -1;
          chassis.position.y = 0;
          bounceStrength = 1;
        }
      } else if (reducedMotion) {
        chassis.position.y = 0;
      } else {
        bobT += dt * (2.2 + speedRatio * 9);
        chassis.position.y = Math.sin(bobT) * 0.022 * (0.4 + speedRatio);
        head.position.y = 0.15 + Math.sin(time * 2.6) * 0.018;
      }
      chassis.rotation.x = pitchTilt;
      chassis.rotation.z = rollTilt;

      underGlow.material.opacity = (skin === 'gold' ? 0.28 : 0.16) + Math.sin(time * 3) * 0.05;
    },
  };
}

export function createCameraRig(initialTarget: THREE.Vector3): CameraRig {
  const target = initialTarget.clone();
  return {
    target,
    snap(t) {
      target.copy(t);
    },
    update(t, dt) {
      target.x = damp(target.x, t.x, 9, dt);
      target.z = damp(target.z, t.z, 9, dt);
      target.y = damp(target.y, t.y, 9, dt);
    },
    apply(camera, offset, time, moving, reducedMotion) {
      camera.position.set(
        target.x + offset.x,
        Math.max(1.6, target.y + offset.y),
        target.z + offset.z,
      );
      if (moving && !reducedMotion) camera.position.y += Math.sin(time * 9) * 0.03;
      camera.lookAt(target.x, target.y + 1.1, target.z);
    },
  };
}
