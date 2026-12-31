import * as THREE from 'three/webgpu';
import { breathe, rng } from '../core/math';

/** 踏み跡をつける範囲（m） */
export const TRACKS = { x: -70, z: -140, size: 260 } as const;

type P = readonly [number, number];

/** 探査車が通った道 */
const ROADS: readonly (readonly P[])[] = [
  // 着陸場と基地のあいだ
  [[150, -62], [118, -44], [84, -22], [54, 2], [36, 16], [24, 28], [18, 44], [10, 58], [16, 66], [34, 66], [50, 66], [62, 68]],
  [[142, -58], [112, -36], [76, -20], [50, 6], [40, 22], [43, 42], [50, 58], [60, 66], [78, 70], [92, 74]],
  // 太陽電池とアンテナへ
  [[56, 0], [34, -14], [14, -26], [-8, -33], [-28, -32], [-40, -20], [-50, -8], [-52, 12], [-46, 34], [-26, 40], [-4, 38], [12, 42], [18, 50]],
  [[30, -16], [26, -30], [34, -40], [60, -39], [84, -36]],
];

/** 人がよく歩く道 */
const WALKS: readonly (readonly [readonly P[], number])[] = [
  [[[13, -12], [14.5, -4], [14, 3], [14.5, 11], [13, 18]], 9],
  [[[13, 18], [14, 24], [4, 29], [-10, 29], [-24, 26], [-40, 25]], 5],
  [[[14, 4], [22, 14], [30, 24], [33, 30]], 6],
  [[[33, 30], [44, 42], [53, 53], [60, 58]], 5],
  [[[13, -13], [18, -18], [22, -17]], 6],
  [[[-24, 26], [-44, 20], [-46, 0], [-43, -16], [-39, -21]], 3],
  [[[60, 58], [56, 58], [54, 53], [55, 48], [62, 47], [64, 53], [61, 57]], 4],
];

const curveOf = (pts: readonly P[]) => new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');

/** わだちと足跡の濃淡。0.5 が何もない地面で、小さいほど暗い */
export async function trackMap(px: number): Promise<THREE.DataTexture> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, px, px);
  g.scale(px / TRACKS.size, px / TRACKS.size);
  g.translate(-TRACKS.x, -TRACKS.z);
  const r = rng(77);
  const p = new THREE.Vector3(), d = new THREE.Vector3();

  const rut = (c: THREE.CatmullRomCurve3, off: number, w: number, style: string, dash?: number[]) => {
    const n = Math.ceil(c.getLength());
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      c.getPointAt(i / n, p);
      c.getTangentAt(i / n, d);
      const wob = 0.1 * Math.sin(i * 0.23 + off * 3);
      const x = p.x - d.z * (off + wob), z = p.z + d.x * (off + wob);
      if (i) g.lineTo(x, z);
      else g.moveTo(x, z);
    }
    g.lineWidth = w;
    g.strokeStyle = style;
    g.setLineDash(dash ?? []);
    g.stroke();
    g.setLineDash([]);
  };
  for (const road of ROADS) {
    const c = curveOf(road);
    for (let pass = 0; pass < 3; pass++) {
      await breathe();
      const shift = (r() - 0.5) * 1.5, a = 0.28 + 0.2 * r();
      for (const s of [-1.35, 1.35]) {
        // 両わきに押しのけられた砂、踏み固められた底、溝の跡
        rut(c, shift + s, 0.95, `rgba(170,170,170,${a * 0.5})`);
        rut(c, shift + s, 0.52, `rgba(70,70,70,${a})`);
        rut(c, shift + s, 0.46, `rgba(35,35,35,${a * 0.8})`, [0.18, 0.2]);
      }
    }
  }
  for (const [walk, times] of WALKS) {
    const c = curveOf(walk);
    const n = Math.floor(c.getLength() / 0.72);
    for (let k = 0; k < times; k++) {
      await breathe();
      const lane = (r() - 0.5) * 2.2, start = r();
      for (let i = 0; i < n; i++) {
        const u = Math.min(1, (i + start) / n);
        c.getPointAt(u, p);
        c.getTangentAt(u, d);
        const o = lane + (i % 2 ? 0.16 : -0.16) + (r() - 0.5) * 0.12;
        g.save();
        g.translate(p.x - d.z * o, p.z + d.x * o);
        g.rotate(Math.atan2(d.z, d.x) + (r() - 0.5) * 0.2);
        g.fillStyle = `rgba(48,48,48,${0.45 + r() * 0.3})`;
        g.beginPath();
        g.ellipse(0, 0, 0.19, 0.09, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }
  }
  await breathe();
  const src = g.getImageData(0, 0, px, px).data;
  await breathe();
  const out = new Uint8Array(px * px);
  for (let i = 0; i < out.length; i++) out[i] = src[i * 4]!;
  // 端は何もない地面にして、外側へ引き伸ばされても目立たないようにする
  for (let i = 0; i < px; i++) out[i] = out[i * px] = out[i * px + px - 1] = out[(px - 1) * px + i] = 128;
  const t = new THREE.DataTexture(out, px, px, THREE.RedFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
