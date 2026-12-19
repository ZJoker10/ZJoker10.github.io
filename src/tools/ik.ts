import {
  C,
  FONT_MONO,
  drawGrid,
  el,
  fitCanvas,
  makeCanvas,
  makeRange,
  pointerPos,
  type ToolCleanup,
  type ToolContext,
} from './canvas';

const W = 760;
const H = 500;
const BX = 340;
const BY = 360;
const S = 112; // pixels per length unit

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

interface Arm {
  q1: number;
  q2: number;
}

function fk(q1: number, q2: number, l1: number, l2: number) {
  return {
    x: l1 * Math.cos(q1) + l2 * Math.cos(q1 + q2),
    y: l1 * Math.sin(q1) + l2 * Math.sin(q1 + q2),
    ex: l1 * Math.cos(q1),
    ey: l1 * Math.sin(q1),
  };
}

export default function mountIk(root: HTMLElement, ctx: ToolContext): ToolCleanup {
  root.innerHTML = '';
  const shell = el('div', 'tool-shell');
  const head = el('div', 'tool-head');
  head.append(el('strong', undefined, 'Inverse Kinematics Playground'), el('span', undefined, '2-link planar arm'));
  const stage = el('div', 'tool-stage');
  shell.append(head, stage);

  const { canvas, ctx: c } = makeCanvas(
    stage,
    W,
    H,
    'Interactive planar robot arm. Drag the target, or focus this canvas and use the arrow keys, to move it.',
  );
  fitCanvas(canvas, c, W, H);

  const controls = el('div', 'tool-controls');
  const readout = el('div', 'tool-readout');
  readout.setAttribute('aria-live', 'off');
  const legend = el('div', 'tool-legend');
  legend.innerHTML =
    `<span><i style="background:${C.blue}"></i>Analytical (closed form)</span>` +
    `<span><i style="background:${C.coral}"></i>Damped least squares (iterative)</span>` +
    `<span><i style="background:${C.amber}"></i>Target / limits</span>`;
  shell.append(controls, legend);
  root.appendChild(shell);

  const state = {
    l1: 1.0,
    l2: 0.8,
    elbowLimit: (160 * Math.PI) / 180,
    shoulderLimit: (150 * Math.PI) / 180,
    lambda: 0.08,
    target: { x: 1.1, y: 0.55 },
    dls: { q1: 0.3, q2: 1.2 } as Arm,
    dragging: false,
  };

  const p = (x: number, y: number) => ({ x: BX + x * S, y: BY - y * S });

  /* ----------------------------- solvers -------------------------------- */

  function solveAnalytical() {
    const { l1, l2, target, elbowLimit, shoulderLimit } = state;
    const reachMax = l1 + l2;
    const reachMin = Math.abs(l1 - l2);
    const rawR = Math.hypot(target.x, target.y);
    let unreachable = false;
    let r = rawR;
    if (rawR > reachMax) {
      unreachable = true;
      r = reachMax;
    } else if (rawR < reachMin && rawR > 1e-9) {
      unreachable = true;
      r = reachMin;
    }
    const ang = Math.atan2(target.y, target.x);
    const cx = Math.cos(ang) * r;
    const cy = Math.sin(ang) * r;
    const cos2 = clamp((r * r - l1 * l1 - l2 * l2) / Math.max(2 * l1 * l2, 1e-9), -1, 1);
    let q2 = Math.acos(cos2); // elbow-up branch
    let q1 = Math.atan2(cy, cx) - Math.atan2(l2 * Math.sin(q2), l1 + l2 * Math.cos(q2));
    // Enforce symmetric joint limits. If the elbow-up branch cannot be
    // clamped into the elbow range, try the mirrored elbow-down branch.
    const clampedQ2 = clamp(q2, -elbowLimit, elbowLimit);
    if (Math.abs(clampedQ2 - q2) > 1e-6) {
      const alt = -Math.acos(cos2);
      const altQ1 = Math.atan2(cy, cx) - Math.atan2(l2 * Math.sin(alt), l1 + l2 * Math.cos(alt));
      if (Math.abs(alt) <= elbowLimit && Math.abs(wrapAngle(altQ1)) <= shoulderLimit) {
        q2 = alt;
        q1 = altQ1;
      } else {
        q2 = clampedQ2;
      }
    }
    const limitHit = Math.abs(wrapAngle(q1)) > shoulderLimit;
    q1 = clamp(wrapAngle(q1), -shoulderLimit, shoulderLimit);
    const arm = fk(q1, q2, l1, l2);
    const end = p(arm.x, arm.y);
    const elbow = p(arm.ex, arm.ey);
    const err = Math.hypot(target.x - arm.x, target.y - arm.y);
    return { q1, q2, elbow, end, err, unreachable, limitHit };
  }

  function stepDls(iterations: number) {
    const { l1, l2, target, lambda, elbowLimit, shoulderLimit } = state;
    let { q1, q2 } = state.dls;
    for (let it = 0; it < iterations; it++) {
      const s1 = Math.sin(q1);
      const c1 = Math.cos(q1);
      const s12 = Math.sin(q1 + q2);
      const c12 = Math.cos(q1 + q2);
      const ex = target.x - (l1 * c1 + l2 * c12);
      const ey = target.y - (l1 * s1 + l2 * s12);
      const j11 = -l1 * s1 - l2 * s12;
      const j12 = -l2 * s12;
      const j21 = l1 * c1 + l2 * c12;
      const j22 = l2 * c12;
      const l2d = lambda * lambda;
      // JJᵀ + λ²I is symmetric 2×2
      const a11 = j11 * j11 + j12 * j12 + l2d;
      const a12 = j11 * j21 + j12 * j22;
      const a22 = j21 * j21 + j22 * j22 + l2d;
      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) < 1e-12) break;
      // y = (JJᵀ + λ²I)⁻¹ e ; Δq = Jᵀ y
      const y1 = (a22 * ex - a12 * ey) / det;
      const y2 = (-a12 * ex + a11 * ey) / det;
      let dq1 = j11 * y1 + j21 * y2;
      let dq2 = j12 * y1 + j22 * y2;
      const mag = Math.hypot(dq1, dq2);
      const maxStep = 0.22;
      if (mag > maxStep) {
        dq1 *= maxStep / mag;
        dq2 *= maxStep / mag;
      }
      q1 = clamp(wrapAngle(q1 + dq1), -shoulderLimit, shoulderLimit);
      q2 = clamp(q2 + dq2, -elbowLimit, elbowLimit);
    }
    state.dls = { q1, q2 };
    return fk(q1, q2, l1, l2);
  }

  /* ----------------------------- drawing -------------------------------- */

  function draw() {
    const { l1, l2, target } = state;
    c.clearRect(0, 0, W, H);
    c.fillStyle = C.bg;
    c.fillRect(0, 0, W, H);
    const bp = p(0, 0);
    drawGrid(c, W, H, 32, bp.x, bp.y);

    // axes through base
    c.strokeStyle = 'rgba(0,229,255,0.22)';
    c.lineWidth = 1;
    c.setLineDash([4, 6]);
    c.beginPath();
    c.moveTo(0, bp.y);
    c.lineTo(W, bp.y);
    c.moveTo(bp.x, 0);
    c.lineTo(bp.x, H);
    c.stroke();
    c.setLineDash([]);

    // workspace envelope
    c.save();
    c.strokeStyle = 'rgba(0,229,255,0.35)';
    c.setLineDash([7, 7]);
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(bp.x, bp.y, (l1 + l2) * S, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([3, 6]);
    c.strokeStyle = 'rgba(0,229,255,0.2)';
    c.beginPath();
    c.arc(bp.x, bp.y, Math.abs(l1 - l2) * S, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    // shoulder joint limit arc (0° = +x, CCW positive in world → canvas y flips)
    const sh = state.shoulderLimit;
    c.save();
    c.strokeStyle = C.amber;
    c.globalAlpha = 0.55;
    c.lineWidth = 3;
    c.beginPath();
    c.arc(bp.x, bp.y, 46, -sh, sh);
    c.stroke();
    c.restore();

    // elbow limit arc is drawn relative to link 1
    const ana = solveAnalytical();
    {
      const e = ana.elbow;
      const dir = Math.atan2(-(e.y - bp.y), e.x - bp.x);
      const lim = state.elbowLimit;
      c.save();
      c.strokeStyle = C.amber;
      c.globalAlpha = 0.45;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(e.x, e.y, 30, dir - lim, dir + lim);
      c.stroke();
      c.restore();
    }

    const dlsArm = fk(state.dls.q1, state.dls.q2, l1, l2);
    const t = p(target.x, target.y);

    // dashed error lines from end effectors to target
    c.save();
    c.setLineDash([4, 5]);
    c.lineWidth = 1.2;
    c.strokeStyle = 'rgba(61,165,255,0.5)';
    c.beginPath();
    c.moveTo(ana.end.x, ana.end.y);
    c.lineTo(t.x, t.y);
    c.stroke();
    c.strokeStyle = 'rgba(255,107,107,0.5)';
    c.beginPath();
    c.moveTo(p(dlsArm.x, dlsArm.y).x, p(dlsArm.x, dlsArm.y).y);
    c.lineTo(t.x, t.y);
    c.stroke();
    c.restore();

    const drawArm = (elbow: { x: number; y: number }, end: { x: number; y: number }, color: string, width: number) => {
      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';
      // dark outline for readability
      c.strokeStyle = '#050912';
      c.lineWidth = width + 5;
      c.beginPath();
      c.moveTo(bp.x, bp.y);
      c.lineTo(elbow.x, elbow.y);
      c.lineTo(end.x, end.y);
      c.stroke();
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(bp.x, bp.y);
      c.lineTo(elbow.x, elbow.y);
      c.lineTo(end.x, end.y);
      c.stroke();
      // joints
      for (const j of [elbow, end]) {
        c.beginPath();
        c.arc(j.x, j.y, width * 0.62, 0, Math.PI * 2);
        c.fillStyle = '#070c1a';
        c.fill();
        c.lineWidth = 3;
        c.strokeStyle = color;
        c.stroke();
      }
      c.restore();
    };

    // analytical arm first (blue), DLS arm on top (coral)
    drawArm(ana.elbow, ana.end, C.blue, 9);
    drawArm(p(dlsArm.ex, dlsArm.ey), p(dlsArm.x, dlsArm.y), C.coral, 7);

    // base pedestal
    c.save();
    c.fillStyle = '#1b2440';
    c.strokeStyle = C.paper;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(bp.x, bp.y, 17, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = C.cyan;
    c.beginPath();
    c.arc(bp.x, bp.y, 5, 0, Math.PI * 2);
    c.fill();
    c.restore();

    // target
    const r = 10;
    c.save();
    c.strokeStyle = C.amber;
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(t.x, t.y, r, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.moveTo(t.x - 17, t.y);
    c.lineTo(t.x - 4, t.y);
    c.moveTo(t.x + 4, t.y);
    c.lineTo(t.x + 17, t.y);
    c.moveTo(t.x, t.y - 17);
    c.lineTo(t.x, t.y - 4);
    c.moveTo(t.x, t.y + 4);
    c.lineTo(t.x, t.y + 17);
    c.stroke();
    c.fillStyle = 'rgba(255,217,61,0.25)';
    c.beginPath();
    c.arc(t.x, t.y, 5, 0, Math.PI * 2);
    c.fill();
    c.restore();

    // singular / unreachable badge
    const sinQ2 = Math.abs(Math.sin(ana.q2));
    const singular = sinQ2 < 0.14;
    if (ana.unreachable || singular) {
      const text = ana.unreachable ? 'UNREACHABLE — clamped to workspace' : '⚠ SINGULARITY — Jacobian loses rank';
      c.save();
      c.font = `600 12px ${FONT_MONO}`;
      const tw = c.measureText(text).width;
      const x = 16;
      const y = H - 46;
      c.fillStyle = 'rgba(7,12,26,0.88)';
      c.strokeStyle = ana.unreachable ? C.coral : C.amber;
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(x, y, tw + 24, 30, 10);
      c.fill();
      c.stroke();
      c.fillStyle = ana.unreachable ? C.coral : C.amber;
      c.fillText(text, x + 12, y + 19.5);
      c.restore();
    }

    // readouts
    const dlsErr = Math.hypot(target.x - dlsArm.x, target.y - dlsArm.y);
    const fmt = (n: number) => n.toFixed(3);
    readout.innerHTML =
      `<span>target <b>(${target.x.toFixed(2)}, ${target.y.toFixed(2)})</b></span>` +
      `<span>analytical error <b>${fmt(ana.err)}</b></span>` +
      `<span>DLS error <b>${fmt(dlsErr)}</b></span>` +
      `<span>θ1 <b>${((ana.q1 * 180) / Math.PI).toFixed(1)}°</b> θ2 <b>${((ana.q2 * 180) / Math.PI).toFixed(1)}°</b></span>` +
      (ana.unreachable
        ? `<span class="bad">unreachable</span>`
        : singular
          ? `<span class="warn">singular</span>`
          : `<span class="ok">regular</span>`);
    if (ana.limitHit) readout.innerHTML += `<span class="warn">shoulder limit</span>`;
  }

  /* ------------------------------ loop ---------------------------------- */

  let raf = 0;
  let alive = true;
  const loop = () => {
    if (!alive) return;
    stepDls(ctx.reducedMotion ? 50 : 4);
    draw();
    if (!ctx.reducedMotion) raf = requestAnimationFrame(loop);
  };
  const kick = () => {
    if (ctx.reducedMotion) {
      stepDls(60);
      draw();
    }
  };
  if (!ctx.reducedMotion) raf = requestAnimationFrame(loop);
  else draw();

  /* ----------------------------- controls ------------------------------- */

  const r1 = makeRange({
    label: 'Link 1 length',
    min: 0.6,
    max: 1.4,
    step: 0.05,
    value: state.l1,
    format: (v) => `${v.toFixed(2)} u`,
    onInput: (v) => {
      state.l1 = v;
      kick();
    },
  });
  const r2 = makeRange({
    label: 'Link 2 length',
    min: 0.4,
    max: 1.2,
    step: 0.05,
    value: state.l2,
    format: (v) => `${v.toFixed(2)} u`,
    onInput: (v) => {
      state.l2 = v;
      kick();
    },
  });
  const r3 = makeRange({
    label: 'Elbow limit ±',
    min: 25,
    max: 175,
    step: 5,
    value: 160,
    format: (v) => `${v.toFixed(0)}°`,
    onInput: (v) => {
      state.elbowLimit = (v * Math.PI) / 180;
      kick();
    },
  });
  const r4 = makeRange({
    label: 'DLS damping λ',
    min: 0.01,
    max: 0.4,
    step: 0.01,
    value: state.lambda,
    format: (v) => v.toFixed(2),
    onInput: (v) => {
      state.lambda = v;
      kick();
    },
  });
  const btnRow = el('div', 'tool-btns');
  const resetBtn = el('button', 'tool-btn', 'Reset target & arm');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    state.target = { x: 1.1, y: 0.55 };
    state.dls = { q1: 0.3, q2: 1.2 };
    state.l1 = 1.0;
    state.l2 = 0.8;
    state.elbowLimit = (160 * Math.PI) / 180;
    state.lambda = 0.08;
    r1.input.value = '1'; r1.output.textContent = '1.00 u';
    r2.input.value = '0.8'; r2.output.textContent = '0.80 u';
    r3.input.value = '160'; r3.output.textContent = '160°';
    r4.input.value = '0.08'; r4.output.textContent = '0.08';
    kick();
  });
  const farBtn = el('button', 'tool-btn is-amber', 'Send target out of reach');
  farBtn.type = 'button';
  farBtn.addEventListener('click', () => {
    state.target = { x: 2.02, y: 0.82 };
    kick();
  });
  btnRow.append(resetBtn, farBtn);
  controls.append(r1.row, r2.row, r3.row, r4.row, readout, btnRow);
  draw();

  /* ----------------------------- pointer -------------------------------- */

  const toWorld = (ev: PointerEvent) => {
    const pos = pointerPos(canvas, ev, W, H);
    return {
      x: clamp((pos.x - BX) / S, -2.2, 2.9),
      y: clamp((BY - pos.y) / S, -1.25, 2.0),
    };
  };
  const onDown = (ev: PointerEvent) => {
    state.dragging = true;
    canvas.setPointerCapture(ev.pointerId);
    state.target = toWorld(ev);
    kick();
    ev.preventDefault();
  };
  const onMove = (ev: PointerEvent) => {
    if (!state.dragging) return;
    state.target = toWorld(ev);
    kick();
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
    const step = ev.shiftKey ? 0.12 : 0.04;
    let dx = 0;
    let dy = 0;
    if (ev.key === 'ArrowLeft') dx = -step;
    else if (ev.key === 'ArrowRight') dx = step;
    else if (ev.key === 'ArrowUp') dy = step;
    else if (ev.key === 'ArrowDown') dy = -step;
    else return;
    ev.preventDefault();
    state.target = {
      x: clamp(state.target.x + dx, -2.2, 2.9),
      y: clamp(state.target.y + dy, -1.25, 2.0),
    };
    kick();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('keydown', onKey);

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('keydown', onKey);
  };
}
