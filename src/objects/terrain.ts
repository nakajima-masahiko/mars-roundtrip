import * as THREE from 'three/webgpu';
import { Fn, If, attribute, cameraPosition, float, mix, mx_noise_float, normalMap, positionWorld, smoothstep, texture, varying, vec2, vec3 } from 'three/tsl';
import { TRACKS, trackMap } from './tracks';
import { breathe, clamp, ease, rng, smooth } from '../core/math';
import type { Quality } from '../core/quality';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const GRID = 257;
/** 標高データの1目盛り（m）。範囲は基地を中心に約118 km四方 */
const CELL = (59_000 * 2) / (GRID - 1);

/** 着陸場の位置。x が東、z が南、y が上 */
export const PAD = { x: 165, z: -70, r: 27 } as const;

function lattice(seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const n = 256;
  const g = Float32Array.from({ length: n * n }, () => r() * 2 - 1);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = ease(x - xi), v = ease(y - yi);
    const at = (i: number, j: number) => g[((yi + j) & 255) * n + ((xi + i) & 255)]!;
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
}

/** 実際の標高に、解像度より細かい起伏とクレーターを足した地面の高さ */
export class HeightField {
  private readonly data: Int16Array;
  private readonly zero: number;
  private readonly noise = lattice(4);
  /** 500 m のます目ごとの、影響が及ぶクレーター */
  private readonly craters = new Map<number, { x: number; z: number; r: number }[]>();

  constructor(buffer: ArrayBuffer) {
    this.data = new Int16Array(buffer);
    const r = rng(31);
    for (let i = 0; i < 130; i++) {
      const a = r() * Math.PI * 2;
      const d = 190 + 3600 * r() ** 0.8;
      const c = { x: Math.cos(a) * d, z: Math.sin(a) * d, r: 5 + 60 * r() ** 4 + d * 0.004 };
      if (Math.hypot(c.x - PAD.x, c.z - PAD.z) > PAD.r + c.r * 3 && d > 150 + c.r * 2.5) this.place(c);
    }
    this.zero = this.dem(0, 0);
  }

  private place(c: { x: number; z: number; r: number }): void {
    const R = c.r * 3, cell = (v: number) => Math.floor(v / 500);
    for (let i = cell(c.x - R); i <= cell(c.x + R); i++) for (let j = cell(c.z - R); j <= cell(c.z + R); j++) {
      const key = i * 4096 + j, list = this.craters.get(key);
      if (list) list.push(c);
      else this.craters.set(key, [c]);
    }
  }

  private dem(x: number, z: number): number {
    const u = clamp(x / CELL + (GRID - 1) / 2, 1, GRID - 2.001), v = clamp(z / CELL + (GRID - 1) / 2, 1, GRID - 2.001);
    const i = Math.floor(u), j = Math.floor(v);
    const fx = u - i, fy = v - j;
    // 三次補間で、469 m おきのデータをなめらかにつなぐ
    const w = (t: number) => [((-t + 2) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((-3 * t + 4) * t + 1) * t / 2, ((t - 1) * t * t) / 2] as const;
    const wx = w(fx), wy = w(fy);
    let h = 0;
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
      h += this.data[Math.min(GRID - 1, j + b - 1) * GRID + Math.min(GRID - 1, i + a - 1)]! * wx[a]! * wy[b]!;
    }
    return h;
  }

  at(x: number, z: number): number {
    const d = Math.hypot(x, z);
    const pad = Math.hypot(x - PAD.x, z - PAD.z);
    const flat = Math.min(smooth(d, 70, 260), smooth(pad, PAD.r * 1.15, PAD.r * 3.4));
    let h = (this.dem(x, z) - this.zero) * smooth(d, 120, 1500);
    const n = this.noise;
    let b = n(x * 0.0041 + 9, z * 0.0041) * 5.5 + n(x * 0.013, z * 0.013 + 40) * 1.9;
    b += (n(x * 0.047 + 3, z * 0.047) * 0.5 + n(x * 0.13, z * 0.13 + 7) * 0.16) * (0.5 + 0.5 * flat);
    // 遠くの山肌には大きめの凹凸
    const far = smooth(d, 2500, 9000);
    if (far > 0) b += far * (n(x * 0.0017, z * 0.0017) * 34 + n(x * 0.0052, z * 0.0052) * 13);
    for (const c of (d < 6000 && this.craters.get(Math.floor(x / 500) * 4096 + Math.floor(z / 500))) || []) {
      const q = Math.hypot(x - c.x, z - c.z) / c.r;
      if (q > 3) continue;
      const bowl = q < 1 ? -0.34 * (1 - q * q) + 0.1 * q ** 6 : 0.1 * Math.exp(-(q - 1) * 3.1);
      b += bowl * c.r * 0.8;
    }
    h += b * (0.05 + 0.95 * flat);
    return h;
  }

