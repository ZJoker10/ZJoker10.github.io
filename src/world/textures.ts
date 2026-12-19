import * as THREE from 'three';

export const HEX = {
  ink: '#0b1020',
  ink2: '#1b2440',
  ink3: '#2b3760',
  cyan: '#00e5ff',
  coral: '#ff6b6b',
  amber: '#ffd93d',
  paper: '#f4f1e8',
  green: '#5ff0a8',
  violet: '#9d8cff',
} as const;

const DISPLAY = '"Space Grotesk Variable", "Space Grotesk", system-ui, sans-serif';
const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

function canvas2d(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  return { cv, g };
}

function tex(cv: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  if (opts.repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 4-step toon ramp for MeshToonMaterial. */
export function makeToonGradient(): THREE.DataTexture {
  const steps = new Uint8Array([70, 128, 196, 255]);
  const t = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** MeshToonMaterial with flat shading (the constructor param type omits flatShading). */
export function toonMaterial(
  params: THREE.MeshToonMaterialParameters & { flatShading?: boolean },
): THREE.MeshToonMaterial {
  const { flatShading = true, ...rest } = params;
  const m = new THREE.MeshToonMaterial(rest);
  (m as unknown as { flatShading: boolean }).flatShading = flatShading;
  return m;
}

/** Blueprint grid for the island plateau. Tiled every 8 world units. */
export function makeGroundTexture(): THREE.CanvasTexture {
  const S = 512;
  const { cv, g } = canvas2d(S, S);
  const grad = g.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#193a56');
  grad.addColorStop(1, '#142f48');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // subtle noise speckle
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 900; i++) {
    const x = Math.floor((Math.sin(i * 12.9898) * 43758.5453 % 1) * S + S) % S;
    const y = Math.floor((Math.sin(i * 78.233) * 12543.123 % 1) * S + S) % S;
    g.fillRect(x, y, 2, 2);
  }
  // minor grid
  g.strokeStyle = 'rgba(0,229,255,0.10)';
  g.lineWidth = 1;
  for (let i = 0; i <= S; i += 32) {
    g.beginPath();
    g.moveTo(i + 0.5, 0);
    g.lineTo(i + 0.5, S);
    g.moveTo(0, i + 0.5);
    g.lineTo(S, i + 0.5);
    g.stroke();
  }
  // major grid
  g.strokeStyle = 'rgba(0,229,255,0.24)';
  g.lineWidth = 2;
  for (let i = 0; i <= S; i += 128) {
    g.beginPath();
    g.moveTo(i + 0.5, 0);
    g.lineTo(i + 0.5, S);
    g.moveTo(0, i + 0.5);
    g.lineTo(S, i + 0.5);
    g.stroke();
  }
  // registration marks
  g.fillStyle = 'rgba(0,229,255,0.5)';
  for (let y = 0; y <= S; y += 128) {
    for (let x = 0; x <= S; x += 128) {
      g.beginPath();
      g.arc(x, y, 4, 0, Math.PI * 2);
      g.fill();
    }
  }
  return tex(cv, { repeat: true });
}

/** Dashed cyan path strip; repeat along V. */
export function makePathTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 256;
  const { cv, g } = canvas2d(W, H);
  g.fillStyle = 'rgba(0,229,255,0.09)';
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(0,229,255,0.5)';
  g.fillRect(0, 0, 3, H);
  g.fillRect(W - 3, 0, 3, H);
  // dashed centre line
  for (let y = 0; y < H; y += 48) {
    g.fillStyle = 'rgba(0,229,255,0.55)';
    g.fillRect(W / 2 - 3, y + 6, 6, 26);
  }
  const t = tex(cv, { repeat: true });
  return t;
}

/** Circular station pad with accent markings. */
export function makePadTexture(accent: string): THREE.CanvasTexture {
  const S = 512;
  const { cv, g } = canvas2d(S, S);
  const c = S / 2;
  g.clearRect(0, 0, S, S);

  // base disc
  const grad = g.createRadialGradient(c, c, 20, c, c, c);
  grad.addColorStop(0, '#1d3f5c');
  grad.addColorStop(0.75, '#16304a');
  grad.addColorStop(1, '#10233a');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(c, c, c - 6, 0, Math.PI * 2);
  g.fill();

  // accent outer ring
  g.strokeStyle = accent;
  g.lineWidth = 12;
  g.beginPath();
  g.arc(c, c, c - 16, 0, Math.PI * 2);
  g.stroke();

  // dashed inner ring
  g.lineWidth = 5;
  g.globalAlpha = 0.65;
  g.setLineDash([26, 18]);
  g.beginPath();
  g.arc(c, c, c - 66, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.globalAlpha = 1;

  // crosshair ticks
  g.strokeStyle = accent;
  g.lineWidth = 6;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * (c - 104), c + Math.sin(a) * (c - 104));
    g.lineTo(c + Math.cos(a) * (c - 34), c + Math.sin(a) * (c - 34));
    g.stroke();
  }

  // centre dot
  g.fillStyle = accent;
  g.globalAlpha = 0.85;
  g.beginPath();
  g.arc(c, c, 12, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;

  const t = tex(cv);
  return t;
}

/** Soft radial glow used by sprites and beacons. */
export function makeGlowTexture(): THREE.CanvasTexture {
  const S = 128;
  const { cv, g } = canvas2d(S, S);
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return tex(cv);
}

/** Floating world label for a station. */
export function makeLabelTexture(kicker: string, title: string, accent: string): THREE.CanvasTexture {
  const W = 640;
  const H = 180;
  const { cv, g } = canvas2d(W, H);
  g.clearRect(0, 0, W, H);

  const r = 30;
  const x = 6;
  const y = 6;
  const w = W - 12;
  const h = H - 12;
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  g.fillStyle = 'rgba(11,16,32,0.88)';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = accent;
  g.stroke();

  // accent bar on the left
  g.fillStyle = accent;
  g.beginPath();
  g.roundRect(24, 34, 10, H - 68, 5);
  g.fill();

  g.fillStyle = accent;
  g.font = `700 26px ${MONO}`;
  g.textBaseline = 'alphabetic';
  const caps = kicker.toUpperCase();
  g.fillText(caps, 56, 68);

  let size = 58;
  g.font = `700 ${size}px ${DISPLAY}`;
  while (g.measureText(title).width > W - 100 && size > 30) {
    size -= 3;
    g.font = `700 ${size}px ${DISPLAY}`;
  }
  g.fillStyle = '#f4f1e8';
  g.fillText(title, 54, 134);

  return tex(cv);
}

/** CRT / pixel screen for the arcade cabinet. */
export function makeArcadeTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 288;
  const { cv, g } = canvas2d(W, H);
  g.fillStyle = '#050a18';
  g.fillRect(0, 0, W, H);

  // starfield
  for (let i = 0; i < 70; i++) {
    const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * W;
    const y = (Math.sin(i * 37.3 + 1.2) * 0.5 + 0.5) * H;
    g.fillStyle = i % 5 === 0 ? '#ffd93d' : i % 3 === 0 ? '#00e5ff' : '#f4f1e8';
    g.globalAlpha = 0.35 + (i % 4) * 0.15;
    g.fillRect(Math.floor(x / 4) * 4, Math.floor(y / 4) * 4, 4, 4);
  }
  g.globalAlpha = 1;

  // HUD header
  g.fillStyle = '#00e5ff';
  g.font = `700 20px ${MONO}`;
  g.textAlign = 'center';
  g.fillText('GEAR HUNTER', W / 2, 30);
  g.fillStyle = '#ffd93d';
  g.font = `600 14px ${MONO}`;
  g.fillText('SCORE 0420  HI 9990', W / 2, 52);

  // pixel invaders: three rows of block sprites
  const rows = [
    { color: '#ff6b6b', y: 86, cols: 6 },
    { color: '#00e5ff', y: 136, cols: 6 },
    { color: '#ffd93d', y: 186, cols: 6 },
  ];
  rows.forEach((row, ri) => {
    for (let c = 0; c < row.cols; c++) {
      if (ri === 2 && c === 2) continue; // one blasted alien
      const cx = 34 + c * 38;
      const cy = row.y;
      g.fillStyle = row.color;
      // body pattern 8x6 grid of 4px cells
      const sprite = [
        '00111100',
        '01111110',
        '11011011',
        '11111111',
        '00100100',
        '01011010',
      ];
      for (let sy = 0; sy < sprite.length; sy++) {
        for (let sx = 0; sx < 8; sx++) {
          if (sprite[sy]![sx] === '1') g.fillRect(cx + sx * 4, cy + sy * 4, 4, 4);
        }
      }
    }
  });

  // player ship
  const px = 116;
  const py = 248;
  g.fillStyle = '#00e5ff';
  g.fillRect(px + 8, py, 12, 8);
  g.fillRect(px + 4, py + 8, 20, 8);
  g.fillRect(px, py + 16, 28, 8);
  g.fillStyle = '#f4f1e8';
  g.fillRect(px + 10, py + 4, 8, 8);
  // laser
  g.fillStyle = '#ffd93d';
  g.fillRect(px + 13, py - 26, 2, 22);

  // scanlines
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 2);

  // bezel glow
  g.strokeStyle = 'rgba(0,229,255,0.5)';
  g.lineWidth = 8;
  g.strokeRect(4, 4, W - 8, H - 8);

  g.textAlign = 'left';
  return tex(cv);
}

