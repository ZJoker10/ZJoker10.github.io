import {
  C,
  FONT_MONO,
  drawGrid,
  el,
  fitCanvas,
  makeCanvas,
  roundRect,
  type ToolCleanup,
  type ToolContext,
} from './canvas';

const W = 760;
const H = 440;
const WHU_SIZE = 384;
const LOVE_W = 320;
const LOVE_H = 290;

type Seg = 'whu' | 'loveda';
type WhuMode = 'blend' | 'errors' | 'split';
type LoveMode = 'pred' | 'gt' | 'agreement';

interface Tile {
  key: string;
  label: string;
  input: HTMLImageElement;
  gt: HTMLImageElement;
  pred: HTMLImageElement;
  /** RGBA pixels of the prediction / probability panel. */
  predPixels: ImageData;
  /** Per-pixel ground-truth class (1 = positive class). */
  gtMask: Uint8Array;
}

interface LoveTile extends Tile {
  gtPixels: ImageData;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

function pixelsOf(img: HTMLImageElement, w: number, h: number): ImageData {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

function overlayCanvas(w: number, h: number): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  return { cv, ctx };
}

function isWhuBuilding(r: number, g: number, b: number): boolean {
  return r > 110 && g > 90 && r > b + 30;
}

function isLoveWater(r: number, _g: number, b: number): boolean {
  return b > 110 && b - r > 40;
}

export default function mountSegmentation(root: HTMLElement, _ctx: ToolContext): ToolCleanup {
  let alive = true;
  const cleanups: (() => void)[] = [];
  root.innerHTML = '';

  const shell = el('div', 'tool-shell');
  const head = el('div', 'tool-head');
  head.append(el('strong', undefined, 'Segmentation Viewer'), el('span', undefined, 'Real model outputs'));
  const stage = el('div', 'tool-stage');
  shell.append(head, stage);

  const { canvas, ctx: c } = makeCanvas(
    stage,
    W,
    H,
    'Segmentation viewer. Compare aerial imagery with model prediction and ground truth.',
  );
  fitCanvas(canvas, c, W, H);
  const loading = el('div', 'tool-loading', 'Loading model outputs…');
  stage.appendChild(loading);
  canvas.style.display = 'none';

  const controls = el('div', 'tool-controls');
  const readout = el('div', 'tool-readout');
  readout.setAttribute('aria-live', 'polite');

  /* dataset tabs */
  const datasetRow = el('div', 'seg');
  datasetRow.setAttribute('role', 'group');
  datasetRow.setAttribute('aria-label', 'Dataset');
  const whuTab = el('button', undefined, 'WHU · buildings');
  const loveTab = el('button', undefined, 'LoveDA · two-head');
  for (const b of [whuTab, loveTab]) {
    b.type = 'button';
    datasetRow.appendChild(b);
  }
  controls.appendChild(datasetRow);

  /* WHU controls */
  const whuBox = el('div', 'tool-controls');
  whuBox.style.padding = '0';
  whuBox.style.borderTop = '0';
  const thresholdRow = el('label', 'tool-row');
  thresholdRow.append(el('span', undefined, 'Threshold'));
  const thresholdInput = el('input');
  thresholdInput.type = 'range';
  thresholdInput.min = '0.05';
  thresholdInput.max = '0.95';
  thresholdInput.step = '0.01';
  thresholdInput.value = '0.5';
  const thresholdOut = el('output', undefined, '0.50');
  thresholdRow.append(thresholdInput, thresholdOut);
  const modeRow = el('div', 'tool-btns');
  modeRow.setAttribute('role', 'group');
  modeRow.setAttribute('aria-label', 'Overlay mode');
  const modeBtns: Record<WhuMode, HTMLButtonElement> = {
    blend: el('button', 'tool-btn', 'Blend mask'),
    errors: el('button', 'tool-btn', 'Error map'),
    split: el('button', 'tool-btn', 'Split view'),
  };
  for (const b of Object.values(modeBtns)) {
    b.type = 'button';
    modeRow.appendChild(b);
  }
  whuBox.append(thresholdRow, modeRow);
  controls.appendChild(whuBox);

  /* LoveDA controls */
  const loveBox = el('div', 'tool-controls');
  loveBox.style.padding = '0';
  loveBox.style.borderTop = '0';
  const tileRow = el('div', 'seg');
  tileRow.setAttribute('role', 'group');
  tileRow.setAttribute('aria-label', 'Tile');
  const tileBtns: HTMLButtonElement[] = ['Tile 1', 'Tile 2', 'Tile 3'].map((t) => {
    const b = el('button', undefined, t);
    b.type = 'button';
    tileRow.appendChild(b);
    return b;
  });
  const loveModeRow = el('div', 'seg');
  loveModeRow.setAttribute('role', 'group');
  loveModeRow.setAttribute('aria-label', 'Right panel');
  const loveModeBtns: Record<LoveMode, HTMLButtonElement> = {
    pred: el('button', undefined, 'Prediction'),
    gt: el('button', undefined, 'Ground truth'),
    agreement: el('button', undefined, 'Agreement'),
  };
  for (const b of Object.values(loveModeBtns)) {
    b.type = 'button';
    loveModeRow.appendChild(b);
  }
  const loveHint = el('div', 'tool-legend');
  loveHint.innerHTML =
    `<span><i style="background:#2878e8"></i>Water class</span>` +
    `<span><i style="background:#383838;border:1px solid #667"></i>Other classes</span>` +
    `<span>Agreement: <i style="background:${C.green}"></i>match <i style="background:${C.coral}"></i>mismatch</span>`;
  loveBox.append(tileRow, loveModeRow);
  const whuHint = el('div', 'tool-legend');
  whuHint.innerHTML =
    `<span><i style="background:${C.cyan}"></i>Predicted building</span>` +
    `<span><i style="background:${C.green}"></i>True positive</span>` +
    `<span><i style="background:${C.coral}"></i>False positive</span>` +
    `<span><i style="background:${C.amber}"></i>Missed building</span>`;
  controls.append(whuHint, loveHint, readout);
  shell.append(controls);
  root.appendChild(shell);

  const state = {
    dataset: 'whu' as Seg,
    threshold: 0.5,
    whuMode: 'blend' as WhuMode,
    loveTile: 0,
    loveMode: 'pred' as LoveMode,
  };

  let whu: Tile | null = null;
  let loveda: LoveTile[] = [];
  const whuOverlay = overlayCanvas(WHU_SIZE, WHU_SIZE);
  const loveOverlay = overlayCanvas(LOVE_W, LOVE_H);
  let whuHist = new Float64Array(24);

  /* ---------------------------- metrics --------------------------------- */

  interface WhuMetrics {
    tp: number;
    fp: number;
    fn: number;
    tn: number;
    iou: number;
    precision: number;
    recall: number;
  }

  function whuMetrics(tile: Tile, threshold: number): WhuMetrics {
    const { predPixels, gtMask } = tile;
    const d = predPixels.data;
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;
    const hist = new Float64Array(24);
    const n = WHU_SIZE * WHU_SIZE;
    for (let i = 0; i < n; i++) {
      const p = d[i * 4]! / 255;
      hist[Math.min(23, Math.floor(p * 24))]! += 1;
      const pred = p >= threshold;
      const gt = gtMask[i] === 1;
      if (pred && gt) tp++;
      else if (pred && !gt) fp++;
      else if (!pred && gt) fn++;
      else tn++;
    }
    whuHist = hist;
    return {
      tp,
      fp,
      fn,
      tn,
      iou: tp + fp + fn > 0 ? tp / (tp + fp + fn) : 0,
      precision: tp + fp > 0 ? tp / (tp + fp) : 0,
      recall: tp + fn > 0 ? tp / (tp + fn) : 0,
    };
  }


  function paintWhuOverlay(tile: Tile, threshold: number, mode: WhuMode) {
    const { cv, ctx: o } = whuOverlay;
    const img = o.createImageData(WHU_SIZE, WHU_SIZE);
    const out = img.data;
    const pd = tile.predPixels.data;
    const n = WHU_SIZE * WHU_SIZE;
    for (let i = 0; i < n; i++) {
      const p = pd[i * 4]! / 255;
      const gt = tile.gtMask[i] === 1;
      const pred = p >= threshold;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (mode === 'errors') {
        if (pred && gt) {
          r = 95; g = 240; b = 168; a = 0.62;
        } else if (pred && !gt) {
          r = 255; g = 107; b = 107; a = 0.8;
        } else if (!pred && gt) {
          r = 255; g = 217; b = 61; a = 0.85;
        }
      } else {
        if (pred) {
          r = 0; g = 229; b = 255;
          a = 0.3 + 0.35 * Math.min(1, (p - threshold) / Math.max(1 - threshold, 1e-3));
        }
      }
      const k = i * 4;
      out[k] = r;
      out[k + 1] = g;
      out[k + 2] = b;
      out[k + 3] = Math.round(a * 255);
    }
    o.putImageData(img, 0, 0);
    void cv;
  }

  /* ----------------------------- drawing -------------------------------- */

  function drawWhu() {
    const tile = whu;
    if (!tile) return;
    const m = whuMetrics(tile, state.threshold);
    paintWhuOverlay(tile, state.threshold, state.whuMode);

    c.fillStyle = C.bg;
    c.fillRect(0, 0, W, H);
    drawGrid(c, W, H, 32, 0, 0);

    const x = 16;
    const y = 20;
    const size = 400;
    c.save();
    c.beginPath();
    c.rect(x, y, size, size);
    c.clip();
    c.drawImage(tile.input, x, y, size, size);
    if (state.whuMode === 'split') {
      c.beginPath();
      c.rect(x + size / 2, y, size / 2, size);
      c.clip();
      c.drawImage(whuOverlay.cv, x, y, size, size);
    } else {
      c.drawImage(whuOverlay.cv, x, y, size, size);
    }
    c.restore();
    c.strokeStyle = 'rgba(0,229,255,0.5)';
    c.lineWidth = 1.5;
    c.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    if (state.whuMode === 'split') {
      c.strokeStyle = C.amber;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x + size / 2, y);
      c.lineTo(x + size / 2, y + size);
      c.stroke();
    }
    c.font = `600 11px ${FONT_MONO}`;
    c.fillStyle = C.muted;
    c.fillText('WHU test tile · 512 px, shown at 384 px', x, y + size + 18);

    /* right column: histogram + summary */
    const rx = 446;
    const rw = 296;
    c.font = `600 12px ${FONT_MONO}`;
    c.fillStyle = C.cyan;
    c.fillText('PIXEL PROBABILITY HISTOGRAM', rx, y + 14);
    const hx = rx;
    const hy = y + 34;
    const hh = 180;
    const hw = rw;
    const maxBin = whuHist.reduce((a, b) => Math.max(a, b), 1);
    for (let i = 0; i < 24; i++) {
      const bh = (whuHist[i]! / maxBin) * hh;
      const bx = hx + (i / 24) * hw;
      const bw = hw / 24 - 2;
      const above = (i + 0.5) / 24 >= state.threshold;
      c.fillStyle = above ? C.cyan : 'rgba(142,162,198,0.45)';
      c.fillRect(bx, hy + hh - bh, bw, bh);
    }
    c.strokeStyle = 'rgba(0,229,255,0.25)';
    c.lineWidth = 1;
    c.strokeRect(hx + 0.5, hy + 0.5, hw, hh);
    const tx = hx + state.threshold * hw;
    c.strokeStyle = C.amber;
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(tx, hy - 4);
    c.lineTo(tx, hy + hh + 4);
    c.stroke();
    c.fillStyle = C.amber;
    c.font = `600 11px ${FONT_MONO}`;
    c.fillText(`threshold ${state.threshold.toFixed(2)}`, Math.min(tx + 6, rx + rw - 118), hy - 8);
    c.fillStyle = C.muted;
    c.fillText('0', hx, hy + hh + 16);
    c.fillText('0.5', hx + hw / 2 - 10, hy + hh + 16);
    c.fillText('1', hx + hw - 8, hy + hh + 16);

    // metric bars
    const bars: [string, number, string][] = [
      ['IoU', m.iou, C.cyan],
      ['Precision', m.precision, C.green],
      ['Recall', m.recall, C.amber],
    ];
    let by = hy + hh + 46;
    for (const [label, value, color] of bars) {
      c.fillStyle = C.muted;
      c.font = `500 11px ${FONT_MONO}`;
      c.fillText(label, rx, by);
      c.fillStyle = 'rgba(244,241,232,0.1)';
      roundRect(c, rx + 92, by - 9, rw - 92 - 46, 9, 5);
      c.fill();
      c.fillStyle = color;
      roundRect(c, rx + 92, by - 9, Math.max(2, (rw - 92 - 46) * value), 9, 5);
      c.fill();
      c.fillStyle = C.paper;
      c.fillText(value.toFixed(3), rx + rw - 40, by);
      by += 26;
    }
    c.fillStyle = C.muted;
    c.font = `500 10.5px ${FONT_MONO}`;
    c.fillText('Tile metrics computed live; full WHU', rx, by + 8);
    c.fillText('test split in repo: 0.8841 IoU.', rx, by + 23);

    readout.innerHTML =
      `<span>tile IoU <b>${m.iou.toFixed(4)}</b></span>` +
      `<span>precision <b>${m.precision.toFixed(4)}</b></span>` +
      `<span>recall <b>${m.recall.toFixed(4)}</b></span>` +
      `<span>TP <b>${m.tp}</b> · FP <b>${m.fp}</b> · FN <b>${m.fn}</b></span>`;
  }

