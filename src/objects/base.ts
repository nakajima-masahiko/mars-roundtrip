import * as THREE from 'three/webgpu';
import { Fn, float, attribute, mix, normalView, normalWorld, positionLocal, positionViewDirection, uniform, vec3, vec4, mx_noise_float } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { breathe, rng } from '../core/math';
import { label } from './surfaces';
import { Kit, boxGeo, latheGeo, tubeGeo } from './kit';
import type { HeightField } from './terrain';
import { PAD, SOIL } from './terrain';

/* eslint-disable @typescript-eslint/no-explicit-any */

const UP = -Math.PI / 2;

/** 温室の中心と長さ */
export const GREENHOUSE = { x: -30, z: 17, length: 26, r: 4.4 } as const;
export const RIG = { x: 58, z: 52, yaw: 0.4 } as const;
export const DISH = { x: -46, z: -26 } as const;

export interface Base {
  group: THREE.Group;
  dish: THREE.Group;
  /** 温室の明かりの強さ */
  setGrow(k: number): void;
  /** 氷を掘る軸の動き。t は秒 */
  setDrill(t: number): void;
}

/** 断面が半円のかまぼこ形。x方向に伸びる */
function vault(r: number, length: number, a0 = 0, a1 = Math.PI, seg = 24): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, length, seg, 6, true, a0 - Math.PI / 2, a1 - a0);
  g.rotateZ(Math.PI / 2);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * (length / 8), uv.getX(i) * ((a1 - a0) * r) / 8);
  return g;
}

function soilMaterial(): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial();
  m.colorNode = Fn(() => {
    const p: any = positionLocal;
    const n: any = mx_noise_float(p.mul(0.3)).mul(0.16).add(mx_noise_float(p.mul(2.9)).mul(0.13)).add(mx_noise_float(p.mul(11)).mul(0.16)).add(0.94);
    return vec3(...SOIL).mul(n);
  })();
  return m;
}