/** Terminal screen for the study terminal. */
export function makeTerminalTexture(): THREE.CanvasTexture {
  const W = 320;
  const H = 240;
  const { cv, g } = canvas2d(W, H);
  g.fillStyle = '#041512';
  g.fillRect(0, 0, W, H);

  g.fillStyle = '#5ff0a8';
  g.font = `700 18px ${MONO}`;
  g.fillText('DISTILML · study console', 16, 28);
  g.fillStyle = 'rgba(95,240,168,0.35)';
  g.fillRect(16, 38, W - 32, 1);

  g.font = `500 13px ${MONO}`;
  const lines: [string, string][] = [
    ['$ python train.py --config vark', '#a6f7cd'],
    ['dataset  : VARK questionnaire (n=412)', '#8ea2c6'],
    ['model    : distil-lab 4-class', '#8ea2c6'],
    ['epoch 20/20  loss 0.041  acc 0.942', '#5ff0a8'],
    ['[ok] exported study-report.pdf', '#ffd93d'],
    ['$ _', '#f4f1e8'],
  ];
  lines.forEach(([t, c], i) => {
    g.fillStyle = c;
    g.fillText(t, 16, 62 + i * 22);
  });

  // sparkline
  g.strokeStyle = '#00e5ff';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i <= 40; i++) {
    const x = 16 + i * 7.2;
    const y = 214 - (1 - Math.exp(-i / 9)) * 26 - Math.sin(i * 1.3) * 2.5;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  g.fillStyle = '#ffd93d';
  g.beginPath();
  g.arc(16 + 40 * 7.2, 188, 3.5, 0, Math.PI * 2);
  g.fill();

  // scanlines
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  return tex(cv);
}

