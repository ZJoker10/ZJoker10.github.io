import { MLP, makeDataset, type DatasetName, type Point } from '../lib/mlp';
import {
  C,
  FONT_MONO,
  el,
  fitCanvas,
  line,
  makeCanvas,
  makeRange,
  pointerPos,
  roundRect,
  type ToolCleanup,
  type ToolContext,
} from './canvas';

const W = 760;
const H = 470;
const PLOT = { x: 36, y: 58, size: 372 };
const DOMAIN = 1.35;
const RES = 64; // decision-boundary grid resolution

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export default function mountNn(root: HTMLElement, ctx: ToolContext): ToolCleanup {
  root.innerHTML = '';
  const shell = el('div', 'tool-shell');
  const head = el('div', 'tool-head');
  head.append(el('strong', undefined, 'Neural Network Explainer'), el('span', undefined, '2 → H → 1 MLP · live backprop'));
  const stage = el('div', 'tool-stage');
  shell.append(head, stage);
  const { canvas, ctx: c } = makeCanvas(
    stage,
    W,
    H,
    'Decision boundary and network diagram for a small neural network trained in the browser. Click the plot or use the arrow keys to move a probe point.',
  );
  fitCanvas(canvas, c, W, H);

  const controls = el('div', 'tool-controls');
  const dataRow = el('div', 'seg');
  dataRow.setAttribute('role', 'group');
  dataRow.setAttribute('aria-label', 'Dataset');
  const datasets: { id: DatasetName; label: string }[] = [
    { id: 'xor', label: 'XOR' },
    { id: 'circles', label: 'Circles' },
    { id: 'moons', label: 'Moons' },
    { id: 'spiral', label: 'Spiral' },
  ];
  const dataBtns = {} as Record<DatasetName, HTMLButtonElement>;
  for (const d of datasets) {
    const b = el('button', undefined, d.label);
    b.type = 'button';
    dataRow.appendChild(b);
    dataBtns[d.id] = b;
  }
  const btnRow = el('div', 'tool-btns');
  const trainBtn = el('button', 'tool-btn', 'Train again (new weights)');
  trainBtn.type = 'button';
  btnRow.appendChild(trainBtn);
  const legend = el('div', 'tool-legend');
  legend.innerHTML =
    `<span><i style="background:${C.amber}"></i>class 0</span>` +
    `<span><i style="background:${C.cyan}"></i>class 1</span>` +
    `<span><i style="background:${C.coral}"></i>negative weight</span>` +
    `<span><i style="background:${C.cyan}"></i>positive weight</span>`;
  const readout = el('div', 'tool-readout');
  readout.setAttribute('aria-live', 'off');

  const state = {
    dataset: 'xor' as DatasetName,
    hidden: 4,
    lr: 0.9,
    epochs: 900,
    seed: 7,
    probe: { x: 0.35, y: 0.35 },
    epoch: 0,
    loss: 0,
    acc: 0,
    done: false,
    dragging: false,
  };

  const rH = makeRange({
    label: 'Hidden units',
    min: 1,
    max: 8,
    step: 1,
    value: state.hidden,
    format: (v) => `${v}`,
    onInput: (v) => {
      state.hidden = v;
      restart();
    },
  });
  const rLr = makeRange({
    label: 'Learning rate',
    min: 0.1,
    max: 2.5,
    step: 0.05,
    value: state.lr,
    format: (v) => v.toFixed(2),
    onInput: (v) => {
      state.lr = v;
      restart();
    },
  });
  const rE = makeRange({
    label: 'Training epochs',
    min: 200,
    max: 2400,
    step: 100,
    value: state.epochs,
    format: (v) => `${v}`,
    onInput: (v) => {
      state.epochs = v;
      restart();
    },
  });
  controls.append(dataRow, rH.row, rLr.row, rE.row, btnRow, readout, legend);
  shell.appendChild(controls);
  root.appendChild(shell);

  let data: Point[] = [];
  let mlp = new MLP(state.hidden, 42);
  let heat: HTMLCanvasElement | null = null;
  let heatCtx: CanvasRenderingContext2D | null = null;

  const px = (x: number) => PLOT.x + ((x + DOMAIN) / (2 * DOMAIN)) * PLOT.size;
  const py = (y: number) => PLOT.y + PLOT.size - ((y + DOMAIN) / (2 * DOMAIN)) * PLOT.size;

  function restart() {
    data = makeDataset(state.dataset, 170, state.seed + state.dataset.length).points;
    mlp = new MLP(state.hidden, 42);
    state.epoch = 0;
    state.loss = 0;
    state.acc = mlp.accuracy(data);
    state.done = false;
    if (ctx.reducedMotion) {
      finishTraining();
      draw();
    }
  }

  function finishTraining() {
    while (state.epoch < state.epochs) {
      state.loss = mlp.trainEpoch(data, state.lr);
      state.epoch++;
    }
    state.loss = lossOf();
    state.acc = mlp.accuracy(data);
    state.done = true;
  }

  function lossOf(): number {
    let loss = 0;
    for (const pt of data) {
      const p = clamp(mlp.forward(pt.x, pt.y).output, 1e-7, 1 - 1e-7);
      loss += -(pt.label * Math.log(p) + (1 - pt.label) * Math.log(1 - p));
    }
    return loss / Math.max(1, data.length);
  }

  /* --------------------------- boundary heatmap --------------------------- */

  function computeHeat() {
    if (!heat) {
      heat = document.createElement('canvas');
      heat.width = RES;
      heat.height = RES;
      heatCtx = heat.getContext('2d');
    }
    if (!heatCtx) return;
    const img = heatCtx.createImageData(RES, RES);
    const out = img.data;
    const probs = new Float32Array(RES * RES);
    for (let j = 0; j < RES; j++) {
      for (let i = 0; i < RES; i++) {
        const x = -DOMAIN + ((i + 0.5) / RES) * 2 * DOMAIN;
        const y = DOMAIN - ((j + 0.5) / RES) * 2 * DOMAIN;
        const p = mlp.forward(x, y).output;
        probs[j * RES + i] = p;
        // colour ramp coral (class 0) → dark navy → cyan (class 1)
        let r: number;
        let g: number;
        let b: number;
        if (p < 0.5) {
          const t = p / 0.5;
          r = lerp(255, 27, t);
          g = lerp(107, 36, t);
          b = lerp(107, 64, t);
        } else {
          const t = (p - 0.5) / 0.5;
          r = lerp(27, 0, t);
          g = lerp(36, 229, t);
          b = lerp(64, 255, t);
        }
        const k = (j * RES + i) * 4;
        out[k] = r;
        out[k + 1] = g;
        out[k + 2] = b;
        out[k + 3] = 150;
      }
    }
    // decision boundary cells: any neighbour crossing p = 0.5
    for (let j = 1; j < RES - 1; j++) {
      for (let i = 1; i < RES - 1; i++) {
        const p = probs[j * RES + i]!;
        const cross =
          (p - 0.5) * (probs[j * RES + i + 1]! - 0.5) < 0 ||
          (p - 0.5) * (probs[(j + 1) * RES + i]! - 0.5) < 0;
        if (cross) {
          const k = (j * RES + i) * 4;
          out[k] = 244;
          out[k + 1] = 241;
          out[k + 2] = 232;
          out[k + 3] = 235;
        }
      }
    }
    heatCtx.putImageData(img, 0, 0);
  }

  /* ------------------------------- drawing -------------------------------- */

  function draw() {
    c.clearRect(0, 0, W, H);
    c.fillStyle = C.bg;
    c.fillRect(0, 0, W, H);

    // header
    c.font = `700 14px ${FONT_MONO}`;
    c.fillStyle = C.paper;
    c.fillText(`DECISION BOUNDARY · ${state.dataset.toUpperCase()}`, 24, 28);
    c.font = `500 11px ${FONT_MONO}`;
    c.fillStyle = C.muted;
    c.fillText(`epoch ${state.epoch} / ${state.epochs} · loss ${state.loss.toFixed(3)} · accuracy ${(state.acc * 100).toFixed(1)}%`, 24, 46);
    // progress bar
    const barW = 150;
    c.fillStyle = 'rgba(244,241,232,0.1)';
    roundRect(c, W - 24 - barW, 18, barW, 6, 3);
    c.fill();
    c.fillStyle = state.done ? C.green : C.cyan;
    roundRect(c, W - 24 - barW, 18, Math.max(2, barW * (state.epoch / state.epochs)), 6, 3);
    c.fill();

    // plot frame
    computeHeat();
    const { x: ox, y: oy, size } = PLOT;
    c.save();
    c.beginPath();
    c.rect(ox, oy, size, size);
    c.clip();
    if (heat) {
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(heat, ox, oy, size, size);
    }
    c.restore();
    c.strokeStyle = 'rgba(0,229,255,0.45)';
    c.lineWidth = 1.5;
    c.strokeRect(ox + 0.5, oy + 0.5, size - 1, size - 1);

    // axis ticks
    c.font = `500 9px ${FONT_MONO}`;
    c.fillStyle = C.dim;
    c.fillText('-1', ox + 6, oy + size + 13);
    c.fillText('0', ox + size / 2 - 3, oy + size + 13);
    c.fillText('+1', ox + size - 18, oy + size + 13);

    // data points
    for (const pt of data) {
      const cx = px(pt.x);
      const cy = py(pt.y);
      c.beginPath();
      c.arc(cx, cy, 4.2, 0, Math.PI * 2);
      c.fillStyle = pt.label === 1 ? C.cyan : C.amber;
      c.fill();
      c.lineWidth = 1.4;
      c.strokeStyle = '#070c1a';
      c.stroke();
    }

    // probe
    const pr = mlp.forward(state.probe.x, state.probe.y);
    const qx = px(state.probe.x);
    const qy = py(state.probe.y);
    c.save();
    c.strokeStyle = C.paper;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(qx - 11, qy);
    c.lineTo(qx + 11, qy);
    c.moveTo(qx, qy - 11);
    c.lineTo(qx, qy + 11);
    c.stroke();
    c.beginPath();
    c.arc(qx, qy, 8, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = pr.output >= 0.5 ? C.cyan : C.coral;
    c.beginPath();
    c.arc(qx, qy, 3.5, 0, Math.PI * 2);
    c.fill();
    c.restore();

    /* --------------------------- network diagram --------------------------- */
    const nx0 = 452;
    const nx1 = 592;
    const nx2 = 712;
    const top = 78;
    const bottom = 300;
    const Hh = Math.max(1, state.hidden);
    const ys = (i: number, n: number) => top + ((i + 0.5) / n) * (bottom - top);
    const inY = [oy + size * 0.3, oy + size * 0.7];
    const outY = (top + bottom) / 2;

    c.font = `600 10px ${FONT_MONO}`;
    c.fillStyle = C.cyan;
    c.fillText('FORWARD PASS AT PROBE', nx0 - 14, 44);

    // edges: inputs → hidden
    for (let j = 0; j < Hh; j++) {
      const hy = ys(j, Hh);
      for (let i = 0; i < 2; i++) {
        const w = mlp.w1[j]![i]!;
        c.strokeStyle = w >= 0 ? C.cyan : C.coral;
        c.globalAlpha = clamp(0.12 + Math.abs(w) * 0.5, 0.1, 0.95);
        c.lineWidth = clamp(0.5 + Math.abs(w) * 1.6, 0.5, 4.5);
        line(c, nx0 + 14, inY[i]!, nx1 - 14, hy);
      }
    }
    // edges: hidden → output
    for (let j = 0; j < Hh; j++) {
      const w = mlp.w2[j]!;
      c.strokeStyle = w >= 0 ? C.cyan : C.coral;
      c.globalAlpha = clamp(0.12 + Math.abs(w) * 0.5, 0.1, 0.95);
      c.lineWidth = clamp(0.5 + Math.abs(w) * 1.6, 0.5, 4.5);
      line(c, nx1 + 14, ys(j, Hh), nx2 - 14, outY);
    }
    c.globalAlpha = 1;

    // nodes
    const node = (x: number, y: number, fill: string, alpha: number, label: string, sub?: string) => {
      c.beginPath();
      c.arc(x, y, 14, 0, Math.PI * 2);
      c.fillStyle = '#0d152b';
      c.fill();
      c.save();
      c.globalAlpha = alpha;
      c.fillStyle = fill;
      c.beginPath();
      c.arc(x, y, 11.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
      c.lineWidth = 2;
      c.strokeStyle = C.paper;
      c.beginPath();
      c.arc(x, y, 14, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = C.paper;
      c.font = `700 11px ${FONT_MONO}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, x, y + 0.5);
      c.textBaseline = 'alphabetic';
      c.textAlign = 'left';
      if (sub) {
        c.font = `500 9.5px ${FONT_MONO}`;
        c.fillStyle = C.muted;
        c.textAlign = 'center';
        c.fillText(sub, x, y + 27);
        c.textAlign = 'left';
      }
    };

    node(nx0, inY[0]!, C.paper, 0.25, 'x', state.probe.x.toFixed(2));
    node(nx0, inY[1]!, C.paper, 0.25, 'y', state.probe.y.toFixed(2));
    for (let j = 0; j < Hh; j++) {
      const h = pr.hidden[j]!;
      node(
        nx1,
        ys(j, Hh),
        h >= 0 ? C.cyan : C.coral,
        clamp(Math.abs(h), 0.06, 0.95),
        'h' + (j + 1),
        h.toFixed(2),
      );
    }
    node(nx2, outY, pr.output >= 0.5 ? C.cyan : C.coral, clamp(Math.abs(pr.output - 0.5) * 2, 0.05, 0.95), 'ŷ', `P(1)=${pr.output.toFixed(2)}`);

    // output probability bar
    const bx = nx0 - 14;
    const by = bottom + 66;
    const bw = 268;
    c.font = `500 10px ${FONT_MONO}`;
    c.fillStyle = C.muted;
    c.fillText('P(class 1)', bx, by - 8);
    c.fillStyle = 'rgba(244,241,232,0.1)';
    roundRect(c, bx, by, bw, 10, 5);
    c.fill();
    c.fillStyle = C.coral;
    roundRect(c, bx, by, bw * Math.min(pr.output, 0.5) * 2, 10, 5);
    c.fill();
    c.fillStyle = C.cyan;
    roundRect(c, bx + bw / 2, by, Math.max(0, (pr.output - 0.5) * 2) * bw, 10, 5);
    c.fill();
    c.strokeStyle = C.paper;
    c.lineWidth = 1.5;
    line(c, bx + bw / 2, by - 4, bx + bw / 2, by + 14);
    c.fillStyle = C.paper;
    c.textAlign = 'right';
    c.fillText(pr.output >= 0.5 ? 'predicts class 1' : 'predicts class 0', bx + bw, by + 26);
    c.textAlign = 'left';

    // footer hint
    c.font = `500 10px ${FONT_MONO}`;
    c.fillStyle = C.dim;
    c.textAlign = 'center';
    c.fillText('Click / drag the plot — or focus this canvas and use the arrow keys — to move the probe.', W / 2, H - 10);
    c.textAlign = 'left';

    // DOM readout
    readout.innerHTML =
      `<span>epoch <b>${state.epoch}/${state.epochs}</b></span>` +
      `<span>loss <b>${state.loss.toFixed(3)}</b></span>` +
      `<span>accuracy <b>${(state.acc * 100).toFixed(1)}%</b></span>` +
      `<span>probe <b>(${state.probe.x.toFixed(2)}, ${state.probe.y.toFixed(2)})</b> → P(class 1) <b>${pr.output.toFixed(3)}</b></span>` +
      (state.done ? `<span class="ok">training complete</span>` : `<span class="warn">training…</span>`);
  }

  /* -------------------------------- loop ---------------------------------- */

  let raf = 0;
  let alive = true;
  const frame = () => {
    if (!alive) return;
    let steps = 0;
    const perFrame = Math.max(1, Math.ceil(state.epochs / 90));
    while (state.epoch < state.epochs && steps < perFrame) {
      state.loss = mlp.trainEpoch(data, state.lr);
      state.epoch++;
      steps++;
    }
    if (state.epoch % 10 < steps) state.acc = mlp.accuracy(data);
    if (state.epoch >= state.epochs) {
      state.acc = mlp.accuracy(data);
      state.done = true;
    }
    draw();
    if (!state.done) raf = requestAnimationFrame(frame);
  };

  const kick = () => {
    cancelAnimationFrame(raf);
    if (ctx.reducedMotion) {
      if (!state.done) finishTraining();
      draw();
    } else if (state.done) {
      draw();
    } else {
      raf = requestAnimationFrame(frame);
    }
  };

  function syncPressed() {
    for (const d of datasets) dataBtns[d.id].setAttribute('aria-pressed', String(d.id === state.dataset));
  }

  /* ------------------------------ controls -------------------------------- */

  for (const d of datasets) {
    dataBtns[d.id].addEventListener('click', () => {
      state.dataset = d.id;
      syncPressed();
      restart();
      kick();
    });
  }
  trainBtn.addEventListener('click', () => {
    state.seed = (state.seed * 7 + 13) % 9973;
    restart();
    kick();
  });

  /* --------------------------- pointer / keyboard ------------------------- */

  const toDomain = (ev: PointerEvent) => {
    const pos = pointerPos(canvas, ev, W, H);
    return {
      x: clamp(((pos.x - PLOT.x) / PLOT.size) * 2 * DOMAIN - DOMAIN, -1.25, 1.25),
      y: clamp(DOMAIN - ((pos.y - PLOT.y) / PLOT.size) * 2 * DOMAIN, -1.25, 1.25),
      inside:
        pos.x >= PLOT.x && pos.x <= PLOT.x + PLOT.size && pos.y >= PLOT.y && pos.y <= PLOT.y + PLOT.size,
    };
  };
  const onDown = (ev: PointerEvent) => {
    const p = toDomain(ev);
    if (!p.inside) return;
    state.dragging = true;
    canvas.setPointerCapture(ev.pointerId);
    state.probe = { x: p.x, y: p.y };
    draw();
    ev.preventDefault();
  };
  const onMove = (ev: PointerEvent) => {
    if (!state.dragging) return;
    const p = toDomain(ev);
    state.probe = { x: p.x, y: p.y };
    draw();
  };
  const onUp = (ev: PointerEvent) => {
    state.dragging = false;
    try {
      canvas.releasePointerCapture(ev.pointerId);
    } catch {
      /* noop */
    }
  };
  const onKey = (ev: KeyboardEvent) => {
    const step = ev.shiftKey ? 0.15 : 0.05;
    let dx = 0;
    let dy = 0;
    if (ev.key === 'ArrowLeft') dx = -step;
    else if (ev.key === 'ArrowRight') dx = step;
    else if (ev.key === 'ArrowUp') dy = step;
    else if (ev.key === 'ArrowDown') dy = -step;
    else return;
    ev.preventDefault();
    state.probe = {
      x: clamp(state.probe.x + dx, -1.25, 1.25),
      y: clamp(state.probe.y + dy, -1.25, 1.25),
    };
    draw();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('keydown', onKey);

  syncPressed();
  restart();
  kick();

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('keydown', onKey);
    heat = null;
    heatCtx = null;
  };
}