  function drawLove() {
    const tile = loveda[state.loveTile];
    if (!tile) return;
    c.fillStyle = C.bg;
    c.fillRect(0, 0, W, H);
    drawGrid(c, W, H, 32, 0, 0);

    const dispW = 300;
    const dispH = Math.round((dispW * LOVE_H) / LOVE_W); // 272
    const y = 82;
    const leftX = 36;
    const rightX = W - 36 - dispW;

    c.font = `600 11px ${FONT_MONO}`;
    c.fillStyle = C.cyan;
    c.fillText(`LOVEDA ${tile.label.toUpperCase()} · INPUT`, leftX, y - 10);
    c.fillStyle = C.amber;
    const rightLabel =
      state.loveMode === 'pred'
        ? 'TWO-HEAD PREDICTION (BUILDINGS + WATER)'
        : state.loveMode === 'gt'
          ? 'GROUND TRUTH'
          : 'AGREEMENT — PREDICTION VS GROUND TRUTH';
    c.fillText(rightLabel, rightX, y - 10);

    for (const [img, dx] of [
      [tile.input, leftX],
      [state.loveMode === 'gt' ? tile.gt : tile.pred, rightX],
    ] as [HTMLImageElement, number][]) {
      c.save();
      c.beginPath();
      c.rect(dx, y, dispW, dispH);
      c.clip();
      c.drawImage(img, dx, y, dispW, dispH);
      c.restore();
      c.strokeStyle = 'rgba(0,229,255,0.4)';
      c.lineWidth = 1.5;
      c.strokeRect(dx + 0.5, y + 0.5, dispW - 1, dispH - 1);
    }

    let agreement: number;
    if (state.loveMode === 'agreement') {
      const { ctx: o } = loveOverlay;
      const img = o.createImageData(LOVE_W, LOVE_H);
      const out = img.data;
      const gd = tile.gtPixels.data;
      const pd = tile.predPixels.data;
      let same = 0;
      const n = LOVE_W * LOVE_H;
      for (let i = 0; i < n; i++) {
        const k = i * 4;
        const gtW = isLoveWater(gd[k]!, gd[k + 1]!, gd[k + 2]!);
        const prW = isLoveWater(pd[k]!, pd[k + 1]!, pd[k + 2]!);
        const ok = gtW === prW;
        if (ok) same++;
        out[k] = ok ? 95 : 255;
        out[k + 1] = ok ? 240 : 107;
        out[k + 2] = ok ? 168 : 107;
        out[k + 3] = Math.round((ok ? 0.35 : 0.7) * 255);
      }
      agreement = same / n;
      o.putImageData(img, 0, 0);
      c.drawImage(loveOverlay.cv, rightX, y, dispW, dispH);
    } else {
      const gd = tile.gtPixels.data;
      const pd = tile.predPixels.data;
      const n = LOVE_W * LOVE_H;
      let same = 0;
      for (let i = 0; i < n; i++) {
        const k = i * 4;
        if (isLoveWater(gd[k]!, gd[k + 1]!, gd[k + 2]!) === isLoveWater(pd[k]!, pd[k + 1]!, pd[k + 2]!)) same++;
      }
      agreement = same / n;
    }

    // water share bars
    const waterShare = (d: Uint8ClampedArray) => {
      let w = 0;
      const n = LOVE_W * LOVE_H;
      for (let i = 0; i < n; i++) if (isLoveWater(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!)) w++;
      return w / n;
    };
    const gtWater = waterShare(tile.gtPixels.data);
    const prWater = waterShare(tile.predPixels.data);

    const ly = y + dispH + 22;
    c.font = `500 11px ${FONT_MONO}`;
    c.fillStyle = C.muted;
    c.fillText(`water pixels — ground truth ${(gtWater * 100).toFixed(1)}%`, leftX, ly);
    c.fillStyle = 'rgba(244,241,232,0.1)';
    roundRect(c, leftX, ly + 8, dispW, 8, 4);
    c.fill();
    c.fillStyle = '#3d8bff';
    roundRect(c, leftX, ly + 8, Math.max(2, dispW * gtWater), 8, 4);
    c.fill();

    c.fillStyle = C.muted;
    c.fillText(`water pixels — prediction ${(prWater * 100).toFixed(1)}%`, rightX, ly);
    c.fillStyle = 'rgba(244,241,232,0.1)';
    roundRect(c, rightX, ly + 8, dispW, 8, 4);
    c.fill();
    c.fillStyle = C.cyan;
    roundRect(c, rightX, ly + 8, Math.max(2, dispW * prWater), 8, 4);
    c.fill();
    c.strokeStyle = 'rgba(244,241,232,0.5)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(rightX + dispW * gtWater, ly + 4);
    c.lineTo(rightX + dispW * gtWater, ly + 20);
    c.stroke();

    c.fillStyle = C.muted;
    c.font = `500 10.5px ${FONT_MONO}`;
    c.fillText('Figure panels from remote-sensing-segmentation (LoveDA, phase 5).', leftX, H - 12);
    c.fillText(`Per-pixel class agreement on this tile: ${(agreement * 100).toFixed(1)}%`, rightX, H - 12);

    readout.innerHTML =
      `<span>class agreement <b>${(agreement * 100).toFixed(2)}%</b></span>` +
      `<span>water share GT <b>${(gtWater * 100).toFixed(1)}%</b> · pred <b>${(prWater * 100).toFixed(1)}%</b></span>` +
      `<span>repo: 0.7064 water IoU on LoveDA</span>`;
  }