/** 土のうと砂をかぶせた、かまぼこ形の居住棟 */
function soilCover(r: number, length: number, seed: number): THREE.BufferGeometry {
  const seg = 40, nx = 28;
  const pos: number[] = [], idx: number[] = [];
  const rand = rng(seed);
  const ph = Array.from({ length: 8 }, () => rand() * 7);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= seg; j++) {
    const x = (i / nx - 0.5) * length;
    const a = (j / seg) * Math.PI;
    const lump = 0.16 * Math.sin(x * 1.1 + ph[0]! + a * 3) + 0.12 * Math.sin(x * 2.3 + ph[1]! - a * 5) + 0.09 * Math.sin(a * 11 + ph[2]! + x * 0.7);
    // 裾を広げて地面になじませる
    const foot = 1 + 0.42 * Math.pow(1 - Math.sin(a), 2.2);
    const R = r + lump;
    pos.push(x, Math.sin(a) * R - 0.25, Math.cos(a) * R * foot);
    if (i < nx && j < seg) {
      const k = i * (seg + 1) + j;
      idx.push(k, k + seg + 1, k + 1, k + 1, k + seg + 1, k + seg + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

type Crop = 'lettuce' | 'vine' | 'beet' | 'bean';
const CROPS: Record<Crop, { step: number; h: number; hue: number; light: number; leaves: number; size: number }> = {
  lettuce: { step: 0.42, h: 0.16, hue: 0.26, light: 0.18, leaves: 13, size: 0.29 },
  vine: { step: 0.62, h: 1.75, hue: 0.31, light: 0.13, leaves: 22, size: 0.36 },
  beet: { step: 0.4, h: 0.3, hue: 0.29, light: 0.16, leaves: 10, size: 0.42 },
  bean: { step: 0.55, h: 1.15, hue: 0.27, light: 0.18, leaves: 18, size: 0.3 },
};

/** 畝ごとに種類の違う作物。葉は中央の脈で折れて、先へ向かって垂れる */
function plants(seed: number, rows: { z: number; y: number; kind: Crop }[], length: number, grow: unknown): THREE.Mesh {
  const r = rng(seed);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3(), c = new THREE.Color();
  const leaf = (x: number, y: number, z: number, yaw: number, lift: number, size: number, width: number, hue: number, light: number) => {
    const o = pos.length / 3, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cells = [[0, 0.03], [0.25, 0.4], [0.5, 0.52], [0.8, 0.3], [1, 0.01]] as const;
    let px = 0, py = 0, ang = lift, last = 0;
    for (const [s, w] of cells) {
      px += Math.cos(ang) * (s - last) * size;
      py += Math.sin(ang) * (s - last) * size;
      ang -= 0.42;
      last = s;
      for (const e of [-1, 0, 1]) {
        const side = e * w * width * size, up = Math.abs(e) * w * size * 0.22;
        pos.push(x + cy * px - sy * side, y + py + up, z + sy * px + cy * side);
        // 根もとは陰、葉先と縁は明るい
        c.setHSL(hue + (r() - 0.5) * 0.02, 0.58, light * (0.4 + 0.75 * s + (e ? 0.12 : 0)));
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < cells.length - 1; i++) for (let j = 0; j < 2; j++) {
      const k = o + i * 3 + j;
      idx.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
    }
  };
  const berry = (x: number, y: number, z: number, size: number, ripe: number) => {
    const o = pos.length / 3, around = 10, down = 7;
    for (let i = 0; i <= down; i++) for (let j = 0; j < around; j++) {
      const b = (i / down) * Math.PI, a = (j / around) * Math.PI * 2;
      v.set(Math.sin(b) * Math.cos(a), Math.cos(b) * 0.94, Math.sin(b) * Math.sin(a)).multiplyScalar(size);
      pos.push(x + v.x, y + v.y, z + v.z);
      // へたの側は緑が残る
      c.setHSL(0.02 + (1 - ripe) * 0.2 + (i ? 0 : 0.2), 0.88, 0.2);
      col.push(c.r, c.g, c.b);
      if (i === down) continue;
      const p = o + i * around + j, q = o + i * around + ((j + 1) % around);
      idx.push(p, q, p + around, q, q + around, p + around);
    }
  };
  /** 上の棚から下げたひもと、それに巻きつく茎 */
  const stem = (x: number, y: number, z: number, h: number, top: number) => {
    for (const [r0, y1, lit] of [[0.016, h, 0.1], [0.005, top, 0.4]] as const) {
      const o = pos.length / 3;
      c.setHSL(0.24, lit > 0.2 ? 0.05 : 0.5, lit);
      for (const e of [0, y1]) for (let j = 0; j < 3; j++) {
        pos.push(x + Math.cos(j * 2.094) * r0, y + e, z + Math.sin(j * 2.094) * r0);
        col.push(c.r, c.g, c.b);
      }
      for (let j = 0; j < 3; j++) idx.push(o + j, o + 3 + j, o + ((j + 1) % 3), o + ((j + 1) % 3), o + 3 + j, o + 3 + ((j + 1) % 3));
    }
  };
  for (const row of rows) {
    const K = CROPS[row.kind];
    const tall = K.h > 0.8;
    for (let x = -length / 2 + 0.4; x < length / 2 - 0.3; x += K.step) for (const side of tall ? [-0.24, 0.24] : [-0.32, 0, 0.32]) {
      const bx = x + (r() - 0.5) * 0.12, bz = row.z + side + (r() - 0.5) * 0.08;
      const grown = 0.75 + r() * 0.4, spin = r() * 7;
      if (tall) stem(bx, row.y, bz, K.h * grown, (Math.abs(row.z) > 2 ? 2.68 : 3.63) - row.y);
      for (let i = 0; i < K.leaves; i++) {
        const u = (i + 0.5) / K.leaves;
        const yaw = spin + i * 2.4;
        const jitter = 0.8 + r() * 0.4;
        if (tall) leaf(bx, row.y + u * K.h * grown, bz, yaw, 0.55 + r() * 0.4, K.size * jitter * (1.15 - 0.55 * u), 0.75, K.hue, K.light * (0.6 + 0.6 * u));
        else leaf(bx, row.y + u * K.h * 0.5, bz, yaw, 0.35 + u * 1.0, K.size * jitter * (1.1 - 0.45 * u), row.kind === 'lettuce' ? 1.15 : 0.62, K.hue, K.light * (0.75 + 0.5 * u));
      }
      if (row.kind === 'vine') for (let i = 0; i < 5; i++) {
        const a = r() * 7;
        berry(bx + Math.cos(a) * 0.2, row.y + (0.25 + r() * 0.6) * K.h * grown, bz + Math.sin(a) * 0.2, 0.034 + r() * 0.016, r() ** 0.55);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62 });
  // 育成灯の光。葉が光を通すぶん、裏も少し明るい
  const n: any = normalWorld;
  m.emissiveNode = (attribute('color', 'vec3') as any).mul(vec3(0.95, 0.72, 0.88)).mul(n.y.abs().mul(0.5).add(0.3)).mul(grow as any);
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'crop';
  return mesh;
}

/** 機械を収めた箱。四隅の柱、波板の壁、扉、放熱口、屋根の機器が付く。中心の底が原点 */
function shelter(k: Kit, w: number, h: number, d: number): void {
  k.box('white', w - 0.12, h - 0.1, d - 0.12, { at: [0, h / 2 + 0.05, 0] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.box('hull', 0.14, h, 0.14, { at: [sx * (w / 2 - 0.07), h / 2 + 0.05, sz * (d / 2 - 0.07)] });
    for (const e of [0.12, h]) k.box('hullDark', 0.19, 0.17, 0.19, { at: [sx * (w / 2 - 0.08), e, sz * (d / 2 - 0.08)] });
    k.box('hullDark', 0.4, 0.3, 0.3, { at: [sx * (w / 2 - 0.3), -0.1, sz * (d / 2 - 0.25)] });
  }
  for (const s of [-1, 1]) for (const e of [0.12, h]) {
    k.box('hull', w - 0.2, 0.13, 0.12, { at: [0, e, s * (d / 2 - 0.06)] });
    k.box('hull', 0.12, 0.13, d - 0.2, { at: [s * (w / 2 - 0.06), e, 0] });
  }
  const door = Math.min(0.95, w * 0.3), ribs = Math.floor((w - 0.5) / 0.3);
  for (const s of [-1, 1]) {
    // 扉と放熱口のある所は、波板を抜く
    const open = s > 0 ? -w * 0.22 : w * 0.18, half = s > 0 ? door / 2 + 0.12 : w * 0.17 + 0.1;
    for (let i = 0; i <= ribs; i++) {
      const x = -w / 2 + 0.25 + (i / ribs) * (w - 0.5);
      if (Math.abs(x - open) > half) k.box('white', 0.12, h - 0.3, 0.07, { at: [x, h / 2 + 0.05, s * (d / 2 - 0.055)] });
    }
    const n = Math.floor((d - 0.5) / 0.3);
    for (let i = 0; i <= n; i++) k.box('white', 0.07, h - 0.3, 0.12, { at: [s * (w / 2 - 0.055), h / 2 + 0.05, -d / 2 + 0.25 + (i / n) * (d - 0.5)] });
  }
  const f = d / 2 - 0.05, dx = -w * 0.22, dh = Math.min(h - 0.35, 1.95);
  k.box('hullDark', door + 0.12, dh + 0.1, 0.05, { at: [dx, dh / 2 + 0.2, f] });
  k.box('hull', door, dh, 0.07, { at: [dx, dh / 2 + 0.19, f + 0.01] });
  k.rod('accent', [dx + door * 0.34, dh * 0.42, f + 0.1], [dx + door * 0.34, dh * 0.68, f + 0.1], 0.022, 8);
  k.box('lamp', 0.34, 0.06, 0.05, { at: [dx, dh + 0.32, f + 0.04] });
  k.box('dark', w * 0.34, h * 0.4, 0.05, { at: [w * 0.18, h * 0.58, -f] });
  for (let i = 0; i < 7; i++) k.box('metal', w * 0.34, 0.035, 0.09, { at: [w * 0.18, h * (0.41 + i * 0.057), -f - 0.02], rot: [0.6, 0, 0] });
  // 注意の帯と、壁を伝う配管
  for (const s of [-1, 1]) k.box('accent', 0.03, 0.16, d - 0.3, { at: [s * (w / 2 + 0.005), h * 0.8, 0] });
  k.rod('metal', [w / 2 + 0.07, 0, d * 0.28], [w / 2 + 0.07, h + 0.2, d * 0.28], 0.04, 10);
  k.rod('metal', [w / 2 + 0.07, h + 0.2, d * 0.28], [w * 0.2, h + 0.2, d * 0.28], 0.04, 10);
}

/** アルカディア基地 */
export async function createBase(field: HeightField): Promise<Base> {
  const group = new THREE.Group();
  const k = new Kit();
  const r = rng(503);
  const soil = soilMaterial();
  const y = (x: number, z: number) => field.at(x, z);
  const put = (x: number, z: number, yaw: number, fn: () => void, lift = 0) => k.at({ at: [x, y(x, z) + lift, z], rot: [0, yaw, 0] }, fn);

  // 居住棟3つ。端の壁だけが見え、残りは土の下
  const halls = [{ x: 0, z: -13, yaw: 0.12 }, { x: 3, z: 3, yaw: 0.0 }, { x: 1, z: 19, yaw: -0.1 }];
  halls.forEach((h, i) => {
    put(h.x, h.z, h.yaw, () => {
      for (const s of [-1, 1]) {
        k.at({ at: [s * 9.2, 0, 0], rot: [0, (s * Math.PI) / 2, 0] }, () => {
          k.add('hull', latheGeo([[4.4, -1.6], [4.4, 0.35], [4.0, 0.7], [0.01, 0.7]], 40));
          k.add('metal', latheGeo([[4.42, -0.1], [4.55, -0.08], [4.55, 0.22], [4.42, 0.25]], 40));
          k.box('hullDark', 2.3, 2.9, 0.3, { at: [0, 1.5, 0.85] });
          k.box('white', 1.7, 2.3, 0.16, { at: [0, 1.3, 1.02] });
          k.box('window', 0.52, 0.52, 0.1, { at: [0, 1.85, 1.08] });
          k.box('lamp', 2.3, 0.12, 0.16, { at: [0, 3.12, 1.02] });
          for (const e of [-2.75, 2.75]) {
            k.add('dark', tubeGeo(0.52, 0.52, 0.14, 24), { at: [e, 1.95, 0.75] });
            k.add('window', tubeGeo(0.4, 0.4, 0.2, 24), { at: [e, 1.95, 0.75] });
          }
          k.box('metal', 2.6, 0.12, 2.4, { at: [0, 0.12, 2.0] });
          for (const e of [-1.25, 1.25]) {
            k.rod('accent', [e, 0.1, 1.1], [e, 1.15, 1.1], 0.035);
            k.rod('accent', [e, 0.1, 3.1], [e, 1.15, 3.1], 0.035);
            k.rod('accent', [e, 1.15, 1.1], [e, 1.15, 3.1], 0.035);
          }
        });
      }
      // 屋根から出る天窓と換気塔
      for (const x of [-4.5, 3.6]) {
        k.add('hull', tubeGeo(0.8, 0.8, 1.6, 24), { at: [x, 5.3, 0.4], rot: [UP, 0, 0] });
        k.add('metal', tubeGeo(0.95, 0.95, 0.16, 24), { at: [x, 6.05, 0.4], rot: [UP, 0, 0] });
      }
      k.rod('metal', [0.6, 4.6, -1], [0.6, 8.8, -1], 0.06);
      k.add('red', new THREE.SphereGeometry(0.11, 8, 6), { at: [0.6, 8.85, -1] });
    });
    const cover = new THREE.Mesh(soilCover(5.15, 17.4, 40 + i), soil);
    cover.position.set(h.x, y(h.x, h.z), h.z);
    cover.rotation.y = h.yaw;
    cover.castShadow = cover.receiveShadow = true;
    group.add(cover);
  });

  // 中央の集会棟（二層のドーム）
  put(-17.5, 3, 0, () => {
    k.at({ rot: [UP, 0, 0] }, () => {
      const dome: [number, number][] = [[6.6, -0.4], [6.6, 3.1]];
      for (let i = 1; i <= 10; i++) dome.push([6.6 * Math.cos((i / 10) * 1.42), 3.1 + 4.1 * Math.sin((i / 10) * 1.42)]);
      k.add('hull', latheGeo(dome, 56));
      k.add('metal', latheGeo([[6.62, 2.95], [6.8, 2.98], [6.8, 3.28], [6.62, 3.3]], 56));
      k.add('accent', latheGeo([[6.61, 0.55], [6.64, 0.55], [6.64, 0.95], [6.61, 0.95]], 56));
      k.add('dark', latheGeo([[1.05, 7.05], [1.05, 7.75], [0.9, 7.85], [0.01, 7.85]], 24));
    });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      k.at({ rot: [0, a, 0] }, () => {
        k.box('dark', 1.6, 1.05, 0.14, { at: [0, 2.0, 6.58] });
        k.box('window', 1.36, 0.82, 0.2, { at: [0, 2.0, 6.58] });
        if (i % 2) k.box('metal', 0.09, 4.5, 0.12, { at: [0, 4.95, 5.35], rot: [-0.86, 0, 0] });
      });
    }
  });
  // 連絡通路
  const tunnel = (x0: number, z0: number, x1: number, z1: number, rad = 1.35) => {
    const L = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
    put((x0 + x1) / 2, (z0 + z1) / 2, yaw, () => {
      k.tube('hull', rad, rad, L, { at: [0, 1.15, 0] }, 24);
      for (let i = 0; i <= Math.floor(L / 1.6); i++) k.tube('hullDark', rad + 0.07, rad + 0.07, 0.16, { at: [0, 1.15, -L / 2 + 0.3 + i * 1.6] }, 24);
    });
  };
  tunnel(-11.5, 3, -7, 3);
  tunnel(-14, -2.3, -8, -11);
  tunnel(-14, 8.3, -9, 17);
  tunnel(-21, 8.6, -24, 13);
  await breathe();
  // 温室
  const G = GREENHOUSE;
  put(G.x, G.z, 0, () => {
    k.at({ at: [-4, 0, 0] }, () => {
      const half = G.length / 2;
      for (let i = 0; i <= 13; i++) {
        const x = -half + (i * G.length) / 13;
        k.add('white', new THREE.TorusGeometry(G.r, i % 13 ? 0.06 : 0.14, 8, 40, Math.PI), { at: [x, 0.5, 0], rot: [0, Math.PI / 2, 0] });
      }
      for (let j = 0; j <= 6; j++) {
        const a = (j / 6) * Math.PI;
        k.rod('white', [-half, Math.sin(a) * G.r + 0.5, Math.cos(a) * G.r], [half, Math.sin(a) * G.r + 0.5, Math.cos(a) * G.r], 0.05);
      }
      k.box('white', G.length + 0.5, 1.0, 0.4, { at: [0, 0.2, G.r] });
      k.box('white', G.length + 0.5, 1.0, 0.4, { at: [0, 0.2, -G.r] });
      k.box('hullDark', G.length, 0.12, G.r * 2, { at: [0, 0.22, 0] });
      for (const z of [-2.7, -0.9, 0.9, 2.7]) {
        k.box('white', G.length - 1.6, 0.62, 1.15, { at: [0, 0.6, z] });
        k.box('rubber', G.length - 1.8, 0.05, 0.98, { at: [0, 0.92, z] });
        const h = Math.abs(z) > 2 ? 2.75 : 3.7;
        k.box('metal', G.length - 2, 0.1, 0.22, { at: [0, h, z] });
      }
    });
  });
  const gx = G.x - 4, gy = y(G.x, G.z);
  const grow: any = uniform(1);
  const lampMat = new THREE.MeshBasicNodeMaterial();
  lampMat.colorNode = vec4(vec3(5.2, 3.3, 4.6).mul(grow), 1);
  for (const z of [-2.7, -0.9, 0.9, 2.7]) {
    const h = Math.abs(z) > 2 ? 2.68 : 3.63;
    const l = new THREE.Mesh(boxGeo(G.length - 2.2, 0.04, 0.12), lampMat);
    l.position.set(gx, gy + h, G.z + z);
    group.add(l);
  }
  await breathe();
  const crop = plants(9, [{ z: -2.7, y: 0.94, kind: 'bean' }, { z: -0.9, y: 0.94, kind: 'vine' }, { z: 0.9, y: 0.94, kind: 'beet' }, { z: 2.7, y: 0.94, kind: 'lettuce' }], G.length - 2, grow);
  crop.position.set(gx, gy, G.z);
  group.add(crop);
  // 正面からは透けて、斜めから見るほど空が映り込む膜
  const glass = new THREE.MeshPhysicalNodeMaterial({ color: 0xe8dfd2, roughness: 0.12, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const facing: any = (normalView as any).dot(positionViewDirection).abs();
  glass.opacityNode = facing.oneMinus().pow(3).mul(0.3).add(0.035);
  const shell = new THREE.Mesh(vault(G.r, G.length), glass);
  shell.position.set(gx, gy + 0.5, G.z);
  shell.renderOrder = 2;
  group.add(shell);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(G.r, 32, 0, Math.PI), glass);
    cap.position.set(gx + (s * G.length) / 2, gy + 0.5, G.z);
    cap.rotation.y = (s * Math.PI) / 2;
    cap.renderOrder = 2;
    group.add(cap);
  }
  await breathe();
  // 太陽電池の畑
  for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) {
    const x = -24 + j * 8.6 + (i % 2) * 2, z = -44 - i * 8.2;
    if (r() < 0.02) continue;
    put(x, z, 0, () => {
      const g = boxGeo(7.2, 0.07, 3.4);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * 2, uv.getY(v) * 2);
      k.add('solar', g, { at: [0, 1.35, 0], rot: [0.5, 0, 0] });
      for (const e of [-2.6, 2.6]) {
        k.rod('metal', [e, -0.3, -0.9], [e, 1.8, -0.9], 0.06);
        k.rod('metal', [e, -0.3, 0.9], [e, 0.85, 0.9], 0.06);
      }
    });
  }

  // 燃料製造装置とタンク。両端はなめらかな鏡板
  const tank: [number, number][] = [];
  for (let i = 0; i <= 9; i++) tank.push([Math.max(0.01, 2.05 * Math.sin((i / 18) * Math.PI)), 1.6 - 1.1 * Math.cos((i / 18) * Math.PI)]);
  for (let i = 9; i >= 0; i--) tank.push([Math.max(0.01, 2.05 * Math.sin((i / 18) * Math.PI)), 6.4 + 1.1 * Math.cos((i / 18) * Math.PI)]);
  put(36, 34, -0.35, () => {
    for (let i = 0; i < 3; i++) k.at({ at: [i * 5.2 - 5, 0, 0], rot: [UP, 0, 0] }, () => {
      k.add('hull', latheGeo(tank, 40));
      k.add('accent', latheGeo([[2.07, 3.6], [2.09, 3.6], [2.09, 4.2], [2.07, 4.2]], 40));
      for (let j = 0; j < 4; j++) k.at({ rot: [0, 0, j * 1.5708 + 0.78] }, () => k.rod('metal', [1.9, 0, 1.8], [2.3, 0, -0.3], 0.1));
    });
    k.at({ at: [1, 0.2, 6.2] }, () => shelter(k, 6.4, 3.05, 3.6));
    for (let i = 0; i < 3; i++) k.add('dark', tubeGeo(0.72, 0.72, 0.35, 24), { at: [-1.1 + i * 2.1, 3.4, 6.2], rot: [UP, 0, 0] });
    for (let i = 0; i < 3; i++) k.rod('metal', [i * 5.2 - 5, 0.7, 1.2], [i * 2 - 1, 0.7, 4.5], 0.12, 10);
    k.box('radiator', 0.06, 2.0, 4.8, { at: [5.4, 1.75, 6.2] });
    for (let i = 0; i <= 16; i++) k.box(i % 8 ? 'metal' : 'hullDark', i % 8 ? 0.16 : 0.22, 2.1, 0.05, { at: [5.4, 1.75, 3.8 + i * 0.3] });
    for (const h of [0.72, 2.8]) k.box('hullDark', 0.2, 0.1, 4.9, { at: [5.4, h, 6.2] });
    for (const z of [4.1, 8.3]) k.rod('metal', [5.4, -0.3, z], [5.4, 0.75, z], 0.06, 8);
  });
  await breathe();
  // 氷を掘る櫓。掘る軸と、切り出した氷は別に作る
  const R = RIG;
  put(R.x, R.z, R.yaw, () => {
    const top = 8.8, leg = (h: number) => 1.7 * (1 - (h / top) * 0.72);
    const corner = (h: number, i: number): [number, number, number] => {
      const s = leg(h), q = [[-s, -s], [s, -s], [s, s], [-s, s]] as const;
      return [q[i % 4]![0], h, q[i % 4]![1]];
    };
    const floors = [1.5, 3.3, 4.9, 6.3, 7.5, top];
    for (let i = 0; i < 4; i++) {
      k.rod('accent', corner(-0.3, i), corner(top, i), 0.085, 8);
      k.add('hullDark', tubeGeo(0.34, 0.34, 0.12, 14), { at: corner(0.06, i), rot: [UP, 0, 0] });
      floors.forEach((h, j) => {
        k.rod('accent', corner(h, i), corner(h, i + 1), 0.045);
        if (j) {
          k.rod('accent', corner(floors[j - 1]!, i), corner(h, i + 1), 0.028, 5);
          k.rod('accent', corner(floors[j - 1]!, i + 1), corner(h, i), 0.028, 5);
        }
      });
    }
    // 滑車、巻き上げ機、口元の台
    k.box('hullDark', 1.2, 0.35, 1.2, { at: [0, top + 0.1, 0] });
    k.add('metal', tubeGeo(0.32, 0.32, 0.16, 20), { at: [0, top + 0.45, -0.08] });
    for (const e of [-0.42, 0.42]) k.rod('metal', [e, 0.3, 0], [e, top, 0], 0.05, 8);
    k.box('hullDark', 1.9, 0.3, 1.9, { at: [0, 0.18, 0] });
    k.add('silver', tubeGeo(0.42, 0.34, 0.5, 20), { at: [0, 0.55, 0], rot: [UP, 0, 0] });
    k.add('metal', tubeGeo(0.3, 0.3, 0.9, 20), { at: [-1.5, 0.75, 0.45] });
    k.rod('metal', [-1.5, 1.05, 0.9], [-0.05, top + 0.7, 0], 0.014, 4);
    // 発電と制御の箱、ホース
    k.at({ at: [3.9, 0.08, -0.6] }, () => shelter(k, 2.6, 1.7, 1.9));
    k.box('hullDark', 2.0, 0.24, 1.3, { at: [3.9, 1.9, -0.6] });
    for (const [z0, dip] of [[-0.9, 0.1], [-0.55, 0.0], [-0.2, 0.16]] as const) {
      const pts = Array.from({ length: 11 }, (_, i) => {
        const u = i / 10;
        return [2.6 - u * 2.3, 0.62 - Math.sin(u * Math.PI) * (0.42 - dip) + u * 0.1, z0 * (1 - u) + Math.sin(u * 7) * 0.08] as [number, number, number];
      });
      for (let i = 0; i < 10; i++) k.rod('rubber', pts[i]!, pts[i + 1]!, 0.055, 7);
    }
    // 氷を載せるそり
    k.box('metal', 3.4, 0.1, 1.7, { at: [2.6, 0.42, 3.1] });
    for (const z of [2.4, 3.8]) {
      k.box('hullDark', 3.9, 0.1, 0.16, { at: [2.6, 0.08, z] });
      for (const x of [1.2, 2.6, 4.0]) k.rod('metal', [x, 0.08, z], [x, 0.42, z], 0.045);
      k.rod('accent', [0.95, 0.85, z + (z > 3 ? 0.12 : -0.12)], [4.25, 0.85, z + (z > 3 ? 0.12 : -0.12)], 0.035);
    }
    for (const [x, z] of [[1.0, 1.0], [-2.3, 2.4]] as const) {
      k.rod('metal', [x, -0.2, z], [x, 3.0, z], 0.045);
      k.box('hullDark', 0.5, 0.3, 0.16, { at: [x, 3.0, z] });
      k.box('lamp', 0.42, 0.22, 0.04, { at: [x, 3.0, z + 0.09] });
    }
  });
  const rig = new THREE.Group();
  rig.position.set(R.x, y(R.x, R.z), R.z);
  rig.rotation.y = R.yaw;
  group.add(rig);
  await breathe();
  // 切り出した氷。土がうすく混じって青白い
  const iceMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.28, metalness: 0 });
  iceMat.colorNode = Fn(() => {
    const p: any = positionLocal;
    const dirt: any = mx_noise_float(p.mul(vec3(2.1, 5.5, 2.1))).mul(0.7).add(mx_noise_float(p.mul(9)).mul(0.3));
    const c: any = mix(vec3(0.5, 0.68, 0.76), vec3(0.82, 0.9, 0.93), mx_noise_float(p.mul(3.3)).mul(0.5).add(0.5));
    return mix(c, vec3(...SOIL).mul(1.5), dirt.smoothstep(0.12, 0.55).mul(0.55));
  })();
  const blocks: THREE.BufferGeometry[] = [];
  for (const [x, h, z, w] of [[1.5, 0, 2.75, 0.8], [2.4, 0, 2.8, 0.72], [3.35, 0, 2.72, 0.84], [1.55, 0, 3.5, 0.74], [2.5, 0, 3.52, 0.82], [3.5, 0, 3.5, 0.7], [1.95, 1, 3.1, 0.76], [2.95, 1, 3.15, 0.7]] as const) {
    const g = new RoundedBoxGeometry(w, 0.62, 0.62, 2, 0.06);
    g.rotateY((r() - 0.5) * 0.3).translate(x, 0.79 + h * 0.63, z);
    blocks.push(g);
  }
  const ice = new THREE.Mesh(mergeGeometries(blocks), iceMat);
  ice.castShadow = ice.receiveShadow = true;
  rig.add(ice);
  // 掘りくずの山
  const heap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), soilMaterial());
  heap.scale.set(1.9, 0.75, 1.4);
  heap.position.set(-3, -0.08, 0.2);
  heap.castShadow = heap.receiveShadow = true;
  rig.add(heap);
  await breathe();
  // 回りながら下がる軸
  const S = new Kit();
  S.box('hullDark', 1.15, 0.9, 0.8, { at: [0, 0, 0] });
  S.box('white', 0.8, 0.5, 0.3, { at: [0, 0.05, 0.5] });
  S.box('lamp', 0.16, 0.1, 0.04, { at: [0.25, 0.1, 0.67] });
  const head = S.build();
  const T = new Kit();
  T.rod('metal', [0, -7, 0], [0, -0.4, 0], 0.1, 12);
  for (let i = 0; i < 110; i++) {
    const a = i * 0.42, b = a + 0.42, h = -6.6 + i * 0.035, h2 = h + 0.035;
    T.rod('silver', [Math.cos(a) * 0.2, h, Math.sin(a) * 0.2], [Math.cos(b) * 0.2, h2, Math.sin(b) * 0.2], 0.045, 5);
  }
  const string = T.build();
  rig.add(head, string);
  await breathe();
  // 物資の箱
  for (let i = 0; i < 15; i++) {
    const x = 17 + r() * 13, z = -23 + r() * 12;
    put(x, z, r() * 3, () => {
      const mat = r() < 0.6 ? 'white' : r() < 0.5 ? 'accent' : 'hullDark';
      const w = 1.2 + r() * 1.3, h = 1.1 + r() * 0.5, d = 1.2 + r();
      k.box(mat, w, h, d, { at: [0, 0.6, 0] });
      const edge = mat === 'hullDark' ? 'metal' : 'hullDark';
      for (const e of [-1, 1]) {
        k.box(edge, 0.09, h + 0.05, d + 0.05, { at: [e * w * 0.3, 0.6, 0] });
        k.box(edge, w + 0.05, 0.08, d + 0.05, { at: [0, 0.6 + e * (h / 2 - 0.06), 0] });
      }
      k.box('metal', 0.3, 0.12, d + 0.1, { at: [0, 0.75, 0] });
    });
  }
  // 先に着いた無人の貨物着陸機
  for (const [x, z] of [[96, 62], [122, 96]] as const) put(x, z, r() * 6, () => {
    k.at({ rot: [UP, 0, 0] }, () => {
      k.add('hull', latheGeo([[3.6, 2.2], [3.75, 2.6], [3.75, 8.2], [3.2, 9.6], [1.4, 10.7], [0.01, 10.9]], 48));
      k.add('heat', latheGeo([[0.01, 1.75], [3.3, 1.85], [3.6, 2.2]], 48));
      k.add('accent', latheGeo([[3.76, 6.6], [3.79, 6.6], [3.79, 7.1], [3.76, 7.1]], 48));
      for (let j = 0; j < 4; j++) k.at({ rot: [0, 0, j * 1.5708] }, () => {
        k.rod('metal', [3.4, 0, 2.6], [5.6, 0, 0.1], 0.16, 8);
        k.rod('metal', [3.4, 0, 5], [5.6, 0, 0.1], 0.08, 8);
        k.add('hullDark', latheGeo([[0.01, -0.1], [0.8, 0], [0.8, 0.12], [0.01, 0.2]], 20), { at: [5.6, 0, 0] });
      });
    });
    k.box('hullDark', 2.6, 3, 0.2, { at: [0, 4.2, 3.72] });
    k.box('metal', 2.4, 0.12, 5.4, { at: [0, 1.4, 6.1], rot: [0.5, 0, 0] });
  });
  await breathe();
  // 着陸場。焼き固めた地面と誘導灯
  const padMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  padMat.colorNode = Fn(() => {
    const p: any = positionLocal;
    const d: any = p.xz.length();
    const n: any = mx_noise_float(p.mul(0.6)).mul(0.3).add(mx_noise_float(p.mul(3.1)).mul(0.2)).add(0.85);
    const ring: any = d.sub(PAD.r * 0.62).abs().smoothstep(0.42, 0.34);
    const burn: any = d.smoothstep(15, 2).mul(0.55).oneMinus();
    return vec3(0.215, 0.145, 0.11).mul(n).mul(burn).add(vec3(0.62, 0.55, 0.47).mul(ring).mul(n).mul(0.75));
  })();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(PAD.r, PAD.r + 1.4, 0.7, 72), padMat);
  disc.position.set(PAD.x, y(PAD.x, PAD.z) - 0.12, PAD.z);
  disc.receiveShadow = true;
  group.add(disc);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = PAD.x + Math.cos(a) * (PAD.r + 1.2), z = PAD.z + Math.sin(a) * (PAD.r + 1.2);
    put(x, z, 0, () => {
      k.rod('metal', [0, -0.2, 0], [0, 0.6, 0], 0.07);
      k.add('lamp', new THREE.SphereGeometry(0.13, 8, 6), { at: [0, 0.66, 0] });
    });
  }

  // 通路の杭と灯り
  for (let i = 1; i < 9; i++) for (const s of [-1, 1]) {
    const u = i / 9;
    const x = 26 + (PAD.x - PAD.r - 30) * u, z = -x * 0.42 + s * 5.5;
    put(x, z, 0, () => {
      k.rod('accent', [0, -0.2, 0], [0, 1.1, 0], 0.03);
      k.add('lamp', new THREE.SphereGeometry(0.06, 6, 5), { at: [0, 1.13, 0] });
    });
  }
  // アンテナの台
  put(DISH.x, DISH.z, 0, () => {
    k.at({ rot: [UP, 0, 0] }, () => k.add('hull', latheGeo([[2.4, -0.4], [2.3, 0.6], [1.0, 1.0], [0.85, 4.6]], 36)));
    k.at({ at: [4.6, 0, 0.8] }, () => {
      shelter(k, 3, 2.3, 2.2);
      k.box('hullDark', 1.1, 0.42, 0.9, { at: [-0.5, 2.55, -0.3] });
      k.add('metal', tubeGeo(0.3, 0.3, 0.06, 20), { at: [-0.5, 2.79, -0.3], rot: [UP, 0, 0] });
      k.rod('metal', [1.1, 2.3, -0.8], [1.1, 4.1, -0.8], 0.025);
      k.add('red', new THREE.SphereGeometry(0.06, 8, 6), { at: [1.1, 4.13, -0.8] });
    });
  });
  group.add(k.build());

  const D = new Kit();
  const bowl: [number, number][] = [];
  for (let i = 0; i <= 14; i++) bowl.push([(i / 14) * 5.6, (i / 14) ** 2 * 1.9]);
  D.add('white', latheGeo(bowl, 64));
  // 裏側の骨組み
  D.add('metal', latheGeo(bowl.slice(3).map(([r, z]) => [r, z - 0.05] as [number, number]), 64));
  for (let i = 0; i < 16; i++) D.at({ rot: [0, 0, (i / 16) * Math.PI * 2] }, () => {
    for (let j = 1; j < 14; j++) {
      const [r0, z0] = bowl[j]!, [r1, z1] = bowl[j + 1]!;
      D.rod('white', [r0, 0, z0 - 0.12], [r1, 0, z1 - 0.12], 0.055, 5);
      const d0 = 0.75 * (1 - j / 14), d1 = 0.75 * (1 - (j + 1) / 14);
      D.rod('metal', [r0, 0, z0 - 0.15 - d0], [r1, 0, z1 - 0.15 - d1], 0.04, 5);
      if (j % 2) D.rod('metal', [r0, 0, z0 - 0.15 - d0], [r1, 0, z1 - 0.12], 0.028, 4);
    }
  });
  for (const [R, z] of [[2.4, 0.18], [4.0, 0.82]] as const) D.add('white', new THREE.TorusGeometry(R, 0.05, 6, 64), { at: [0, 0, z] });
  D.add('metal', latheGeo([[5.55, 1.86], [5.72, 1.86], [5.72, 2.02], [5.55, 2.02]], 56));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    D.rod('metal', [Math.cos(a) * 4.4, Math.sin(a) * 4.4, 1.2], [0, 0, 4.7], 0.07);
  }
  D.add('hullDark', tubeGeo(0.36, 0.5, 0.7, 20), { at: [0, 0, 4.7] });
  D.box('hullDark', 1.7, 1.7, 1.5, { at: [0, 0, -0.8] });
  const dish = new THREE.Group();
  dish.add(D.build());
  dish.position.set(DISH.x, y(DISH.x, DISH.z) + 5.6, DISH.z);
  dish.rotation.order = 'YXZ';
  group.add(dish);

  const setDrill = (t: number): void => {
    // 12秒で 2.4 m 掘り下げ、すばやく引き上げる
    const u = (((t / 14) % 1) + 1) % 1;
    const down = u < 0.82 ? u / 0.82 : 1 - (u - 0.82) / 0.18;
    head.position.y = string.position.y = 7.1 - 2.4 * (down * down * (3 - 2 * down));
    string.rotation.y = -t * 5;
  };
  setDrill(0);

  return { group, dish, setDrill, setGrow: (v) => void (grow.value = v) };
}

