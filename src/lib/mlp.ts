/**
 * A tiny 2-layer neural network (2 → H → 1) with hand-written backpropagation
 * for the Neural Network Explainer — the same didactic setup as distilML's
 * NumPy MLP: tanh hidden layer, sigmoid output, binary cross-entropy loss.
 */

export type DatasetName = 'xor' | 'circles' | 'spiral' | 'moons';

export interface Point {
  x: number;
  y: number;
  label: 0 | 1;
}

export interface Dataset {
  name: DatasetName;
  points: Point[];
}

/** Deterministic PRNG so datasets and initial weights are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function makeDataset(name: DatasetName, n = 160, seed = 7): Dataset {
  const rand = mulberry32(seed);
  const points: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (name === 'xor') {
      const x = rand() * 2 - 1;
      const y = rand() * 2 - 1;
      const noise = (rand() - 0.5) * 0.12;
      const label = (x * y + noise > 0 ? 1 : 0) as 0 | 1;
      points.push({ x, y, label });
    } else if (name === 'circles') {
      const label = (i % 2) as 0 | 1;
      const r = label === 0 ? 0.28 + gaussian(rand) * 0.07 : 0.68 + gaussian(rand) * 0.08;
      const a = rand() * Math.PI * 2;
      points.push({
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        label,
      });
    } else if (name === 'moons') {
      const label = (i % 2) as 0 | 1;
      const a = rand() * Math.PI;
      const noise = () => gaussian(rand) * 0.09;
      if (label === 0) {
        points.push({ x: 0.25 - Math.cos(a) * 0.62 + noise(), y: -0.2 + Math.sin(a) * 0.5 + noise(), label });
      } else {
        points.push({ x: -0.25 + Math.cos(a) * 0.62 + noise(), y: 0.22 - Math.sin(a) * 0.5 + noise(), label });
      }
    } else {
      // two interleaved spirals
      const label = (i % 2) as 0 | 1;
      const t = 0.12 + (Math.floor(i / 2) / (n / 2)) * 2.4 * Math.PI;
      const r = 0.12 + (t / (2.6 * Math.PI)) * 0.86;
      const phase = label === 0 ? 0 : Math.PI;
      const x = Math.cos(t + phase) * r + gaussian(rand) * 0.035;
      const y = Math.sin(t + phase) * r + gaussian(rand) * 0.035;
      points.push({ x, y, label });
    }
  }
  return { name, points };
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

export interface ForwardResult {
  hidden: number[];
  preActivation: number[];
  output: number;
}

export class MLP {
  readonly hiddenSize: number;
  /** Input → hidden weights: w1[j][i] (j = hidden unit, i = input). */
  w1: Float64Array[];
  b1: Float64Array;
  /** Hidden → output weights. */
  w2: Float64Array;
  b2: number;

  constructor(hidden: number, seed = 42) {
    const rand = mulberry32(seed + hidden * 101);
    this.hiddenSize = hidden;
    const limit = Math.sqrt(6 / (2 + hidden)) * 1.4;
    this.w1 = [];
    for (let j = 0; j < hidden; j++) {
      this.w1.push(new Float64Array([(rand() * 2 - 1) * limit, (rand() * 2 - 1) * limit]));
    }
    this.b1 = new Float64Array(hidden).fill(0);
    this.w2 = new Float64Array(hidden);
    for (let j = 0; j < hidden; j++) this.w2[j] = (rand() * 2 - 1) * limit;
    this.b2 = 0;
  }

  forward(x: number, y: number): ForwardResult {
    const hidden: number[] = [];
    const preActivation: number[] = [];
    let z = this.b2;
    for (let j = 0; j < this.hiddenSize; j++) {
      const pre = this.w1[j]![0]! * x + this.w1[j]![1]! * y + this.b1[j]!;
      preActivation.push(pre);
      const h = Math.tanh(pre);
      hidden.push(h);
      z += this.w2[j]! * h;
    }
    return { hidden, preActivation, output: sigmoid(z) };
  }

  predict(x: number, y: number): 0 | 1 {
    return this.forward(x, y).output >= 0.5 ? 1 : 0;
  }

  /** One full-batch gradient step. Returns mean binary cross-entropy loss. */
  trainEpoch(points: Point[], lr: number): number {
    const H = this.hiddenSize;
    const gw1 = Array.from({ length: H }, () => new Float64Array(2));
    const gb1 = new Float64Array(H);
    const gw2 = new Float64Array(H);
    let gb2 = 0;
    let loss = 0;
    const n = points.length;
    if (n === 0) return 0;
    for (const pt of points) {
      const f = this.forward(pt.x, pt.y);
      const out = Math.min(1 - 1e-7, Math.max(1e-7, f.output));
      loss += -(pt.label * Math.log(out) + (1 - pt.label) * Math.log(1 - out));
      const dz = out - pt.label; // dL/dz for sigmoid + BCE
      gb2 += dz;
      for (let j = 0; j < H; j++) {
        const h = f.hidden[j]!;
        gw2[j] += dz * h;
        const dh = dz * this.w2[j]!;
        const dpre = dh * (1 - h * h);
        gw1[j]![0] += dpre * pt.x;
        gw1[j]![1] += dpre * pt.y;
        gb1[j] += dpre;
      }
    }
    const scale = lr / n;
    for (let j = 0; j < H; j++) {
      this.w2[j] -= scale * gw2[j]!;
      this.w1[j]![0] -= scale * gw1[j]![0]!;
      this.w1[j]![1] -= scale * gw1[j]![1]!;
      this.b1[j] -= scale * gb1[j]!;
    }
    this.b2 -= scale * gb2;
    return loss / n;
  }

  accuracy(points: Point[]): number {
    if (!points.length) return 0;
    let ok = 0;
    for (const pt of points) if (this.predict(pt.x, pt.y) === pt.label) ok++;
    return ok / points.length;
  }
}