  normal(x: number, z: number, e = 1.5): THREE.Vector3 {
    return new THREE.Vector3(this.at(x - e, z) - this.at(x + e, z), 2 * e, this.at(x, z - e) - this.at(x, z + e)).normalize();
  }
}

/** 砂紋と小石の模様（つなぎ目なし）。RG に傾き、B に明るさ */
function groundTile(size: number): THREE.DataTexture {
  const h = new Float32Array(size * size);
  const wave = (kx: number, ky: number, ph: number) => (x: number, y: number) => Math.sin(((kx * x + ky * y) / size) * Math.PI * 2 + ph);
  const w1 = wave(1, 2, 0.4), w2 = wave(3, -1, 2), w3 = wave(-2, 3, 4), w4 = wave(5, 4, 1);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const bend = 1.1 * w1(x, y) + 0.8 * w2(x, y) + 0.6 * w3(x, y) + 0.25 * w4(x, y);
    const s = Math.sin(((x * 13 + y * 3) / size) * Math.PI * 2 + bend * 1.6);
    const ridge = 1 - Math.pow(Math.abs(s * 0.5 - 0.5), 0.75);
    h[y * size + x] = ridge * (0.55 + 0.45 * w2(x + 40, y)) * 1.15;
  }
  const r = rng(8);
  const stones = Math.round((size * size) / 420);
  for (let i = 0; i < stones; i++) {
    const cx = r() * size, cy = r() * size, R = 1.2 + 6.5 * r() ** 5, amp = 0.35 + R * 0.26;
    const q = 0.7 + r() * 0.6;
    for (let y = -Math.ceil(R * 1.5); y <= R * 1.5; y++) for (let x = -Math.ceil(R * 1.5); x <= R * 1.5; x++) {
      const d = Math.hypot(x * q, y / q) / R;
      if (d >= 1) continue;
      const k = (((Math.floor(cy) + y + size) % size) * size + ((Math.floor(cx) + x + size) % size));
      h[k] = Math.max(h[k]!, h[k]! * 0.4 + amp * Math.sqrt(1 - d * d));
    }
  }
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4;
    const dx = (at(x - 1, y) - at(x + 1, y)) * 1.5, dy = (at(x, y - 1) - at(x, y + 1)) * 1.5;
    const l = 1 / Math.hypot(dx, dy, 1);
    out[o] = 127.5 + 127.5 * dx * l;
    out[o + 1] = 127.5 + 127.5 * dy * l;
    out[o + 2] = clamp(120 + at(x, y) * 52 + (r() - 0.5) * 26, 0, 255);
    out[o + 3] = 255;
  }
  const t = new THREE.DataTexture(out, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** ゆるやかな色むら（つなぎ目なし） */
function mottle(size: number): THREE.DataTexture {
  const r = rng(77);
  const layers = [4, 9, 19, 41].map((n) => ({ n, g: Float32Array.from({ length: n * n * 3 }, () => r()) }));
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) {
    let v = 0, a = 0.5;
    for (const { n, g } of layers) {
      const u = (x / size) * n, w = (y / size) * n;
      const i = Math.floor(u), j = Math.floor(w), fx = ease(u - i), fy = ease(w - j);
      const at = (p: number, q: number) => g[(((j + q) % n) * n + ((i + p) % n)) * 3 + c]!;
      v += a * ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy);
      a *= 0.55;
    }
    out[(y * size + x) * 4 + c] = clamp(v / 1.02, 0, 1) * 255;
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  const t = new THREE.DataTexture(out, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** 上空から見たときの、大小のクレーターと丘（つなぎ目なし）。RG に傾き、B に明るさ */
let craters: THREE.DataTexture | undefined;
/** 大小のクレーター。rg が法線、b が高さ。上空から見た地面と、軌道から見た火星で共用する */
export function craterMap(): THREE.DataTexture {
  if (!craters) throw new Error('先に loadCraters を待ってください');
  return craters;
}

let craterJob: Promise<void> | undefined;
export const loadCraters = (): Promise<void> => (craterJob ??= craterTile(512).then((t) => void (craters = t)));

async function craterTile(size: number): Promise<THREE.DataTexture> {
  const h = new Float32Array(size * size);
  const r = rng(58);
  const add = (cx: number, cy: number, reach: number, f: (d: number, a: number) => number) => {
    const n = Math.ceil(reach);
    for (let y = -n; y <= n; y++) for (let x = -n; x <= n; x++) {
      const d = Math.hypot(x, y);
      if (d >= reach) continue;
      const k = ((Math.floor(cy) + y + size * 4) % size) * size + ((Math.floor(cx) + x + size * 4) % size);
      h[k] = h[k]! + f(d, Math.atan2(y, x));
    }
  };
  // なだらかな丘
  for (let i = 0; i < 90; i++) {
    await breathe();
    const R = 18 + r() * 60, a = (r() - 0.5) * 5;
    add(r() * size, r() * size, R, (d) => a * (0.5 + 0.5 * Math.cos((d / R) * Math.PI)));
  }
  for (let i = 0; i < 210; i++) {
    await breathe();
    const R = 2 + 24 * r() ** 9 + 3 * r() ** 2;
    const fresh = 0.35 + 0.65 * r(), p = r() * 7;
    add(r() * size, r() * size, R * 2.2, (d, a) => {
      const q = (d / R) * (1 + 0.022 * Math.sin(a * 2 + p) + 0.014 * Math.sin(a * 5 + p * 2) + 0.008 * Math.sin(a * 11 + p * 3));
      const z = q < 1 ? -0.27 + 0.39 * (0.25 * q * q + 0.75 * q ** 5) : 0.12 * Math.exp(-(q - 1) * 4.2) * smooth(2.2 - q, 0, 0.6);
      return z * R * fresh * 0.9;
    });
  }
  // 画素の角が見えないように、少しぼかす
  for (let pass = 0; pass < 2; pass++) {
    await breathe();
    const c = h.slice();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const row = y * size, up = ((y + size - 1) % size) * size, dn = ((y + 1) % size) * size, l = (x + size - 1) % size, r1 = (x + 1) % size;
      h[row + x] = c[row + x]! * 0.36 + (c[row + l]! + c[row + r1]! + c[up + x]! + c[dn + x]!) * 0.16;
    }
  }
  await breathe();
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4;
    const dx = (at(x - 1, y) - at(x + 1, y)) * 0.9, dy = (at(x, y - 1) - at(x, y + 1)) * 0.9;
    const l = 1 / Math.hypot(dx, dy, 1);
    out[o] = 127.5 + 127.5 * dx * l;
    out[o + 1] = 127.5 + 127.5 * dy * l;
    out[o + 2] = clamp(128 + at(x, y) * 9, 0, 255);
    out[o + 3] = 255;
  }
  const t = new THREE.DataTexture(out, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export const SOIL: [number, number, number] = [0.385, 0.2, 0.108];

/** 基地を中心に、遠くほど粗くなる円形の格子 */
export async function createGround(field: HeightField, quality: Quality, wind: { storm: N; time: N }): Promise<THREE.Mesh> {
  const rings = quality.level === 'high' ? 330 : 230;
  const sectors = quality.level === 'high' ? 420 : 288;
  const r0 = 3, r1 = 57_500;
  const pos = new Float32Array((rings + 1) * sectors * 3);
  const nor = new Float32Array(pos.length);
  const worn = new Float32Array((rings + 1) * sectors);
  for (let i = 0; i <= rings; i++) {
    await breathe();
    const r = i === 0 ? 0 : r0 * Math.pow(r1 / r0, (i - 1) / (rings - 1));
    for (let j = 0; j < sectors; j++) {
      const a = ((j + (i % 2) * 0.5) / sectors) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const k = (i * sectors + j) * 3;
      const drop = (r * r) / (2 * 3_389_500);
      pos.set([x, field.at(x, z) - drop, z], k);
      const n = field.normal(x, z, clamp(r * 0.012, 0.6, 220));
      nor.set([n.x, n.y, n.z], k);
      // 人が踏み、噴射で掃かれた場所
      const pad = Math.hypot(x - PAD.x, z - PAD.z);
      worn[k / 3] = Math.max(1 - smooth(r, 26, 85), 1 - smooth(pad, PAD.r, PAD.r * 2.6));
    }
  }
  const idx = new Uint32Array(rings * sectors * 6);
  let q = 0;
  for (let i = 0; i < rings; i++) for (let j = 0; j < sectors; j++) {
    const a = i * sectors + j, b = i * sectors + ((j + 1) % sectors), c = a + sectors, d = b + sectors;
    idx.set(i % 2 ? [a, b, d, a, d, c] : [a, b, c, b, d, c], q);
    q += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('worn', new THREE.BufferAttribute(worn, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  // 接線の代わりに UV から法線マップの向きを決める
  const uv = new Float32Array((rings + 1) * sectors * 2);
  for (let i = 0; i < uv.length / 2; i++) uv.set([pos[i * 3]!, -pos[i * 3 + 2]!], i * 2);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

  await breathe();
  const tile = groundTile(quality.level === 'high' ? 1024 : 512);
  await breathe();
  const spots = mottle(256);
  const mat = new THREE.MeshLambertNodeMaterial();
  const p: N = positionWorld;
  const w: N = varying(attribute('worn', 'float') as N, 'vWorn');
  const dist: N = p.sub(cameraPosition).length();
  const tex = (s: number, r = 0): N => {
    const c = Math.cos(r), n = Math.sin(r);
    return texture(tile, vec2(p.x.mul(c).sub(p.z.mul(n)), p.x.mul(-n).sub(p.z.mul(c))).div(s)) as N;
  };
  const fine = tex(5.3, 0.4), mid = tex(37, 1.1);
  await breathe();
  await loadCraters();
  const pits = craterMap();
  await breathe();
  const aerial = (s: number, r: number): N => {
    const c = Math.cos(r), n = Math.sin(r);
    return texture(pits, vec2(p.x.mul(c).sub(p.z.mul(n)), p.x.mul(-n).sub(p.z.mul(c))).div(s)) as N;
  };
  const tracks = await trackMap(quality.level === 'low' ? 1024 : 2048);
  await breathe();
  // 大きさと向きの違う2枚を重ねて、くり返しを目立たなくする
  const pitA = aerial(1430, 0.7), pitB = aerial(6100, 2.3);
  const pitC = quality.level === 'low' ? undefined : aerial(390, 1.6);
  const high: N = smoothstep(120, 700, dist);
  mat.colorNode = Fn(() => {
    const big: N = texture(spots, p.xz.div(5200)).rgb;
    const q: N = vec2(p.x.mul(0.8).sub(p.z.mul(0.6)), p.x.mul(0.6).add(p.z.mul(0.8)));
    const small: N = mix(texture(spots, p.xz.div(310).add(0.3)).rgb, texture(spots, q.div(1870)).rgb, smoothstep(150, 600, dist).mul(0.85));
    const base: N = vec3(...SOIL).toVar();
    base.mulAssign(big.r.mul(0.75).add(small.g.mul(0.5)).add(0.4));
    // 明るい砂がたまった場所と、暗い岩盤が出た場所
    base.assign(mix(base, vec3(0.56, 0.35, 0.21), smoothstep(0.46, 0.66, small.b.mul(0.6).add(big.g.mul(0.5))).mul(0.55)));
    base.assign(mix(base, vec3(0.17, 0.1, 0.075), smoothstep(0.5, 0.66, big.b.mul(0.55).add(small.r.mul(0.5))).mul(0.72)));
    const near: N = smoothstep(90, 6, dist);
    base.mulAssign(mix(float(1), fine.b.mul(1.15).add(0.42), near.mul(0.75)));
    // 37 m ごとのくり返しは、上空から見ると格子に見えるので消す
    base.mulAssign(mix(mid.b.mul(0.5).add(0.75), float(1), smoothstep(150, 520, dist)));
    base.mulAssign(w.mul(0.14).oneMinus());
    // わだちと足跡
    base.mulAssign((texture(tracks, p.xz.sub(vec2(TRACKS.x, TRACKS.z)).div(TRACKS.size)) as N).r.sub(0.5).mul(1.5).add(1));
    base.mulAssign(mix(float(1), pitA.b.add(pitB.b).mul(0.75).add(0.25), high));
    if (pitC) base.mulAssign(mix(float(1), pitC.b.mul(1.1).add(0.45), high.mul(0.6)));
    // 砂嵐のとき、地面をはうように流れる砂の筋
    If(wind.storm.greaterThan(0.3), () => {
      const run: N = wind.time.mul(11);
      const bend: N = mx_noise_float(vec3(p.x.sub(run.mul(0.6)).div(23), p.z.div(17), 4)).mul(3.5);
      const s1: N = mx_noise_float(vec3(p.x.sub(run).div(13), p.z.add(bend).div(1.15), 1));
      const s2: N = mx_noise_float(vec3(p.x.sub(run.mul(1.5)).div(5.5), p.z.add(bend).div(0.42), 2));
      const gust: N = mx_noise_float(vec3(p.x.sub(run.mul(1.2)).div(38), p.z.div(30), 3)).mul(0.9).add(0.6).clamp(0, 1);
      const k: N = smoothstep(0.02, 0.6, s1.mul(0.7).add(s2.mul(0.45))).mul(gust).mul(smoothstep(110, 40, dist)).mul(smoothstep(0.3, 0.9, wind.storm));
      base.assign(mix(base, vec3(0.62, 0.4, 0.25), k.mul(0.75)));
    });
    return base;
  })();
  const a: N = mix(vec2(0.5) as N, fine.rg, smoothstep(70, 10, dist).mul(0.95).mul(w.mul(0.45).oneMinus()));
  const b: N = mix(vec2(0.5) as N, mid.rg, smoothstep(500, 60, dist).mul(0.42));
  const c: N = mix(vec2(0.5) as N, pitC ? pitA.rg.add(pitB.rg).add(pitC.rg.sub(0.5).mul(0.6)).sub(0.5) : pitA.rg.add(pitB.rg).sub(0.5), high.mul(0.7));
  const sum: N = a.add(b).add(c).sub(1);
  mat.normalNode = normalMap(vec3(sum, 1));
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

function rockGeometry(seed: number, detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = [lattice(seed), lattice(seed + 1), lattice(seed + 2)] as const;
  const r = rng(seed);
  // 平らに割れた面をいくつか入れて、角ばらせる
  const cuts = Array.from({ length: 9 }, () => ({ d: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), h: 0.62 + r() * 0.3 }));
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let R = 1 + 0.16 * (n[0](v.x * 1.7 + 9, v.y * 1.7 + 5) + n[1](v.y * 1.7 + 9, v.z * 1.7 + 5) + n[2](v.z * 1.7 + 9, v.x * 1.7 + 5));
    for (const c of cuts) {
      const k = v.dot(c.d);
      if (k * R > c.h) R = c.h / k;
    }
    R += 0.022 * (n[0](v.x * 9, v.z * 9) + n[1](v.y * 9, v.x * 9));
    p.setXYZ(i, v.x * R, v.y * R * 0.72, v.z * R);
  }
  g.computeVertexNormals();
  return g;
}

/** 岩。大きさは小さいものほど多い */
export async function createRocks(field: HeightField, density: number): Promise<THREE.Group> {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertNodeMaterial();
  const p: N = positionWorld;
  const spots = mottle(128);
  mat.colorNode = Fn(() => {
    const n: N = texture(spots, p.xz.add(p.y).div(3.1)).r;
    return vec3(0.235, 0.128, 0.082).mul(n.mul(1.1).add(0.5));
  })();
  const r = rng(12);
  const sets = [
    { detail: 3, count: 620, near: 8, far: 260, min: 0.2, max: 2.1, shadow: true },
    { detail: 1, count: 6500, near: 6, far: 330, min: 0.06, max: 0.5, shadow: false },
    { detail: 1, count: 2200, near: 200, far: 2600, min: 0.8, max: 6, shadow: false },
  ];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const [k, s] of sets.entries()) {
    for (let variant = 0; variant < 3; variant++) {
      await breathe();
      const n = Math.round((s.count * density) / 3);
      const geometry = rockGeometry(100 + k * 10 + variant * 3, s.detail);
      // 方角ごとに分けておき、画面に入らない岩は描かない
      const parts: THREE.Matrix4[][] = [[], [], [], [], [], []];
      let i = 0, guard = 0;
      while (i < n && guard++ < n * 20) {
        const a = r() * Math.PI * 2;
        const d = s.near + (s.far - s.near) * Math.sqrt(r());
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        const size = s.min + (s.max - s.min) * r() ** 5;
        // 基地と着陸場は片づけてある
        if (d < 58 + size * 20 && (size > 0.2 || r() < 0.75)) continue;
        if (Math.hypot(x - PAD.x, z - PAD.z) < PAD.r * 1.5) continue;
        if (Math.abs(z + x * 0.42) < 9 && x > 0 && x < PAD.x) continue;
        e.set((r() - 0.5) * 0.5, r() * 7, (r() - 0.5) * 0.5);
        const w = size * (0.75 + r() * 0.5);
        m.compose(new THREE.Vector3(x, field.at(x, z) + size * 0.16, z), q.setFromEuler(e), new THREE.Vector3(w, size * (0.6 + r() * 0.5), size));
        parts[Math.min(5, Math.floor((a / (Math.PI * 2)) * 6))]!.push(m.clone());
        i++;
      }
      for (const list of parts) {
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
        list.forEach((t, j) => mesh.setMatrixAt(j, t));
        mesh.computeBoundingSphere();
        mesh.castShadow = s.shadow;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }
  }
  return group;
}