export interface Rover {
  group: THREE.Group;
  wheels: THREE.Object3D[];
}

/** 与圧式の探査車。進行方向は +z、長さ約6.5 m */
export function createRover(): Rover {
  const k = new Kit();
  // 与圧された胴。前の上半分はガラスで、運転席が見える
  const nose = [[1.5, 1.5], [1.46, 1.9], [1.34, 2.3], [1.16, 2.62], [0.86, 2.86], [0.4, 2.98], [0.01, 3.0]] as const;
  const open = 1.75, up = Math.PI - open / 1, wide = open * 2;
  k.at({ at: [0, 1.95, 0], scale: [1, 0.92, 1] }, () => {
    k.add('hull', latheGeo([[1.05, -2.7], [1.42, -2.35], [1.5, -1.8], [1.5, 1.5]], 40));
    k.add('hull', latheGeo(nose, 24, up + wide, Math.PI * 2 - wide));
    k.add('glass', latheGeo(nose, 32, up, wide));
    k.add('hullDark', latheGeo([[0.01, -2.72], [1.05, -2.7]], 40));
    // 窓の枠
    for (const [r, z] of [[1.5, 1.5], [1.34, 2.3]] as const) k.add('hullDark', latheGeo([[r - 0.03, z - 0.05], [r + 0.025, z - 0.04], [r + 0.025, z + 0.04], [r - 0.03, z + 0.05]], 32, up, wide));
    for (const i of [0, 0.36, 0.64, 1]) {
      const a = up + wide * i;
      nose.slice(1).forEach(([r, z], j) => {
        const [r0, z0] = nose[j]!;
        k.rod('hullDark', [Math.sin(a) * r0, -Math.cos(a) * r0, z0], [Math.sin(a) * r, -Math.cos(a) * r, z], 0.032, 6);
      });
    }
    // 運転席。奥の壁の明かりが、二人の影を浮かび上がらせる
    k.add('cream', latheGeo([[1.47, 1.2], [0.01, 1.21]], 32));
    k.add('cream', latheGeo([[1.475, 1.5], [1.47, 1.2]], 32));
    k.box('window', 1.7, 0.16, 0.03, { at: [0, 1.0, 1.24] });
    k.box('window', 0.5, 0.34, 0.03, { at: [0, 0.45, 1.24] });
    k.box('dark', 0.74, 1.5, 0.02, { at: [0, -0.05, 1.215] });
    k.box('dark', 2.3, 0.05, 1.5, { at: [0, -0.86, 1.95] });
    k.box('hullDark', 1.9, 0.4, 0.3, { at: [0, -0.52, 2.42] });
    k.box('dark', 1.9, 0.07, 0.46, { at: [0, -0.27, 2.36], rot: [0.25, 0, 0] });
    for (const x of [-0.5, 0, 0.5]) k.box('dark', 0.34, 0.14, 0.02, { at: [x, -0.16, 2.46], rot: [-0.35, 0, 0] });
    for (const x of [-0.5, 0.5]) {
      k.add('fabric', new RoundedBoxGeometry(0.5, 0.12, 0.5, 2, 0.04), { at: [x, -0.4, 1.62] });
      k.add('fabric', new RoundedBoxGeometry(0.48, 0.8, 0.12, 2, 0.05), { at: [x, 0.08, 1.37] });
      k.box('metal', 0.1, 0.4, 0.1, { at: [x, -0.64, 1.62] });
    }
  });
  k.at({ at: [0, 1.95, 0] }, () => {
    for (const s of [-1, 1]) {
      k.box('dark', 0.12, 0.62, 0.92, { at: [s * 1.45, 0.3, 0.55] });
      k.box('window', 0.16, 0.46, 0.74, { at: [s * 1.45, 0.3, 0.55] });
      k.box('accent', 0.05, 0.2, 3.6, { at: [s * 1.49, -0.18, -0.35] });
      k.box('metal', 0.22, 0.5, 1.9, { at: [s * 1.5, -0.62, -0.6] });
      // 車輪の泥よけ
      k.add('hullDark', new RoundedBoxGeometry(0.62, 0.06, 5.7, 2, 0.02), { at: [s * 1.62, -0.52, 0] });
      for (const x of [0.3, 0.72]) k.add('lamp', tubeGeo(0.13, 0.13, 0.12, 16), { at: [s * x, 1.5 - x * 0.16, 1.62] });
      // 前の灯り
      k.add('dark', new RoundedBoxGeometry(0.5, 0.3, 0.2, 2, 0.05), { at: [s * 0.82, -0.86, 2.86] });
      k.add('lamp', tubeGeo(0.1, 0.1, 0.05, 16), { at: [s * 0.94, -0.86, 2.97] });
      k.add('lamp', tubeGeo(0.07, 0.07, 0.05, 16), { at: [s * 0.72, -0.86, 2.97] });
      k.rod('metal', [s * 0.45, -0.7, 2.5], [s * 0.45, -1.1, 3.05], 0.04, 8);
    }
    // 前の受け棒と巻き上げ機
    k.rod('accent', [-1.05, -1.1, 3.05], [1.05, -1.1, 3.05], 0.055, 10);
    k.box('hullDark', 2.2, 0.24, 0.3, { at: [0, -0.92, 2.7] });
    k.add('metal', tubeGeo(0.12, 0.12, 0.5, 16), { at: [-0.25, -0.86, 2.92], rot: [0, Math.PI / 2, 0] });
    k.box('metal', 1.9, 0.07, 0.07, { at: [0, 1.38, 1.56] });
    k.box('solar', 2.1, 0.05, 2.7, { at: [0, 1.46, -0.4] });
    k.rod('metal', [0.85, 1.3, -2.1], [0.85, 3.2, -2.1], 0.03);
    k.add('red', new THREE.SphereGeometry(0.06, 8, 6), { at: [0.85, 3.22, -2.1] });
    k.box('hull', 1.5, 1.7, 0.3, { at: [0, 0.05, -2.75] });
  });
  k.box('hullDark', 2.1, 0.34, 5.2, { at: [0, 1.0, 0] });
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  for (const s of [-1, 1]) for (const z of [-2.05, 0, 2.05]) {
    k.rod('metal', [s * 0.9, 1.0, z], [s * 1.55, 0.64, z], 0.1, 8);
    const w = new Kit();
    w.at({ rot: [0, Math.PI / 2, 0] }, () => {
      w.add('rubber', latheGeo([[0.52, -0.27], [0.62, -0.25], [0.645, 0], [0.62, 0.25], [0.52, 0.27]], 32));
      w.add('metal', latheGeo([[0.1, -0.2], [0.5, -0.14], [0.52, -0.27], [0.52, 0.27], [0.5, 0.14], [0.1, 0.2]], 24));
      w.add('hullDark', tubeGeo(0.13, 0.13, 0.46, 12));
      for (let i = 0; i < 6; i++) w.at({ rot: [0, 0, (i / 6) * Math.PI * 2] }, () => w.box('hullDark', 0.3, 0.05, 0.36, { at: [0.27, 0, 0] }));
      for (let i = 0; i < 20; i++) w.at({ rot: [0, 0, (i / 20) * Math.PI * 2] }, () => w.box('rubber', 0.05, 0.05, 0.5, { at: [0.645, 0, 0] }));
    });
    const g = w.build();
    g.position.set(s * 1.62, 0.65, z);
    group.add(g);
    wheels.push(g);
  }
  group.add(k.build());
  return { group, wheels };
}

