import * as THREE from 'three';
import { clearCourseBest, loadCourseBest, saveCourseBest } from '../progress';

/**
 * Short timed obstacle loop around the plaza: drive through the yellow
 * START/FINISH gate, collect checkpoints 1–5 in order, then cross the gate
 * again. Best time is stored locally (`zk-course-best-v1`).
 */

export const COURSE_START = { x: 8, z: 8.5, radius: 2.5 };
export const COURSE_GATES: readonly { x: number; z: number; radius: number }[] = [
  { x: -12, z: 12, radius: 2.5 },
  { x: -13, z: -7, radius: 2.5 },
  { x: 0, z: -15, radius: 2.5 },
  { x: 13, z: -7, radius: 2.5 },
  { x: 14, z: 11, radius: 2.5 },
];

export interface CourseStatus {
  mode: 'idle' | 'running';
  elapsedMs: number;
  bestMs: number | null;
  /** Index of the next checkpoint (0–4); equals total when heading for the finish. */
  checkpoint: number;
  total: number;
}

export interface CourseEvent {
  type: 'started' | 'checkpoint' | 'finished';
  timeMs: number;
  best: boolean;
  checkpoint: number;
}

export interface CourseHandle {
  group: THREE.Group;
  status(): CourseStatus;
  update(time: number, dt: number, px: number, pz: number): CourseEvent | null;
  resetBest(): void;
  dispose(): void;
}

function makeLabelSprite(text: string, color: string, width = 3.6, height = 1.15): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const pad = 10;
    const r = 34;
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.arcTo(canvas.width - pad, pad, canvas.width - pad, canvas.height - pad, r);
    ctx.arcTo(canvas.width - pad, canvas.height - pad, pad, canvas.height - pad, r);
    ctx.arcTo(pad, canvas.height - pad, pad, pad, r);
    ctx.arcTo(pad, pad, canvas.width - pad, pad, r);
    ctx.closePath();
    ctx.fillStyle = 'rgba(11,16,32,0.88)';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = '700 60px "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(width, height, 1);
  return sprite;
}

interface GateVisual {
  x: number;
  z: number;
  radius: number;
  ringMat: THREE.MeshBasicMaterial;
  discMat: THREE.MeshBasicMaterial;
  labelMat: THREE.SpriteMaterial;
  ring: THREE.Mesh;
  label: THREE.Sprite;
  baseLabelY: number;
}

const COLOR_IDLE = 0x00e5ff;
const COLOR_ACTIVE = 0xffd93d;
const COLOR_DONE = 0x62f5b3;

export function createCourse(): CourseHandle {
  const group = new THREE.Group();
  const gates: GateVisual[] = [];

  const addGate = (x: number, z: number, radius: number, labelText: string, labelColor: string) => {
    const ringMat = new THREE.MeshBasicMaterial({
      color: COLOR_IDLE,
      transparent: true,
      opacity: 0.65,
      toneMapped: false,
    });
    const discMat = new THREE.MeshBasicMaterial({
      color: COLOR_IDLE,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.35, 0.16, 8, 40), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.12, z);
    group.add(ring);

    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.48, 36), discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, 0.09, z);
    group.add(disc);

    const label = makeLabelSprite(labelText, labelColor, labelText.length > 1 ? 4.2 : 2.2, labelText.length > 1 ? 1.3 : 1.3);
    label.position.set(x, 2.5, z);
    group.add(label);

    gates.push({
      x,
      z,
      radius,
      ringMat,
      discMat,
      labelMat: label.material as THREE.SpriteMaterial,
      ring,
      label,
      baseLabelY: 2.5,
    });
  };

  const start = gates.length;
  addGate(COURSE_START.x, COURSE_START.z, 2.0, 'START · FINISH', '#ffd93d');
  COURSE_GATES.forEach((g, i) => addGate(g.x, g.z, 2.1, String(i + 1), '#00e5ff'));

  let mode: 'idle' | 'running' = 'idle';
  let elapsedMs = 0;
  let next = 0;
  let bestMs = loadCourseBest();
  let insideStart = false;

  const handle: CourseHandle = {
    group,
    status: () => ({
      mode,
      elapsedMs,
      bestMs,
      checkpoint: next,
      total: COURSE_GATES.length,
    }),
    update(time, dt, px, pz) {
      let event: CourseEvent | null = null;
      const inStart = Math.hypot(px - COURSE_START.x, pz - COURSE_START.z) < COURSE_START.radius;

      if (mode === 'idle') {
        if (inStart && !insideStart) {
          mode = 'running';
          elapsedMs = 0;
          next = 0;
          event = { type: 'started', timeMs: 0, best: false, checkpoint: 0 };
        }
      } else {
        elapsedMs += dt * 1000;
        if (next < COURSE_GATES.length) {
          const g = COURSE_GATES[next]!;
          if (Math.hypot(px - g.x, pz - g.z) < g.radius) {
            next++;
            event = { type: 'checkpoint', timeMs: elapsedMs, best: false, checkpoint: next };
          }
        } else if (inStart && !insideStart) {
          const timeMs = elapsedMs;
          const isBest = bestMs === null || timeMs < bestMs;
          if (isBest) {
            bestMs = timeMs;
            saveCourseBest(timeMs);
          }
          mode = 'idle';
          event = { type: 'finished', timeMs, best: isBest, checkpoint: next };
          next = 0;
        }
      }
      insideStart = inStart;

      // Gate visuals: pulse the gate the rover needs next.
      for (let i = 0; i < gates.length; i++) {
        const g = gates[i]!;
        let color: number = COLOR_IDLE;
        let opacity = 0.42;
        let active = false;
        if (i === start) {
          const finishArmed = mode === 'running' && next >= COURSE_GATES.length;
          if (mode === 'idle' || finishArmed) {
            color = COLOR_ACTIVE;
            opacity = 0.9;
            active = true;
          }
        } else {
          const gateIndex = i - 1;
          if (mode === 'running' && gateIndex === next) {
            color = COLOR_ACTIVE;
            opacity = 0.95;
            active = true;
          } else if (mode === 'running' && gateIndex < next) {
            color = COLOR_DONE;
            opacity = 0.38;
          } else if (mode === 'idle' && gateIndex < next) {
            color = COLOR_DONE;
            opacity = 0.38;
          }
        }
        g.ringMat.color.setHex(color);
        g.discMat.color.setHex(color);
        g.ringMat.opacity = opacity + (active ? Math.sin(time * 4 + i) * 0.12 : 0);
        g.discMat.opacity = active ? 0.16 + Math.sin(time * 4 + i) * 0.05 : 0.05;
        const s = active ? 1 + Math.sin(time * 4 + i) * 0.025 : 1;
        g.ring.scale.setScalar(s);
        g.label.position.y = g.baseLabelY + Math.sin(time * 1.6 + i * 0.7) * 0.12;
        g.labelMat.opacity = active ? 1 : 0.62;
      }

      return event;
    },
    resetBest() {
      bestMs = null;
      clearCourseBest();
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = (mesh.material ?? (o as THREE.Sprite).material) as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    },
  };

  return handle;
}
