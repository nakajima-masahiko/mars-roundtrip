import * as THREE from 'three/webgpu';
import { rng } from '../core/math';

/** 外装の模様をその場で作る。画像素材は使わない */

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function canvas(size: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function asTexture(c: HTMLCanvasElement, srgb: boolean, anisotropy = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** 高さの画像から法線マップを作る（端はつながる） */
function normalFromHeight(src: Ctx, size: number, strength: number): THREE.CanvasTexture {
  const h = src.getImageData(0, 0, size, size).data;
  const [c, g] = canvas(size);
  const out = g.createImageData(size, size);
  const at = (x: number, y: number) => h[(((y + size) % size) * size + ((x + size) % size)) * 4]! / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = 1 / Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      out.data[o] = (dx * l * 0.5 + 0.5) * 255;
      out.data[o + 1] = (dy * l * 0.5 + 0.5) * 255;
      out.data[o + 2] = (l * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return asTexture(c, false);
}

export interface SurfaceMaps {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
}

/** 継ぎ目、留め具、点検口のある外板。1枚で約8 m四方 */
export function hullPanels(seed: number, base: [number, number, number], vary: number, size = 1024): SurfaceMaps {
  const r = rng(seed);
  const [cc, col] = canvas(size);
  const [, hgt] = canvas(size);
  const [rc, rou] = canvas(size);
  const shade = (k: number) => `rgb(${base.map((b) => Math.round(Math.min(255, b * k))).join(',')})`;
  col.fillStyle = shade(1);
  col.fillRect(0, 0, size, size);
  hgt.fillStyle = 'rgb(160,160,160)';
  hgt.fillRect(0, 0, size, size);
  rou.fillStyle = 'rgb(140,140,140)';
  rou.fillRect(0, 0, size, size);
  const cut = (x: number, y: number, w: number, h: number, depth: number) => {
    const k = 1 - vary * 0.5 + r() * vary;
    col.fillStyle = shade(k);
    col.fillRect(x, y, w, h);
    const ro = 105 + r() * 90;
    rou.fillStyle = `rgb(${ro},${ro},${ro})`;
    rou.fillRect(x, y, w, h);
    const lv = 150 + r() * 26;
    hgt.fillStyle = `rgb(${lv},${lv},${lv})`;
    hgt.fillRect(x, y, w, h);
    if (depth > 0 && (w > size / 5 || h > size / 5 || r() < 0.42) && w > size / 24 && h > size / 24) {
      const f = 0.3 + r() * 0.4;
      if (w > h) {
        cut(x, y, w * f, h, depth - 1);
        cut(x + w * f, y, w * (1 - f), h, depth - 1);
      } else {
        cut(x, y, w, h * f, depth - 1);
        cut(x, y + h * f, w, h * (1 - f), depth - 1);
      }
      return;
    }
    hgt.strokeStyle = 'rgb(70,70,70)';
    hgt.lineWidth = size / 340;
    hgt.strokeRect(x, y, w, h);
    col.strokeStyle = 'rgba(20,22,26,0.42)';
    col.lineWidth = size / 512;
    col.strokeRect(x, y, w, h);
    // 留め具
    const step = size / 40;
    hgt.fillStyle = 'rgb(205,205,205)';
    if (w > step * 2 && h > step * 2 && r() < 0.65) {
      const m = size / 130;
      for (let i = m; i < w - m; i += step) for (const j of [m, h - m]) hgt.fillRect(x + i, y + j, 2, 2);
      for (let j = m; j < h - m; j += step) for (const i of [m, w - m]) hgt.fillRect(x + i, y + j, 2, 2);
    }
    if (r() < 0.16 && w > size / 12 && h > size / 12) {
      const q = Math.min(w, h) * 0.24;
      const px = x + w / 2, py = y + h / 2;
      hgt.fillStyle = 'rgb(188,188,188)';
      hgt.beginPath();
      hgt.roundRect(px - q, py - q * 0.7, q * 2, q * 1.4, q * 0.3);
      hgt.fill();
      hgt.stroke();
      col.beginPath();
      col.roundRect(px - q, py - q * 0.7, q * 2, q * 1.4, q * 0.3);
      col.stroke();
    }
  };
  cut(0, 0, size, size, 7);
  // うすい汚れと擦れ
  for (let i = 0; i < 260; i++) {
    const x = r() * size, y = r() * size, w = 1 + r() * 2.5, h = 20 + r() * 160;
    const g = col.createLinearGradient(0, y, 0, y + h);
    const a = 0.02 + r() * 0.06;
    g.addColorStop(0, `rgba(40,34,30,${a})`);
    g.addColorStop(1, 'rgba(40,34,30,0)');
    col.fillStyle = g;
    col.fillRect(x, y, w, h);
  }
  return { map: asTexture(cc, true), roughnessMap: asTexture(rc, false), normalMap: normalFromHeight(hgt, size, 2.2) };
}

/** しわの寄った断熱フィルム */
export function foil(seed: number, size = 512): THREE.Texture {
  const r = rng(seed);
  const [, g] = canvas(size);
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const x = r() * size, y = r() * size, s = 10 + r() * 60, a = r() * Math.PI * 2;
    const v = r() < 0.5 ? 255 : 0;
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]] as const) {
      g.fillStyle = `rgba(${v},${v},${v},0.10)`;
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.lineTo(x + ox + Math.cos(a) * s, y + oy + Math.sin(a) * s);
      g.lineTo(x + ox + Math.cos(a + 0.9) * s * 0.7, y + oy + Math.sin(a + 0.9) * s * 0.7);
      g.fill();
    }
  }
  return normalFromHeight(g, size, 5);
}

/** 太陽電池。1枚で約4 m四方 */
export function solarCells(size = 512): { map: THREE.Texture; roughnessMap: THREE.Texture } {
  const r = rng(5);
  const [c, g] = canvas(size);
  const [rc, ro] = canvas(size);
  g.fillStyle = '#9aa0a8';
  g.fillRect(0, 0, size, size);
  ro.fillStyle = 'rgb(150,150,150)';
  ro.fillRect(0, 0, size, size);
  const n = 8, s = size / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = 0.8 + r() * 0.4;
    g.fillStyle = `rgb(${9 * k},${15 * k},${40 * k})`;
    ro.fillStyle = 'rgb(56,56,56)';
    for (const q of [g, ro]) {
      q.beginPath();
      q.roundRect(x * s + 2, y * s + 2, s - 4, s - 4, s * 0.12);
      q.fill();
    }
    g.fillStyle = 'rgba(150,165,190,0.35)';
    for (let i = 1; i < 4; i++) g.fillRect(x * s + 2, y * s + (i * s) / 4, s - 4, 1);
  }
  return { map: asTexture(c, true, 16), roughnessMap: asTexture(rc, false) };
}

/** 文字や標識を書いた透明な板 */
export function label(text: string, opts: { color?: string; w?: number; h?: number; font?: string; bg?: string } = {}): THREE.CanvasTexture {
  const { color = '#23272e', w = 1024, h = 256, font = '700 170px "Hiragino Sans","Noto Sans CJK JP",sans-serif', bg } = opts;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // 長い文字は、画像からはみ出さない大きさに縮める
  const fit = Math.min(1, (w * 0.96) / g.measureText(text).width);
  g.setTransform(fit, 0, 0, fit, w / 2, h / 2);
  g.fillText(text, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