export interface Astronaut {
  group: THREE.Group;
  /** 歩く動き。phase は歩幅の位相、amount は動きの大きさ */
  pose(phase: number, amount: number): void;
  /** 左腕を上げて前を指す。0で下ろす */
  point(k: number): void;
  /** 左腕を上げて手を振る。pose のあとに呼ぶ */
  wave(t: number, k: number): void;
  /** はしごの上り下り。phase は1段ごとに π 進む */
  climb(phase: number): void;
  /** 身ぶりをまじえて話す。pose のあとに呼ぶ */
  speak(t: number, k: number): void;
  /** 両手で胸の前に物を持つ。k で高く掲げる。返すのは手のあいだの高さと奥行き */
  carry(k: number): readonly [number, number];
}

/** 摘んだトマト1つと、腕にかけたかご */
export function createHarvest(): { tomato: THREE.Group; basket: THREE.Group } {
  const red = new THREE.MeshStandardNodeMaterial({ color: 0xc22a12, roughness: 0.28 }), green = new THREE.MeshStandardNodeMaterial({ color: 0x3f6b24, roughness: 0.8 });
  const ball = new THREE.SphereGeometry(0.036, 24, 18), star = new THREE.ConeGeometry(0.0045, 0.028, 5);
  const one = () => {
    const g = new THREE.Group(), b = new THREE.Mesh(ball, red);
    b.scale.set(1, 0.86, 1);
    g.add(b);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(star, green);
      s.position.set(Math.cos(i * 1.257) * 0.012, 0.0315, Math.sin(i * 1.257) * 0.012);
      s.rotation.set(Math.sin(i * 1.257) * 1.35, 0, -Math.cos(i * 1.257) * 1.35);
      g.add(s);
    }
    return g;
  };
  const tomato = one();
  tomato.position.set(-0.032, -0.325, 0.012);
  const k = new Kit(), basket = new THREE.Group();
  k.add('wood', latheGeo([[0.01, 0], [0.12, 0.0], [0.155, 0.13], [0.147, 0.13], [0.113, 0.012], [0.01, 0.012]], 28), { rot: [UP, 0, 0] });
  for (const h of [0.02, 0.07, 0.125]) k.add('cream', new THREE.TorusGeometry(0.122 + h * 0.26, 0.007, 8, 36), { at: [0, h, 0], rot: [UP, 0, 0] });
  k.add('wood', new THREE.TorusGeometry(0.146, 0.009, 8, 36, Math.PI), { at: [0, 0.125, 0], rot: [0, 0.3, 0] });
  basket.add(k.build());
  for (const [x, h, z] of [[0.05, 0.09, 0.03], [-0.05, 0.09, 0.04], [0, 0.09, -0.06], [-0.01, 0.135, 0.01], [0.08, 0.1, -0.04]] as const) {
    const t = one();
    t.position.set(x, h, z);
    t.rotation.set(x * 9, 0, z * 12);
    basket.add(t);
  }
  basket.position.set(-0.24, 0.9, 0.3);
  return { tomato, basket };
}

