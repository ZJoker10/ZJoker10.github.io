import { ISLAND, STATION_ACCENT, GEAR_SPOTS, mapToPixels } from './terrain';
import type { StationVisual } from './stations';
import type { GearState } from './gears';

export interface MinimapHandle {
  draw(player: { x: number; z: number; yaw: number }, gears: GearState[], time: number): void;
  dispose(): void;
}

const SIZE = 320;
const WORLD_RADIUS = 40;

export function createMinimap(canvas: HTMLCanvasElement, stations: StationVisual[]): MinimapHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { draw() {}, dispose() {} };

  const px = (v: number) => mapToPixels(v, 0, SIZE, WORLD_RADIUS).x;

  function draw(player: { x: number; z: number; yaw: number }, gears: GearState[], time: number): void {
    const g = ctx!;
    g.clearRect(0, 0, SIZE, SIZE);

    // backdrop disc
    const c = SIZE / 2;
    g.save();
    g.beginPath();
    g.arc(c, c, c - 4, 0, Math.PI * 2);
    g.clip();

    g.fillStyle = '#0b1020';
    g.fillRect(0, 0, SIZE, SIZE);

    // sea rings
    g.strokeStyle = 'rgba(0,229,255,0.25)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(c, c, (ISLAND.shoreRadius / WORLD_RADIUS) * (SIZE / 2), 0, Math.PI * 2);
    g.stroke();

    // shore glow
    g.fillStyle = 'rgba(0,229,255,0.10)';
    g.beginPath();
    g.arc(c, c, (ISLAND.shoreRadius / WORLD_RADIUS) * (SIZE / 2), 0, Math.PI * 2);
    g.fill();

    // plateau
    g.fillStyle = 'rgba(23,51,77,0.95)';
    g.beginPath();
    g.arc(c, c, (ISLAND.plateauRadius / WORLD_RADIUS) * (SIZE / 2), 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(0,229,255,0.55)';
    g.lineWidth = 2;
    g.stroke();

    // grid
    g.strokeStyle = 'rgba(0,229,255,0.10)';
    g.lineWidth = 1;
    for (let i = -3; i <= 3; i++) {
      const p = c + (i * 10 / WORLD_RADIUS) * (SIZE / 2);
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, SIZE);
      g.moveTo(0, p);
      g.lineTo(SIZE, p);
      g.stroke();
    }

    // plaza ring
    g.strokeStyle = 'rgba(244,241,232,0.5)';
    g.lineWidth = 2;
    g.setLineDash([6, 5]);
    g.beginPath();
    g.arc(c, c, px(ISLAND.plazaRadius), 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);

    // paths from plaza to stations
    for (const s of stations) {
      const sp = mapToPixels(s.x, s.z, SIZE, WORLD_RADIUS);
      const d = Math.hypot(s.x, s.z);
      if (d > 1) {
        const r0 = ISLAND.plazaRadius / d;
        const r1 = (d - ISLAND.padRadius) / d;
        g.strokeStyle = 'rgba(0,229,255,0.28)';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(c + s.x * r0 * (SIZE / 2 / WORLD_RADIUS), c + s.z * r0 * (SIZE / 2 / WORLD_RADIUS));
        g.lineTo(c + s.x * r1 * (SIZE / 2 / WORLD_RADIUS), c + s.z * r1 * (SIZE / 2 / WORLD_RADIUS));
        g.stroke();
      }
      // station marker
      g.fillStyle = STATION_ACCENT[s.slug] ?? '#00e5ff';
      g.strokeStyle = '#0b1020';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(sp.x, sp.y, 9, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#0b1020';
      g.font = '700 11px "JetBrains Mono Variable", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const idx = stations.indexOf(s) + 1;
      g.fillText(String(idx), sp.x, sp.y + 0.5);
    }

    // remaining gears
    for (let i = 0; i < gears.length; i++) {
      const gear = gears[i]!;
      if (gear.found) continue;
      const gp = mapToPixels(GEAR_SPOTS[i]!.x, GEAR_SPOTS[i]!.z, SIZE, WORLD_RADIUS);
      const pulse = 0.7 + 0.3 * Math.sin(time * 4 + i);
      g.fillStyle = `rgba(255,217,61,${0.55 + 0.4 * pulse})`;
      g.beginPath();
      g.arc(gp.x, gp.y, 4 + pulse * 1.5, 0, Math.PI * 2);
      g.fill();
    }

    // player arrow
    const pp = mapToPixels(player.x, player.z, SIZE, WORLD_RADIUS);
    g.save();
    g.translate(pp.x, pp.y);
    // yaw = camera azimuth; rover facing not stored here, so show camera view cone + dot
    g.fillStyle = 'rgba(0,229,255,0.16)';
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 34, -Math.PI / 2 - player.yaw - 0.5, -Math.PI / 2 - player.yaw + 0.5);
    g.closePath();
    g.fill();
    g.fillStyle = '#f4f1e8';
    g.strokeStyle = '#0b1020';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, 7, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#00e5ff';
    g.beginPath();
    g.arc(0, 0, 3.2, 0, Math.PI * 2);
    g.fill();
    g.restore();

    g.restore();

    // rim
    g.strokeStyle = 'rgba(0,229,255,0.6)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(c, c, c - 4, 0, Math.PI * 2);
    g.stroke();

    // north indicator
    g.fillStyle = '#ff6b6b';
    g.font = '700 13px "JetBrains Mono Variable", monospace';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText('N', c, 10);
  }

  return {
    draw,
    dispose() {},
  };
}
