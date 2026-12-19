export interface ToolContext {
  reducedMotion: boolean;
}

export type ToolCleanup = () => void;

/** Each tool defaults to a mount function returning a cleanup callback. */
export type ToolMount = (root: HTMLElement, ctx: ToolContext) => ToolCleanup;

export const C = {
  bg: '#070c1a',
  panel: '#0d152b',
  grid: 'rgba(0, 229, 255, 0.07)',
  gridStrong: 'rgba(0, 229, 255, 0.16)',
  cyan: '#00e5ff',
  blue: '#3da5ff',
  coral: '#ff6b6b',
  amber: '#ffd93d',
  green: '#5ff0a8',
  paper: '#f4f1e8',
  muted: '#8ea2c6',
  dim: '#4b5b80',
} as const;

export const FONT_MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

/** Create a crisp HiDPI canvas. Drawing code works in logical CSS pixels. */
export function makeCanvas(
  parent: HTMLElement,
  width: number,
  height: number,
  label: string,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.aspectRatio = `${width} / ${height}`;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  // Logical-pixel size; hide DPR scaling from the rest of the code.
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(`2D canvas context unavailable for ${label}`);
  parent.appendChild(canvas);
  return { canvas, ctx };
}

/** Resize backing store to devicePixelRatio while keeping logical coordinates. */
export function fitCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  step = 32,
  x0 = 0,
  y0 = 0,
): void {
  ctx.save();
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = ((x0 % step) + step) % step; x <= w; x += step) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, h);
  }
  for (let y = ((y0 % step) + step) % step; y <= h; y += step) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function line(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Convert pointer position to logical canvas coordinates. */
export function pointerPos(
  canvas: HTMLCanvasElement,
  ev: PointerEvent | MouseEvent,
  logicalW: number,
  logicalH: number,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * logicalW,
    y: ((ev.clientY - rect.top) / rect.height) * logicalH,
  };
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface RangeControl {
  row: HTMLElement;
  input: HTMLInputElement;
  output: HTMLOutputElement;
}

export function makeRange(opts: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  onInput: (v: number) => void;
}): RangeControl {
  const row = el('label', 'tool-row');
  const span = el('span', undefined, opts.label);
  const input = el('input');
  input.type = 'range';
  input.min = String(opts.min);
  input.max = String(opts.max);
  input.step = String(opts.step);
  input.value = String(opts.value);
  const output = el('output');
  output.textContent = opts.format(opts.value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    output.textContent = opts.format(v);
    opts.onInput(v);
  });
  row.append(span, input, output);
  return { row, input, output };
}
