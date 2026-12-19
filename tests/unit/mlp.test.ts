import { describe, expect, it } from 'vitest';
import { MLP, makeDataset, mulberry32 } from '../../src/lib/mlp';

describe('MLP explainer model', () => {
  it('mulberry32 is deterministic and yields [0, 1)', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    for (let i = 0; i < 20; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('datasets are deterministic, sized, and labelled 0/1 inside the unit square', () => {
    for (const name of ['xor', 'circles', 'moons', 'spiral'] as const) {
      const first = makeDataset(name, 120, 7);
      const second = makeDataset(name, 120, 7);
      expect(first.points).toHaveLength(120);
      expect(first.points).toEqual(second.points);
      for (const p of first.points) {
        expect(p.label === 0 || p.label === 1).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(-1.1);
        expect(p.x).toBeLessThanOrEqual(1.1);
        expect(p.y).toBeGreaterThanOrEqual(-1.1);
        expect(p.y).toBeLessThanOrEqual(1.1);
      }
      const ones = first.points.filter((p) => p.label === 1).length;
      expect(ones).toBeGreaterThan(20);
      expect(ones).toBeLessThan(100);
    }
  });

  it('forward pass returns consistent hidden activations and bounded output', () => {
    const model = new MLP(6, 11);
    const f = model.forward(0.3, -0.4);
    expect(f.hidden).toHaveLength(6);
    expect(f.preActivation).toHaveLength(6);
    expect(f.output).toBeGreaterThan(0);
    expect(f.output).toBeLessThan(1);
    f.hidden.forEach((h, j) => {
      expect(h).toBeCloseTo(Math.tanh(f.preActivation[j]!), 10);
    });
    expect(model.predict(0.3, -0.4)).toBe(f.output >= 0.5 ? 1 : 0);
  });

  it('learns XOR above 85% training accuracy', () => {
    const data = makeDataset('xor', 160, 7);
    const model = new MLP(6, 7);
    let loss = Infinity;
    for (let epoch = 0; epoch < 900; epoch++) loss = model.trainEpoch(data.points, 0.6);
    expect(loss).toBeLessThan(0.3);
    const correct = data.points.filter((p) => model.predict(p.x, p.y) === p.label).length;
    expect(correct / data.points.length).toBeGreaterThan(0.85);
  });

  it('learns the concentric circles dataset above 95% accuracy', () => {
    const data = makeDataset('circles', 160, 7);
    const model = new MLP(6, 7);
    for (let epoch = 0; epoch < 700; epoch++) model.trainEpoch(data.points, 0.6);
    const correct = data.points.filter((p) => model.predict(p.x, p.y) === p.label).length;
    expect(correct / data.points.length).toBeGreaterThan(0.95);
  });

  it('two hidden units cannot solve XOR (underfitting is visible, by design)', () => {
    const data = makeDataset('xor', 120, 7);
    const model = new MLP(2, 7);
    let loss = 0;
    for (let epoch = 0; epoch < 600; epoch++) loss = model.trainEpoch(data.points, 0.6);
    const correct = data.points.filter((p) => model.predict(p.x, p.y) === p.label).length;
    expect(loss).toBeGreaterThan(0.25);
    expect(correct / data.points.length).toBeLessThan(0.9);
  });

  it('trainEpoch returns the mean loss and handles empty input', () => {
    const model = new MLP(4, 3);
    expect(model.trainEpoch([], 0.5)).toBe(0);
    const data = makeDataset('moons', 40, 3);
    const loss = model.trainEpoch(data.points, 0.1);
    expect(loss).toBeGreaterThan(0);
    expect(Number.isFinite(loss)).toBe(true);
  });
});
