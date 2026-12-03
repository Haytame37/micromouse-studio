// Aperçu 2D du labyrinthe : trajet coloré par tronçon, arrêts numérotés, zone centrale.

import { SIZE, NORTH, EAST, SOUTH, WEST, hasWall, idx } from '../core/maze.ts';
import { legColor, type PresentationPlan } from '../core/project.ts';
import { poseAt, type NavPlan, type Pose } from '../core/nav.ts';

export function drawPreview(canvas: HTMLCanvasElement, plan: PresentationPlan, nav: NavPlan): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 320;
  const px = Math.round(cssW * dpr);
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  const g = canvas.getContext('2d');
  if (!g) return;
  const m = plan.search.maze;
  const pad = px * 0.035;
  const c = (px - pad * 2) / SIZE;
  // monde (x, z) ∈ [-32, 32] → pixels
  const wx = (x: number) => pad + ((x + 32) / 64) * (px - pad * 2);
  const wz = (z: number) => pad + ((z + 32) / 64) * (px - pad * 2);

  g.fillStyle = '#07090b';
  g.fillRect(0, 0, px, px);
  g.fillStyle = '#101317';
  g.fillRect(pad, pad, px - pad * 2, px - pad * 2);
  // zone centrale
  g.fillStyle = 'rgba(121,221,111,0.16)';
  g.fillRect(pad + 7 * c, pad + (SIZE - 9) * c, 2 * c, 2 * c);
  // départ
  g.fillStyle = 'rgba(74,168,255,0.16)';
  g.fillRect(pad, pad + (SIZE - 1) * c, c, c);

  // trajet (trajectoire réelle : virages lissés et pivots) coloré par tronçon
  const t = nav.traj;
  const p: Pose = { x: 0, z: 0, h: 0 };
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2, c * 0.2);
  for (let leg = 0; leg + 1 < t.legS.length; leg++) {
    const a = t.legS[leg];
    const b = t.legS[leg + 1];
    g.strokeStyle = legColor(leg);
    g.beginPath();
    const steps = Math.max(2, Math.ceil((b - a) / 0.5));
    for (let i = 0; i <= steps; i++) {
      poseAt(t, a + ((b - a) * i) / steps, p);
      if (i === 0) g.moveTo(wx(p.x), wz(p.z));
      else g.lineTo(wx(p.x), wz(p.z));
    }
    g.stroke();
  }

  // murs
  g.strokeStyle = '#ece7da';
  g.lineWidth = Math.max(1.5, c * 0.09);
  g.lineCap = 'square';
  g.beginPath();
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const cell = idx(x, y);
      const X = pad + x * c;
      const Y = pad + (SIZE - 1 - y) * c;
      if (hasWall(m, cell, NORTH)) { g.moveTo(X, Y); g.lineTo(X + c, Y); }
      if (hasWall(m, cell, WEST)) { g.moveTo(X, Y); g.lineTo(X, Y + c); }
      if (y === 0 && hasWall(m, cell, SOUTH)) { g.moveTo(X, Y + c); g.lineTo(X + c, Y + c); }
      if (x === SIZE - 1 && hasWall(m, cell, EAST)) { g.moveTo(X + c, Y); g.lineTo(X + c, Y + c); }
    }
  }
  g.stroke();
  g.fillStyle = '#d23a3a';
  const ps = Math.max(2, c * 0.13);
  for (let y = 0; y <= SIZE; y++) {
    for (let x = 0; x <= SIZE; x++) {
      if (x === 8 && y === 8) continue;
      g.fillRect(pad + x * c - ps / 2, pad + y * c - ps / 2, ps, ps);
    }
  }

  // marqueurs
  const r = Math.max(7, c * 0.36);
  const marker = (x: number, z: number, fill: string, text: string, fg = '#071014') => {
    g.beginPath();
    g.arc(wx(x), wz(z), r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = Math.max(1.5, r * 0.18);
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.fillStyle = fg;
    g.font = `700 ${Math.round(r * (text.length > 2 ? 0.8 : 1.05))}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, wx(x), wz(z) + r * 0.05);
  };
  poseAt(t, 0, p);
  marker(p.x, p.z, '#4aa8ff', 'D');
  t.stopS.forEach((s, k) => {
    poseAt(t, s, p);
    marker(p.x, p.z, legColor(k), String(k + 1));
  });
  marker(0, 0, '#79dd6f', '★');
}
