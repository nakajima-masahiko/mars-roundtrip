import * as THREE from 'three/webgpu';
import type { Assets } from '../core/assets';
import { smooth } from '../core/math';
import { VALLES, type Planet } from './planet';

const COLS = 1025, ROWS = 385;
const R = 3_389_500;

/** 標高の強調倍率。画面にも表示する */
export const RELIEF = 1.5;

/** マリネリス峡谷の立体地形。惑星の mesh の子として置く（半径1の座標） */
export async function loadValles(assets: Assets, mars: Planet, step: number): Promise<THREE.Mesh> {
  const h = new Int16Array(await assets.buffer('valles_height.bin'));
  const { lon0, lon1, lat0, lat1 } = VALLES;
  const nx = (COLS - 1) / step + 1, ny = (ROWS - 1) / step + 1;
  const dir = (lon: number, lat: number, r: number, out: THREE.Vector3) => {
    const lo = lon * THREE.MathUtils.DEG2RAD, la = lat * THREE.MathUtils.DEG2RAD;
    return out.set(Math.cos(la) * Math.cos(lo) * r, Math.sin(la) * r, -Math.cos(la) * Math.sin(lo) * r);
  };
  const origin = dir((lon0 + lon1) / 2, (lat0 + lat1) / 2, 1, new THREE.Vector3());
  const pos = new Float32Array(nx * ny * 3);
  const v = new THREE.Vector3();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const u = i / (nx - 1), w = j / (ny - 1);
    // 端では球面に合わせて、継ぎ目を隠す
    const edge = smooth(u, 0, 0.05) * smooth(1 - u, 0, 0.05) * smooth(w, 0, 0.08) * smooth(1 - w, 0, 0.08);
    const z = h[j * step * COLS + i * step]! - 1500;
    dir(lon0 + (lon1 - lon0) * u, lat1 + (lat0 - lat1) * w, 1 + (z * RELIEF * edge + 600 * edge - 300) / R, v).sub(origin);
    pos.set([v.x, v.y, v.z], (j * nx + i) * 3);
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let k = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i;
    idx.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], k);
    k += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mars.terrainMaterial(origin));
  m.position.copy(origin);
  m.frustumCulled = false;
  mars.mesh.add(m);
  return m;
}