/** Trajectory plots screen for the control rig. */
export function makeRigTexture(): THREE.CanvasTexture {
  const W = 320;
  const H = 200;
  const { cv, g } = canvas2d(W, H);
  g.fillStyle = '#070c1a';
  g.fillRect(0, 0, W, H);

  g.strokeStyle = 'rgba(0,229,255,0.14)';
  g.lineWidth = 1;
  for (let x = 16; x < W; x += 24) {
    g.beginPath();
    g.moveTo(x + 0.5, 8);
    g.lineTo(x + 0.5, H - 8);
    g.stroke();
  }
  for (let y = 8; y < H; y += 24) {
    g.beginPath();
    g.moveTo(8, y + 0.5);
    g.lineTo(W - 8, y + 0.5);
    g.stroke();
  }

  g.fillStyle = '#00e5ff';
  g.font = `700 13px ${MONO}`;
  g.fillText('S-CURVE · 7 PHASES · 1 kHz', 14, 22);

  const curve = (fn: (u: number) => number, color: string, width: number, yBase: number, amp: number) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (let i = 0; i <= 80; i++) {
      const u = i / 80;
      const x = 14 + u * (W - 28);
      const y = yBase - fn(u) * amp;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  };
  // position (paper): smoothstep 7th-ish order
  curve((u) => u * u * u * (u * (u * 6 - 15) + 10) * 0.2, '#f4f1e8', 2.5, 188, 300);
  // velocity (cyan): bell-ish
  const bell = (u: number) => Math.exp(-Math.pow((u - 0.5) / 0.19, 2));
  curve(bell, '#00e5ff', 2.5, 188, 68);
  // acceleration (coral): bipolar
  curve((u) => Math.sin((u - 0.5) * Math.PI * 6) * bell(u), '#ff6b6b', 2, 150, 46);

  g.fillStyle = '#8ea2c6';
  g.font = `500 11px ${MONO}`;
  g.fillText('pos', 16, 196);
  g.fillStyle = '#00e5ff';
  g.fillText('vel', 52, 196);
  g.fillStyle = '#ff6b6b';
  g.fillText('acc', 88, 196);
  return tex(cv);
}
