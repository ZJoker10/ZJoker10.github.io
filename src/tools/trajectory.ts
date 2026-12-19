import {
  DEFAULT_PARAMS,
  PLANNER_LABELS,
  planProfile,
  sampleProfile,
  type PlannerParams,
  type PlannerType,
  type Profile,
  type Sample,
} from '../lib/profiles';
import { C, FONT_MONO, el, fitCanvas, makeCanvas, makeRange, type ToolCleanup, type ToolContext } from './canvas';

const W = 760;
const H = 520;
const ORDER: PlannerType[] = ['trapezoidal', 'cubic', 'quintic', 's_curve', 'multi_segment'];

interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export default function mountTrajectory(root: HTMLElement, ctx: ToolContext): ToolCleanup {
  root.innerHTML = '';
  const shell = el('div', 'tool-shell');
  const head = el('div', 'tool-head');
  head.append(el('strong', undefined, 'Trajectory Profile Playground'), el('span', undefined, 'Five motion planners'));
  const stage = el('div', 'tool-stage');
  shell.append(head, stage);
  const { canvas, ctx: c } = makeCanvas(
    stage,
    W,
    H,
    'Plots of position, velocity, acceleration and jerk over time for the selected motion planner.',
  );
  fitCanvas(canvas, c, W, H);

  const controls = el('div', 'tool-controls');
  const plannerRow = el('div', 'seg');
  plannerRow.setAttribute('role', 'group');
  plannerRow.setAttribute('aria-label', 'Planner');
  const plannerBtns = {} as Record<PlannerType, HTMLButtonElement>;
  for (const t of ORDER) {
    const b = el('button', undefined, PLANNER_LABELS[t]);
    b.type = 'button';
    plannerRow.appendChild(b);
    plannerBtns[t] = b;
  }

  const params: PlannerParams = { ...DEFAULT_PARAMS, waypoints: [0.3, 0.62, 1] };
  const state = {
    type: 's_curve' as PlannerType,
    playT: 0,
  };

  const rT = makeRange({
    label: 'Duration T (s)',
    min: 0.5,
    max: 6,
    step: 0.05,
    value: params.T,
    format: (v) => `${v.toFixed(2)} s`,
    onInput: (v) => {
      params.T = v;
      recompute();
    },
  });
  const rV = makeRange({
    label: 'Max velocity',
    min: 0.1,
    max: 2,
    step: 0.05,
    value: params.vMax,
    format: (v) => `${v.toFixed(2)} /s`,
    onInput: (v) => {
      params.vMax = v;
      recompute();
    },
  });
  const rA = makeRange({
    label: 'Max acceleration',
    min: 0.2,
    max: 5,
    step: 0.1,
    value: params.aMax,
    format: (v) => `${v.toFixed(2)} /s²`,
    onInput: (v) => {
      params.aMax = v;
      recompute();
    },
  });
  const rJ = makeRange({
    label: 'Max jerk',
    min: 0.5,
    max: 30,
    step: 0.5,
    value: params.jMax,
    format: (v) => `${v.toFixed(1)} /s³`,
    onInput: (v) => {
      params.jMax = v;
      recompute();
    },
  });

  const readout = el('div', 'tool-readout');
  readout.setAttribute('aria-live', 'polite');
  const legend = el('div', 'tool-legend');
  legend.innerHTML =
    `<span><i style="background:${C.paper}"></i>position</span>` +
    `<span><i style="background:${C.cyan}"></i>velocity</span>` +
    `<span><i style="background:${C.coral}"></i>acceleration</span>` +
    `<span><i style="background:${C.amber}"></i>jerk</span>`;
  const resetBtn = el('button', 'tool-btn', 'Reset parameters');
  resetBtn.type = 'button';
  const resetRow = el('div', 'tool-btns');
  resetRow.appendChild(resetBtn);
  const paramRows = [rT.row, rV.row, rA.row, rJ.row, readout, legend, resetRow];
  controls.append(plannerRow, ...paramRows);
  shell.appendChild(controls);
  root.appendChild(shell);

  let profile: Profile;
  let samples: Sample[] = [];
  const peaks = { v: 0, a: 0, j: 0 };

  function recompute() {
    profile = planProfile(state.type, params);
    samples = sampleProfile(profile, 280);
    peaks.v = 0;
    peaks.a = 0;
    peaks.j = 0;
    for (const s of samples) {
      peaks.v = Math.max(peaks.v, Math.abs(s.v));
      peaks.a = Math.max(peaks.a, Math.abs(s.a));
      peaks.j = Math.max(peaks.j, Math.abs(s.j));
    }
    state.playT = 0;
    syncControls();
    updateReadout();
    if (ctx.reducedMotion) draw();
  }

  function usesV() {
    return state.type === 'trapezoidal' || state.type === 's_curve';
  }
  function usesA() {
    return state.type === 'trapezoidal' || state.type === 's_curve';
  }
  function usesJ() {
    return state.type === 's_curve';
  }

  function syncControls() {
    for (const t of ORDER) plannerBtns[t].setAttribute('aria-pressed', String(t === state.type));
    rT.row.hidden = !(state.type === 'cubic' || state.type === 'quintic');
    rV.row.hidden = !usesV();
    rA.row.hidden = !usesA();
    rJ.row.hidden = !usesJ();
  }

  function updateReadout() {
    const eps = 0.005;
    const parts: string[] = [`<span>T <b>${profile.duration.toFixed(2)} s</b></span>`];
    if (usesV()) {
      const ok = peaks.v <= params.vMax * (1 + eps);
      parts.push(`<span>peak v <b>${peaks.v.toFixed(2)}</b> / limit ${params.vMax.toFixed(2)} <span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</span></span>`);
    }
    if (usesA()) {
      const ok = peaks.a <= params.aMax * (1 + eps);
      parts.push(`<span>peak a <b>${peaks.a.toFixed(2)}</b> / limit ${params.aMax.toFixed(2)} <span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</span></span>`);
    }
    if (usesJ()) {
      const ok = peaks.j <= params.jMax * (1 + eps);
      parts.push(`<span>peak j <b>${peaks.j.toFixed(2)}</b> / limit ${params.jMax.toFixed(1)} <span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</span></span>`);
    }
    if (state.type === 'multi_segment') {
      parts.push(`<span>waypoints <b>0 → ${(params.waypoints ?? []).join(' → ')}</b></span>`);
    }
    readout.innerHTML = parts.join('');
    canvas.setAttribute(
      'aria-label',
      `${PLANNER_LABELS[state.type]} motion profile over ${profile.duration.toFixed(2)} seconds. Peak velocity ${peaks.v.toFixed(2)}, peak acceleration ${peaks.a.toFixed(2)}, peak jerk ${peaks.j.toFixed(2)}.`,
    );
  }

  /* ------------------------------ drawing -------------------------------- */

  const panels: { key: 'p' | 'v' | 'a' | 'j'; title: string; unit: string; color: string; rect: PanelRect }[] = [
    { key: 'p', title: 'Position', unit: 'm', color: C.paper, rect: { x: 46, y: 58, w: 320, h: 180 } },
    { key: 'v', title: 'Velocity', unit: 'm/s', color: C.cyan, rect: { x: 424, y: 58, w: 300, h: 180 } },
    { key: 'a', title: 'Acceleration', unit: 'm/s²', color: C.coral, rect: { x: 46, y: 294, w: 320, h: 180 } },
    { key: 'j', title: 'Jerk', unit: 'm/s³', color: C.amber, rect: { x: 424, y: 294, w: 300, h: 180 } },
  ];

  function axisRange(key: 'p' | 'v' | 'a' | 'j'): { lo: number; hi: number; limit: number | null } {
    if (key === 'p') return { lo: 0, hi: 1, limit: null };
    if (key === 'v') {
      const lim = usesV() ? params.vMax : null;
      return { lo: 0, hi: Math.max(lim ?? 0, profile.chartMax.v) * 1.18, limit: lim };
    }
    if (key === 'a') {
      const lim = usesA() ? params.aMax : null;
      const m = Math.max(lim ?? 0, profile.chartMax.a) * 1.18;
      return { lo: -m, hi: m, limit: lim };
    }
    const lim = usesJ() ? params.jMax : null;
    const m = Math.max(lim ?? 0, profile.chartMax.j) * 1.18;
    return { lo: -m, hi: m, limit: lim };
  }

  function fmtTick(v: number): string {
    const a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 10) return v.toFixed(0);
    if (a >= 1) return v.toFixed(1);
    if (a >= 0.01) return v.toFixed(2);
    return v.toExponential(0);
  }

  function draw() {
    c.clearRect(0, 0, W, H);
    c.fillStyle = C.bg;
    c.fillRect(0, 0, W, H);

    // header
    c.font = `700 15px ${FONT_MONO}`;
    c.fillStyle = C.paper;
    c.fillText(`${PLANNER_LABELS[state.type].toUpperCase()} PROFILE`, 24, 28);
    c.font = `500 11px ${FONT_MONO}`;
    c.fillStyle = C.muted;
    c.fillText(`0 → 1 move · duration ${profile.duration.toFixed(2)} s`, 24, 46);
    c.textAlign = 'right';
    c.fillStyle = C.cyan;
    c.fillText(`t = ${state.playT.toFixed(2)} s`, W - 24, 28);
    c.textAlign = 'left';

    for (const pan of panels) {
      const { x, y, w, h } = pan.rect;
      const { lo, hi, limit } = axisRange(pan.key);
      // panel background
      c.fillStyle = C.panel;
      c.fillRect(x, y, w, h);
      c.strokeStyle = 'rgba(0,229,255,0.25)';
      c.lineWidth = 1;
      c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

      // title
      c.font = `600 11px ${FONT_MONO}`;
      c.fillStyle = pan.color;
      c.fillText(`${pan.title.toUpperCase()}`, x + 8, y - 9);
      const titleW = c.measureText(pan.title.toUpperCase()).width;
      c.fillStyle = C.dim;
      c.fillText(`[${pan.unit}]`, x + 14 + titleW, y - 9);

      const toX = (t: number) => x + (t / profile.duration) * w;
      const toY = (val: number) => y + h - ((val - lo) / (hi - lo)) * h;

      // horizontal grid (quarter lines)
      c.strokeStyle = 'rgba(0,229,255,0.09)';
      c.beginPath();
      for (let i = 1; i < 4; i++) {
        const gy = Math.round(y + (h * i) / 4) + 0.5;
        c.moveTo(x, gy);
        c.lineTo(x + w, gy);
      }
      for (let i = 1; i < 6; i++) {
        const gx = Math.round(toX((profile.duration * i) / 6)) + 0.5;
        c.moveTo(gx, y);
        c.lineTo(gx, y + h);
      }
      c.stroke();

      // zero line for signed panels
      if (lo < 0 && hi > 0) {
        c.strokeStyle = 'rgba(244,241,232,0.28)';
        c.setLineDash([]);
        c.beginPath();
        const zy = Math.round(toY(0)) + 0.5;
        c.moveTo(x, zy);
        c.lineTo(x + w, zy);
        c.stroke();
      }

      // limit lines
      if (limit !== null && limit <= hi) {
        c.save();
        c.strokeStyle = C.amber;
        c.globalAlpha = 0.65;
        c.setLineDash([5, 5]);
        c.lineWidth = 1.2;
        c.beginPath();
        const ly = toY(limit);
        c.moveTo(x, ly);
        c.lineTo(x + w, ly);
        if (lo < 0) {
          const ly2 = toY(-limit);
          c.moveTo(x, ly2);
          c.lineTo(x + w, ly2);
        }
        c.stroke();
        c.restore();
      }

      // y tick labels
      c.font = `500 9.5px ${FONT_MONO}`;
      c.fillStyle = C.muted;
      c.textAlign = 'right';
      c.fillText(fmtTick(hi), x - 6, y + 9);
      c.fillText(fmtTick((hi + lo) / 2), x - 6, y + h / 2 + 3);
      c.fillText(fmtTick(lo), x - 6, y + h - 1);
      c.textAlign = 'left';

      // zero / limit annotation
      if (limit !== null && limit <= hi) {
        c.fillStyle = C.amber;
        c.font = `600 9px ${FONT_MONO}`;
        c.fillText(`limit ${fmtTick(limit)}`, x + w - 72, Math.max(y + 11, toY(limit) - 4));
      }

      // curve
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      c.strokeStyle = pan.color;
      c.lineWidth = 2.2;
      c.lineJoin = 'round';
      c.beginPath();
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i]!;
        const px = toX(s.t);
        const py = toY(Math.min(hi, Math.max(lo, s[pan.key])));
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();

      // playhead
      const hx = toX(Math.min(state.playT, profile.duration));
      c.strokeStyle = 'rgba(244,241,232,0.55)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(hx, y);
      c.lineTo(hx, y + h);
      c.stroke();
      const cur = profile.eval(Math.min(state.playT, profile.duration))[pan.key];
      c.fillStyle = pan.color;
      c.beginPath();
      c.arc(hx, toY(Math.min(hi, Math.max(lo, cur))), 4.5, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#070c1a';
      c.lineWidth = 1.5;
      c.stroke();
      c.restore();
    }

    // shared time axis label
    c.font = `500 10px ${FONT_MONO}`;
    c.fillStyle = C.dim;
    c.textAlign = 'center';
    c.fillText('time (s) →', W / 2, H - 10);
    c.textAlign = 'left';
  }

  /* ------------------------------- loop ---------------------------------- */

  let raf = 0;
  let alive = true;
  let last = 0;
  const loop = (ts: number) => {
    if (!alive) return;
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
    last = ts;
    state.playT += dt * 0.6;
    if (state.playT > profile.duration) state.playT = 0;
    draw();
    raf = requestAnimationFrame(loop);
  };

  /* ------------------------------ controls -------------------------------- */

  for (const t of ORDER) {
    plannerBtns[t].addEventListener('click', () => {
      state.type = t;
      recompute();
    });
  }
  resetBtn.addEventListener('click', () => {
    Object.assign(params, DEFAULT_PARAMS, { waypoints: [0.3, 0.62, 1] });
    rT.input.value = String(params.T);
    rT.output.textContent = `${params.T.toFixed(2)} s`;
    rV.input.value = String(params.vMax);
    rV.output.textContent = `${params.vMax.toFixed(2)} /s`;
    rA.input.value = String(params.aMax);
    rA.output.textContent = `${params.aMax.toFixed(2)} /s²`;
    rJ.input.value = String(params.jMax);
    rJ.output.textContent = `${params.jMax.toFixed(1)} /s³`;
    recompute();
  });

  state.type = 's_curve';
  recompute();
  draw();
  if (!ctx.reducedMotion) raf = requestAnimationFrame(loop);

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
  };
}