  function draw() {
    if (!alive) return;
    if (state.dataset === 'whu') drawWhu();
    else drawLove();
  }

  /* ------------------------------ wiring -------------------------------- */

  function syncControls() {
    const whuOn = state.dataset === 'whu';
    whuBox.hidden = !whuOn;
    whuHint.hidden = !whuOn;
    loveBox.hidden = whuOn;
    loveHint.hidden = whuOn;
    whuTab.setAttribute('aria-pressed', String(whuOn));
    loveTab.setAttribute('aria-pressed', String(!whuOn));
    for (const [k, b] of Object.entries(modeBtns)) b.setAttribute('aria-pressed', String(k === state.whuMode));
    for (const [k, b] of Object.entries(loveModeBtns)) b.setAttribute('aria-pressed', String(k === state.loveMode));
    tileBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.loveTile)));
  }

  const on = <K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K,
    handler: (ev: HTMLElementEventMap[K]) => void,
  ) => {
    target.addEventListener(type, handler as EventListener);
    cleanups.push(() => target.removeEventListener(type, handler as EventListener));
  };

  on(whuTab, 'click', () => {
    state.dataset = 'whu';
    syncControls();
    draw();
  });
  on(loveTab, 'click', () => {
    state.dataset = 'loveda';
    syncControls();
    draw();
  });
  on(thresholdInput, 'input', () => {
    state.threshold = Number(thresholdInput.value);
    thresholdOut.textContent = state.threshold.toFixed(2);
    draw();
  });
  for (const [k, b] of Object.entries(modeBtns)) {
    on(b, 'click', () => {
      state.whuMode = k as WhuMode;
      syncControls();
      draw();
    });
  }
  for (const [k, b] of Object.entries(loveModeBtns)) {
    on(b, 'click', () => {
      state.loveMode = k as LoveMode;
      syncControls();
      draw();
    });
  }
  tileBtns.forEach((b, i) => {
    on(b, 'click', () => {
      state.loveTile = i;
      syncControls();
      draw();
    });
  });

  const whuGtImg = loadImage('/demo/whu-gt.webp');
  const whuPredImg = loadImage('/demo/whu-prob.webp');
  const whuInImg = loadImage('/demo/whu-input.webp');
  const loveFiles: [string, string][] = [
    ['Tile 1 · river', '1'],
    ['Tile 2', '2'],
    ['Tile 3', '3'],
  ];
  const loveLoads = loveFiles.map(async ([label, k]) => {
    const [input, gt, pred] = await Promise.all([
      loadImage(`/demo/loveda-${k}-input.webp`),
      loadImage(`/demo/loveda-${k}-gt.webp`),
      loadImage(`/demo/loveda-${k}-pred.webp`),
    ]);
    return { label, k, input, gt, pred };
  });

  (async () => {
    try {
      const [gi, pi, ii, love] = await Promise.all([whuGtImg, whuPredImg, whuInImg, Promise.all(loveLoads)]);
      if (!alive) return;
      const gtPixels = pixelsOf(gi, WHU_SIZE, WHU_SIZE);
      const gtMask = new Uint8Array(WHU_SIZE * WHU_SIZE);
      for (let i = 0; i < gtMask.length; i++) {
        gtMask[i] = isWhuBuilding(gtPixels.data[i * 4]!, gtPixels.data[i * 4 + 1]!, gtPixels.data[i * 4 + 2]!) ? 1 : 0;
      }
      whu = {
        key: 'whu',
        label: 'WHU buildings',
        input: ii,
        gt: gi,
        pred: pi,
        predPixels: pixelsOf(pi, WHU_SIZE, WHU_SIZE),
        gtMask,
      };
      loveda = love.map((t) => {
        const gtPixels = pixelsOf(t.gt, LOVE_W, LOVE_H);
        const pd = pixelsOf(t.pred, LOVE_W, LOVE_H);
        const gm = new Uint8Array(LOVE_W * LOVE_H);
        for (let i = 0; i < gm.length; i++) {
          gm[i] = isLoveWater(gtPixels.data[i * 4]!, gtPixels.data[i * 4 + 1]!, gtPixels.data[i * 4 + 2]!) ? 1 : 0;
        }
        return {
          key: t.k,
          label: t.label,
          input: t.input,
          gt: t.gt,
          pred: t.pred,
          predPixels: pd,
          gtPixels: gtPixels,
          gtMask: gm,
        };
      });
      whuOverlay.cv.width = WHU_SIZE;
      whuOverlay.cv.height = WHU_SIZE;
      loading.remove();
      canvas.style.display = '';
      syncControls();
      draw();
    } catch {
      if (!alive) return;
      loading.textContent = 'Could not load demo tiles. Check your connection and reopen the tool.';
      loading.classList.add('tool-fallback');
    }
  })();

  syncControls();

  return () => {
    alive = false;
    for (const fn of cleanups) fn();
    whu = null;
    loveda = [];
  };
}