/** 掘り出したばかりの、筒形の氷。長さ0.72 m、軸は x */
export function createIceCore(): THREE.Mesh {
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.2, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 });
  const p: any = positionLocal;
  // 降り積もった層が縞になり、ところどころに砂が混じる
  const band: any = mx_noise_float(vec3(p.x.mul(26), p.y.mul(3), p.z.mul(3)));
  const bubble: any = mx_noise_float(p.mul(95)).smoothstep(0.25, 0.6);
  const dirt: any = mx_noise_float(vec3(p.x.mul(11).add(4), p.y.mul(9), p.z.mul(9))).smoothstep(0.22, 0.6);
  // 正面は奥まで透けて暗く、縁は明るい。ひびが白く走る
  const deep: any = normalView.dot(positionViewDirection).clamp(0, 1).pow(1.4);
  const crack: any = float(1).sub(mx_noise_float(vec3(p.x.mul(9), p.y.mul(17), p.z.mul(17)).add(7)).abs().mul(14)).max(0).pow(2);
  const layer: any = band.smoothstep(-0.25, 0.3);
  const ice: any = mix(vec3(0.74, 0.88, 0.94), mix(vec3(0.05, 0.17, 0.24), vec3(0.3, 0.52, 0.62), layer), deep.mul(0.92)).add(bubble.mul(0.12)).add(crack.mul(0.3));
  mat.colorNode = mix(ice, vec3(...SOIL).mul(1.4), dirt.mul(0.6));
  // 裏から透ける光
  mat.emissiveNode = mix(vec3(0.02, 0.09, 0.13), vec3(0.07, 0.17, 0.21), layer).add(float(1).sub(deep).mul(0.1)).mul(float(1).sub(dirt.mul(0.8)));
  const g = latheGeo([[0.001, -0.36], [0.05, -0.36], [0.058, -0.352], [0.059, -0.1], [0.057, -0.095], [0.0585, -0.09], [0.0585, 0.17], [0.056, 0.176], [0.059, 0.182], [0.058, 0.352], [0.05, 0.36], [0.001, 0.36]], 36);
  g.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

