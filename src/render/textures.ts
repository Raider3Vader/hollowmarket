import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Mat } from '../maps/types';

/** Simple surfaces painted in code: enough to read scale and material. */
const SIZE = 512;
/** Metres covered by one repeat of the texture. */
export const TILE = 4;

const BASE: Record<Mat, [number, number, number]> = {
  plaster: [141, 134, 120], stone: [112, 113, 111], timber: [72, 60, 50], roof: [78, 70, 67],
  ground: [94, 92, 87], wood: [110, 90, 68], vine: [66, 80, 54],
};

export function makeTexture(mat: Mat): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  let seed = mat.length * 977 + mat.charCodeAt(0) * 131;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const [r, gr, b] = BASE[mat];
  const tone = (k: number, a = 1) => `rgba(${r * k | 0},${gr * k | 0},${b * k | 0},${a})`;
  g.fillStyle = tone(1);
  g.fillRect(0, 0, SIZE, SIZE);

  /** Rows of blocks with thin dark gaps; edges wrap so the tile repeats. */
  const blocks = (rows: number, cols: number, gap: number, vary: number, slip = 0.5) => {
    const h = SIZE / rows, w = SIZE / cols;
    g.fillStyle = tone(0.62);
    g.fillRect(0, 0, SIZE, SIZE);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const px = (x + (y % 2) * slip) * w, k = 1 - vary / 2 + rnd() * vary;
      g.fillStyle = tone(k);
      for (const wrap of [0, -SIZE]) g.fillRect(px + wrap + gap / 2, y * h + gap / 2, w - gap, h - gap);
    }
  };
  if (mat === 'stone') blocks(10, 6, 4, 0.22);
  if (mat === 'ground') blocks(18, 16, 5, 0.3);
  if (mat === 'roof') {
    blocks(14, 16, 2, 0.3);
    for (let y = 0; y < 14; y++) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, ((y + 1) * SIZE) / 14 - 7, SIZE, 7); }
  }
  if (mat === 'wood' || mat === 'timber') blocks(12, 1, 3, 0.25, 0);
  if (mat === 'vine') for (let i = 0; i < 1600; i++) {
    g.fillStyle = tone(0.55 + rnd() * 0.85);
    g.beginPath();
    g.ellipse(rnd() * SIZE, rnd() * SIZE, 7 + rnd() * 6, 4 + rnd() * 4, rnd() * 3, 0, 7);
    g.fill();
  }
  // Weathering.
  for (let i = 0; i < 90; i++) {
    const x = rnd() * SIZE, y = rnd() * SIZE, s = 20 + rnd() * 70, dark = rnd() < 0.6;
    const f = g.createRadialGradient(x, y, 0, x, y, s);
    f.addColorStop(0, dark ? 'rgba(20,22,24,.11)' : 'rgba(210,210,200,.07)');
    f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, SIZE, SIZE);
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.045)';
    g.fillRect(rnd() * SIZE, rnd() * SIZE, 2, 2);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