/** 船外活動服の乗員。身長約1.85 m、正面は +z */
export function createAstronaut(accent = true): Astronaut {
  const group = new THREE.Group();
  const body = new Kit();
  const rounded = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);
  // 硬い胴体と、やわらかい腰まわり
  body.at({ rot: [UP, 0, 0] }, () => {
    body.add('white', latheGeo([[0.01, 1.04], [0.19, 1.06], [0.235, 1.16], [0.25, 1.32], [0.22, 1.45], [0.165, 1.52], [0.01, 1.53]], 28), { scale: [1.04, 0.8, 1] });
    body.add('fabric', latheGeo([[0.01, 0.86], [0.17, 0.87], [0.215, 0.95], [0.2, 1.02], [0.21, 1.07], [0.01, 1.09]], 28), { scale: [1.02, 0.84, 1] });
    body.add('metal', latheGeo([[0.205, 1.03], [0.222, 1.035], [0.222, 1.065], [0.205, 1.07]], 28), { scale: [1.02, 0.84, 1] });
    body.add('metal', latheGeo([[0.13, 1.505], [0.17, 1.51], [0.17, 1.555], [0.13, 1.56]], 28));
  });
  body.add('white', rounded(0.44, 0.62, 0.2, 0.07), { at: [0, 1.3, -0.27] });
  body.add('white', rounded(0.34, 0.2, 0.17, 0.05), { at: [0, 1.05, -0.255] });
  body.add('hullDark', rounded(0.3, 0.13, 0.03, 0.012), { at: [0, 1.44, -0.375] });
  body.box('accent', 0.44, 0.035, 0.012, { at: [0, 1.26, -0.371] });
  for (const s of [-1, 1]) {
    body.rod('metal', [s * 0.13, 1.0, -0.33], [s * 0.13, 1.2, -0.365], 0.014);
    // 背中から胸へ回る管
    body.add('hullDark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.2, 1.2, -0.2), new THREE.Vector3(s * 0.3, 1.17, 0), new THREE.Vector3(s * 0.2, 1.2, 0.19), new THREE.Vector3(s * 0.1, 1.26, 0.215)]), 14, 0.016, 6));
    body.add('white', new THREE.SphereGeometry(0.1, 16, 12), { at: [s * 0.235, 1.42, 0] });
    body.add('metal', new THREE.CylinderGeometry(0.03, 0.03, 0.07, 12), { at: [s * 0.18, 1.8, 0.05], rot: [Math.PI / 2, 0, 0] });
    body.add('lamp', new THREE.CylinderGeometry(0.022, 0.022, 0.012, 12), { at: [s * 0.18, 1.8, 0.09], rot: [Math.PI / 2, 0, 0] });
  }
  body.add('hullDark', rounded(0.22, 0.15, 0.09, 0.02), { at: [0, 1.28, 0.205] });
  body.box('lamp', 0.04, 0.02, 0.01, { at: [0.05, 1.31, 0.252] });
  body.add('white', new THREE.SphereGeometry(0.188, 28, 20), { at: [0, 1.7, -0.01] });
  group.add(body.build());
  // 金を蒸着した、鏡のような面
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.17, 40, 26, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.24, Math.PI * 0.44), new THREE.MeshStandardNodeMaterial({ name: 'visor', color: 0xffb648, metalness: 1, roughness: 0.13, emissive: 0x4a2204, emissiveIntensity: 0.35 }));
  visor.name = 'gold';
  visor.position.set(0, 1.7, 0.03);
  visor.scale.set(1.02, 1, 1);
  group.add(visor);
  // 面のふち、日よけの軸、胸と背中の名札
  const trim = new Kit();
  const edge: THREE.Vector3[] = [], on = (u: number, v: number) => {
    const phi = Math.PI * (0.1 + 0.8 * u), th = Math.PI * (0.24 + 0.44 * v);
    return new THREE.Vector3(-Math.cos(phi) * Math.sin(th) * 1.02, Math.cos(th), Math.sin(phi) * Math.sin(th)).multiplyScalar(0.171).add(new THREE.Vector3(0, 1.7, 0.03));
  };
  for (let i = 0; i < 14; i++) edge.push(on(i / 14, 0));
  for (let i = 0; i < 6; i++) edge.push(on(1, i / 6));
  for (let i = 0; i < 14; i++) edge.push(on(1 - i / 14, 1));
  for (let i = 0; i < 6; i++) edge.push(on(0, 1 - i / 6));
  trim.add('white', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 90, 0.0085, 8, true));
  for (const s of [-1, 1]) trim.add('metal', new THREE.CylinderGeometry(0.03, 0.034, 0.022, 20), { at: [s * 0.186, 1.7, 0.0], rot: [0, 0, Math.PI / 2] });
  group.add(trim.build());
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.068), new THREE.MeshStandardNodeMaterial({ map: label('かなた  火星往還', { w: 640, h: 128, color: '#26303a', font: '700 66px "Hiragino Sans","Noto Sans JP","Noto Sans CJK JP",sans-serif' }), transparent: true, roughness: 0.9 }));
  tag.position.set(0, 1.335, -0.3715);
  tag.rotation.y = Math.PI;
  tag.name = 'gold';
  group.add(tag);
  const limb = (x: number, y: number, parts: (k: Kit) => void, lower: (k: Kit) => void, len: number) => {
    const j = new THREE.Group();
    j.position.set(x, y, 0);
    const a = new Kit();
    parts(a);
    j.add(a.build());
    const b = new THREE.Group();
    b.position.y = -len;
    const c = new Kit();
    lower(c);
    b.add(c.build());
    j.add(b);
    group.add(j);
    return [j, b] as const;
  };
  // 関節の蛇腹。y0 から y1 まで、太さ r の輪を重ねる
  const bellows = (k: Kit, x: number, y0: number, y1: number, n: number, r0: number, r1: number) => {
    const pts: [number, number][] = [[0.01, y0 - 0.004]];
    for (let i = 0; i <= n * 6; i++) {
      const u = i / (n * 6);
      pts.push([r0 + (r1 - r0) * u + 0.0065 * Math.abs(Math.sin(u * n * Math.PI)) ** 0.6, y0 + (y1 - y0) * u]);
    }
    pts.push([0.01, y1 + 0.004]);
    k.add('fabric', latheGeo(pts, 22), { at: [x, 0, 0], rot: [UP, 0, 0] });
  };
  const sleeve = (k: Kit, pts: [number, number][], x = 0) => k.add('fabric', latheGeo(pts, 18), { at: [x, 0, 0], rot: [UP, 0, 0] });
  const legs = [-1, 1].map((s) => limb(s * 0.115, 0.92,
    (k) => {
      sleeve(k, [[0.01, -0.45], [0.088, -0.43], [0.105, -0.3], [0.122, -0.12], [0.12, 0.02], [0.08, 0.1], [0.01, 0.12]]);
      bellows(k, 0, -0.42, -0.3, 4, 0.091, 0.106);
      bellows(k, 0, -0.11, -0.01, 3, 0.1225, 0.1215);
    },
    (k) => {
      sleeve(k, [[0.01, -0.36], [0.082, -0.35], [0.098, -0.26], [0.108, -0.13], [0.1, -0.02], [0.088, 0.05], [0.01, 0.08]]);
      k.add('white', new THREE.SphereGeometry(0.088, 14, 10), { at: [0, 0, 0.03], scale: [0.9, 1.1, 0.8] });
      if (accent) k.add('accent', new THREE.CylinderGeometry(0.111, 0.111, 0.045, 18), { at: [0, -0.13, 0] });
      k.add('rubber', new RoundedBoxGeometry(0.16, 0.13, 0.31, 3, 0.05), { at: [0, -0.4, 0.05] });
      k.add('white', new THREE.CylinderGeometry(0.086, 0.092, 0.08, 18), { at: [0, -0.33, 0] });
    }, 0.44));
  const arms = [-1, 1].map((s) => limb(s * 0.275, 1.42,
    (k) => {
      sleeve(k, [[0.01, -0.31], [0.068, -0.29], [0.08, -0.16], [0.09, -0.03], [0.07, 0.05], [0.01, 0.07]], s * 0.015);
      bellows(k, s * 0.015, -0.28, -0.18, 4, 0.0695, 0.0785);
      bellows(k, s * 0.015, -0.08, -0.005, 3, 0.087, 0.09);
      if (accent) k.add('accent', new THREE.CylinderGeometry(0.0855, 0.0835, 0.035, 20), { at: [s * 0.015, -0.13, 0] });
    },
    (k) => {
      sleeve(k, [[0.01, -0.25], [0.06, -0.24], [0.076, -0.13], [0.074, -0.02], [0.06, 0.04], [0.01, 0.06]], s * 0.015);
      k.add('metal', new THREE.CylinderGeometry(0.064, 0.064, 0.03, 16), { at: [s * 0.015, -0.245, 0] });
      // 指のある手袋。軽く曲げ、手のひらは体の側を向く
      k.add('rubber', new THREE.CylinderGeometry(0.056, 0.047, 0.05, 18), { at: [s * 0.015, -0.28, 0] });
      k.add('rubber', new RoundedBoxGeometry(0.058, 0.095, 0.1, 3, 0.025), { at: [s * 0.012, -0.33, 0.002], rot: [0, 0, s * 0.1] });
      [[0.036, 0.074], [0.0125, 0.082], [-0.011, 0.076], [-0.034, 0.062]].forEach(([z, len], i) => {
        let x = s * 0.006, y = -0.368, a = 0.24 + i * 0.03;
        for (const [j, l] of [len! * 0.56, len! * 0.46].entries()) {
          const dx = -s * Math.sin(a) * l, dy = -Math.cos(a) * l;
          k.add(j ? 'hullDark' : 'rubber', new THREE.CapsuleGeometry(j ? 0.0122 : 0.013, l, 4, 10), { at: [x + dx / 2, y + dy / 2, z!], rot: [0, 0, -s * a] });
          x += dx;
          y += dy;
          a += 0.55;
        }
      });
      k.add('rubber', new THREE.CapsuleGeometry(0.0145, 0.042, 4, 10), { at: [s * 0.002, -0.32, 0.06], rot: [-0.62, 0, -s * 0.2] });
      k.add('hullDark', new THREE.CapsuleGeometry(0.013, 0.03, 4, 10), { at: [-s * 0.008, -0.356, 0.078], rot: [-0.2, 0, -s * 0.4] });
    }, 0.29));
  const pose = (p: number, m: number) => {
    legs.forEach(([a, b], i) => {
      const s = Math.sin(p + i * Math.PI);
      a.rotation.x = -s * 0.5 * m;
      b.rotation.x = Math.max(0, Math.sin(p + i * Math.PI - 1.2)) * 0.85 * m + 0.05;
      a.rotation.z = (i ? 1 : -1) * 0.07 * (1 - m);
    });
    arms.forEach(([a, b], i) => {
      a.rotation.x = Math.sin(p + i * Math.PI) * 0.42 * m;
      a.rotation.z = (i ? 1 : -1) * 0.2;
      b.rotation.z = (i ? -1 : 1) * 0.1;
      b.rotation.x = -0.35 - 0.25 * m;
    });
  };
  pose(0, 0);
  const point = (k: number) => {
    const [a, b] = arms[1]!;
    a.rotation.x = -1.72 * k;
    a.rotation.z = 0.2 + 0.42 * k;
    b.rotation.x = -0.35 + 0.22 * k;
  };
  const wave = (t: number, k: number) => {
    const [a, b] = arms[1]!;
    a.rotation.x += (-2.5 - a.rotation.x) * k;
    a.rotation.z += (0.42 + 0.16 * Math.sin(t * 4.4) - a.rotation.z) * k;
    b.rotation.x += (-0.3 - b.rotation.x) * k;
    b.rotation.z = 0.35 * Math.sin(t * 4.4 - 0.5) * k;
  };
  const carry = (k: number) => {
    const up = 0.75 + 0.45 * k, low = 0.85 + 0.1 * k;
    for (const [i, [a, b]] of arms.entries()) {
      a.rotation.set(-up, 0, (i ? 1 : -1) * 0.02);
      b.rotation.set(-low, 0, (i ? -1 : 1) * 0.12);
    }
    return [1.42 - 0.29 * Math.cos(up) - 0.32 * Math.cos(up + low) + 0.1, 0.29 * Math.sin(up) + 0.32 * Math.sin(up + low)] as const;
  };
  const climb = (p: number) => {
    legs.forEach(([a, b], i) => {
      const up = 0.5 + 0.5 * Math.sin(p + i * Math.PI);
      a.rotation.set(-0.28 - 0.62 * up, 0, (i ? 1 : -1) * 0.05);
      b.rotation.x = 0.3 + 0.85 * up;
    });
    arms.forEach(([a, b], i) => {
      const up = 0.5 - 0.5 * Math.sin(p + i * Math.PI);
      a.rotation.set(-1.45 - 0.6 * up, 0, (i ? 1 : -1) * 0.04);
      b.rotation.set(-0.75 + 0.35 * up, 0, 0);
    });
  };
  const speak = (t: number, k: number) => arms.forEach(([a, b], i) => {
    const g = Math.max(0, Math.sin(t * (i ? 0.9 : 0.63) + (i ? 0 : 2)));
    a.rotation.x += (-0.25 - 0.55 * g + 0.05 * Math.sin(t * 2.7) * g - a.rotation.x) * k;
    b.rotation.x += (-0.5 - 0.6 * g - b.rotation.x) * k;
  });
  return { group, pose, point, wave, climb, carry, speak };
}
