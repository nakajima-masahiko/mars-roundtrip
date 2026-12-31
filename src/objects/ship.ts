import * as THREE from 'three/webgpu';
import { rng } from '../core/math';
import { arcGeo, boxGeo, Kit, latheGeo, once, roundRect } from './kit';
import { label } from './surfaces';

export const RING_RADIUS = 38;
export const RING_Z = 26;
/** 毎分3回転 */
export const RING_SPEED = (3 * 2 * Math.PI) / 60;
export const NOSE_Z = 58;
export const ENGINE_Z = -61;

export interface Ship {
  group: THREE.Group;
  ring: THREE.Group;
  /** 機首につく着陸船の置き場所 */
  dock: THREE.Group;
  setTime(t: number): void;
}

function decal(text: string, w: number, h: number): THREE.Mesh {
  const mat = new THREE.MeshStandardNodeMaterial({ map: label(text), transparent: true, roughness: 0.8, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.receiveShadow = true;
  return m;
}

function buildRing(): THREE.Group {
  const k = new Kit();
  const r = rng(77);
  const outer = roundRect(5.2, 7, 1.3);
  const modules = 12;
  const step = (Math.PI * 2) / modules;
  for (let i = 0; i < modules; i++) {
    const a = i * step;
    const gap = 0.022;
    k.add('hull', arcGeo(outer, RING_RADIUS, a + gap, a + step - gap, 10));
    // 継ぎ目の蛇腹
    k.add('dark', arcGeo(roundRect(4.4, 6.1, 1.1), RING_RADIUS, a - gap - 0.003, a + gap + 0.003, 2, false));
    for (const e of [a + gap, a + step - gap]) k.add('metal', arcGeo(roundRect(5.5, 7.3, 1.35), RING_RADIUS, e - 0.006, e + 0.006, 1));
    // 窓の列（両側面と内側）
    for (const side of [1, -1]) {
      for (let w = 0; w < 7; w++) {
        // 船名を書く区画には、窓を開けない
        if (r() < 0.16 || (i === 2 && side > 0 && w > 0 && w < 6)) continue;
        const wa = a + gap + 0.07 + w * ((step - 2 * gap - 0.14) / 6.2);
        k.at({ rot: [0, 0, wa] }, () => {
          k.box('dark', 0.95, 0.75, 0.1, { at: [RING_RADIUS + 0.5, 0, side * 3.5] });
          k.box('window', 0.62, 0.46, 0.14, { at: [RING_RADIUS + 0.5, 0, side * 3.5] });
        });
      }
    }
    if (i % 3 === 1) {
      k.add('accent', arcGeo(roundRect(5.26, 7.06, 1.32), RING_RADIUS, a + step * 0.44, a + step * 0.5, 2, false));
    }
    // 内側の機器
    k.at({ rot: [0, 0, a + step / 2] }, () => {
      k.box('hullDark', 0.7, 5, 3.4, { at: [RING_RADIUS - 2.8, 0, 0] });
      for (let n = 0; n < 5; n++) k.box(r() < 0.5 ? 'metal' : 'hull', 0.4 + r() * 0.5, 0.6 + r() * 1.6, 0.5 + r() * 1.1, { at: [RING_RADIUS - 3.1, -4.4 + r() * 8.8, -1.4 + r() * 2.8] });
    });
  }
  // 中心と輪を結ぶ昇降筒
  for (let i = 0; i < 4; i++) {
    k.at({ rot: [0, 0, (i * Math.PI) / 2 + step / 2] }, () => {
      k.tube('hull', 1.35, 1.35, RING_RADIUS - 8, { at: [(RING_RADIUS + 2.6) / 2, 0, 0], rot: [0, Math.PI / 2, 0] }, 20);
      for (const z of [-2.4, 2.4]) {
        k.rod('metal', [5, 0, z * 0.7], [RING_RADIUS - 2.6, 0, z], 0.13);
      }
      for (let j = 0; j < 6; j++) {
        const x = 9 + j * 4.6;
        k.rod('metal', [x, 0, -2.0], [x + 4.6, 0, 2.0], 0.08);
        k.tube('metal', 1.5, 1.5, 0.3, { at: [x, 0, 0], rot: [0, Math.PI / 2, 0] }, 20);
      }
      k.tube('accent', 1.39, 1.39, 0.9, { at: [RING_RADIUS - 5, 0, 0], rot: [0, Math.PI / 2, 0] }, 20);
    });
    // 張り線
    const a = (i * Math.PI) / 2 + step / 2, b = a + Math.PI / 4;
    for (const s of [-1, 1]) {
      k.rod('metal', [Math.cos(a) * 6, Math.sin(a) * 6, s * 2], [Math.cos(b) * (RING_RADIUS - 2.6), Math.sin(b) * (RING_RADIUS - 2.6), s * 1.5], 0.05, 4);
      k.rod('metal', [Math.cos(a + Math.PI / 2) * 6, Math.sin(a + Math.PI / 2) * 6, s * 2], [Math.cos(b) * (RING_RADIUS - 2.6), Math.sin(b) * (RING_RADIUS - 2.6), s * 1.5], 0.05, 4);
    }
  }
  k.add('hull', latheGeo([[3.4, -4], [5.2, -3.4], [5.8, -2], [5.8, 2], [5.2, 3.4], [3.4, 4]], 40));
  k.add('metal', latheGeo([[5.85, -0.5], [6.05, -0.4], [6.05, 0.4], [5.85, 0.5]], 40));
  const g = k.build();
  const name = decal('かなた', 10, 2.5);
  const at = Math.PI / 2 - step / 2;
  name.position.set(Math.cos(at) * (RING_RADIUS + 0.35), Math.sin(at) * (RING_RADIUS + 0.35), 3.53);
  name.rotation.z = at - Math.PI / 2;
  g.add(name);
  return g;
}

function buildCore(): THREE.Group {
  const k = new Kit();
  const r = rng(41);
  // 司令区画
  k.add('hull', latheGeo([[4.2, 31], [4.2, 44], [3.9, 46], [3.0, 49.5], [2.2, 51], [1.9, 52], [1.9, 54]], 48));
  k.add('hullDark', latheGeo([[4.25, 33.5], [4.45, 33.7], [4.45, 35], [4.25, 35.2]], 48));
  k.add('accent', latheGeo([[4.22, 40.6], [4.26, 40.6], [4.26, 41.4], [4.22, 41.4]], 48));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2;
    k.at({ rot: [0, 0, a] }, () => {
      k.box('dark', 0.14, 1.3, 0.95, { at: [4.2, 0, 43] });
      k.box('window', 0.2, 1.0, 0.65, { at: [4.2, 0, 43] });
    });
  }
  // 前方の展望窓
  for (let i = 0; i < 6; i++) k.at({ rot: [0, 0, (i / 6) * Math.PI * 2 + 0.52] }, () => {
    k.box('window', 0.16, 1.35, 1.5, { at: [3.5, 0, 47.8], rot: [0, -0.245, 0] });
  });
  k.add('metal', latheGeo([[1.9, 54], [2.3, 54.2], [2.3, 55.2], [1.9, 55.5], [1.7, 56.5], [1.75, NOSE_Z], [1.5, NOSE_Z], [1.45, 56.9], [0.01, 56.9]], 40));
  k.add('hullDark', latheGeo([[1.0, 56.92], [1.05, 57.0], [0.01, 57.02]], 32));
  // 首の部分と輪の軸受け
  k.add('hullDark', latheGeo([[3.3, 21], [3.3, 31]], 32));
  k.add('hull', latheGeo([[2.4, 12], [3.6, 13], [3.9, 15], [3.9, 20], [3.3, 21]], 40));
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2, z = r() < 0.5 ? 31.5 + r() * 9 : 13.5 + r() * 6;
    const R = z > 25 ? 4.2 : 3.9;
    k.at({ rot: [0, 0, a] }, () => k.box(r() < 0.6 ? 'hull' : 'metal', 0.2 + r() * 0.45, 0.4 + r() * 1.2, 0.4 + r() * 1.7, { at: [R, 0, z] }));
  }
  // 主骨組み
  k.truss('metal', 4.2, -40, 12, 13, 0.13);
  k.tube('hullDark', 0.7, 0.7, 52, { at: [0, 0, -14] }, 16);
  for (const [x, y] of [[1.4, 0.6], [-1.3, 0.9], [0.4, -1.5]] as const) k.tube('metal', 0.18, 0.18, 52, { at: [x, y, -14] }, 10);

  // 推進剤タンク
  const cap = (R: number, z0: number, z1: number): [number, number][] => {
    const p: [number, number][] = [];
    for (let i = 0; i <= 8; i++) p.push([R * Math.sin((i / 8) * (Math.PI / 2)), z0 - R * 0.62 * Math.cos((i / 8) * (Math.PI / 2))]);
    for (let i = 8; i >= 0; i--) p.push([R * Math.sin((i / 8) * (Math.PI / 2)), z1 + R * 0.62 * Math.cos((i / 8) * (Math.PI / 2))]);
    return p;
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    k.at({ rot: [0, 0, a] }, () => {
      const R = 3.7, x = 7.4;
      k.add('hull', latheGeo(cap(R, -33, -16), 40), { at: [x, 0, 0] });
      for (const z of [-31, -24.5, -18]) k.add('metal', latheGeo([[R, z - 0.25], [R + 0.13, z - 0.25], [R + 0.13, z + 0.25], [R, z + 0.25]], 40), { at: [x, 0, 0] });
      k.box('accent', 0.1, 1.1, 5, { at: [x + R, 0, -28] });
      for (const z of [-31, -18]) {
        k.rod('metal', [2, 1.2, z], [x - 2, 2.9, z], 0.16);
        k.rod('metal', [2, -1.2, z], [x - 2, -2.9, z], 0.16);
      }
    });
  }
  // 前方の球形タンク（金色の断熱材）
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.at({ rot: [0, 0, a] }, () => k.add('gold', new THREE.SphereGeometry(1.9, 28, 18), { at: [5, 0, -8] }));
  }

  // 太陽電池の翼
  for (const s of [1, -1]) {
    k.at({ at: [0, 0, 5] }, () => {
      k.rod('metal', [s * 2.1, 0, 0], [s * 51, 0, 0], 0.32, 10);
      k.tube('hullDark', 1, 1, 1.8, { at: [s * 3.6, 0, 0], rot: [0, Math.PI / 2, 0] }, 20);
      for (let i = 0; i < 6; i++) for (const y of [-1, 1]) {
        const x = s * (10.5 + i * 7.1);
        const g = boxGeo(6.6, 0.09, 9.2);
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * 2, uv.getY(v) * 2);
        k.add('solar', g, { at: [x, 0, y * 5.4] });
        k.rod('metal', [x - 3.3, 0, y * 0.8], [x - 3.3, 0, y * 10], 0.07);
        k.rod('metal', [x + 3.3, 0, y * 0.8], [x + 3.3, 0, y * 10], 0.07);
      }
    });
  }
  // 放熱板
  for (const s of [1, -1]) {
    k.at({ rot: [0, 0, Math.PI / 2] }, () => {
      for (let i = 0; i < 4; i++) {
        const x = s * (14.5 + i * 5.6);
        k.box('radiator', 5.2, 0.12, 13, { at: [x, 0, -36] });
        for (let j = -2; j <= 2; j++) k.rod('metal', [x - 2.6, 0.12, -36 + j * 2.8], [x + 2.6, 0.12, -36 + j * 2.8], 0.07, 5);
      }
      k.rod('metal', [s * 2, 0, -36], [s * 34, 0, -36], 0.24, 8);
      k.rod('metal', [s * 11.8, 0, -42.6], [s * 34, 0, -42.6], 0.12, 6);
      k.rod('metal', [s * 11.8, 0, -29.4], [s * 34, 0, -29.4], 0.12, 6);
    });
  }

  // 機関部
  k.add('hullDark', latheGeo([[2.2, -39], [7.8, -40.6], [8.2, -41.4], [8.2, -42.6], [7.6, -43.4], [2, -43.8]], 48));
  k.add('silver', latheGeo([[7.4, -43.4], [6.6, -47.5], [4.2, -49.5], [0.2, -50]], 40));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * 3.9, y = Math.sin(a) * 3.9;
    k.add('metal', latheGeo([[1.15, -46.5], [1.3, -48.5], [0.8, -50.4], [0.62, -51]], 28), { at: [x, y, 0] });
    const bell: [number, number][] = [];
    for (let j = 0; j <= 14; j++) {
      const u = j / 14;
      bell.push([0.62 + 2.35 * Math.pow(u, 0.62), -51 - u * 7.6]);
    }
    k.add('nozzle', latheGeo(bell, 44), { at: [x, y, 0] });
    for (const u of [0.25, 0.5, 0.78, 1]) {
      const R = 0.7 + 2.35 * Math.pow(u, 0.62), z = -51 - u * 7.6;
      k.add('metal', latheGeo([[R, z - 0.1], [R + 0.12, z - 0.1], [R + 0.12, z + 0.1], [R, z + 0.1]], 44), { at: [x, y, 0] });
    }
    for (let j = 0; j < 3; j++) {
      const b = a + (j - 1) * 0.7;
      k.rod('metal', [x + Math.cos(b) * 1.3, y + Math.sin(b) * 1.3, -47], [x + Math.cos(b) * 0.9, y + Math.sin(b) * 0.9, -51.4], 0.12);
    }
  }
  // 姿勢制御の噴射口と通信アンテナ
  for (const z of [-41.8, 37]) for (let i = 0; i < 4; i++) {
    const R = z < 0 ? 8.3 : 4.3;
    k.at({ rot: [0, 0, (i * Math.PI) / 2 + Math.PI / 4] }, () => {
      k.box('hullDark', 0.7, 1, 1.4, { at: [R, 0, z] });
      for (const d of [-1, 1]) k.add('nozzle', new THREE.ConeGeometry(0.24, 0.6, 12, 1, true), { at: [R + 0.1, 0, z + d * 0.95], rot: [(-d * Math.PI) / 2, 0, 0] });
    });
  }
  k.rod('metal', [0, 2, -3], [0, 9.5, -3], 0.16, 8);
  const dish: [number, number][] = [];
  for (let j = 0; j <= 10; j++) dish.push([(j / 10) * 3.1, (j / 10) ** 2 * 1.0]);
  k.add('radiator', latheGeo(dish, 40), { at: [0, 10.2, -3], rot: [-0.9, 0, 0] });
  k.rod('metal', [0, 10.2, -3], [0, 11.6, -1.9], 0.06);
  for (const [x, y, z] of [[0, 4.4, 45], [0, -4.4, 45], [51.3, 0, 5], [-51.3, 0, 5]] as const) k.add(x > 0 ? 'red' : 'lamp', new THREE.SphereGeometry(0.2, 8, 6), { at: [x, y, z] });

  const g = k.build();
  // 船体の側面に、機首へ向かって読む船名
  for (const s of [1, -1]) {
    const d = decal('かなた MTV-01', 5, 1.25);
    d.position.set(s * 4.28, 0, 37.85);
    d.rotation.set(0, (s * Math.PI) / 2, 0);
    g.add(d);
  }
  return g;
}

/** 往還船「かなた」。長さ約120 m、機首が +z */
export function createShip(): Ship {
  const group = new THREE.Group();
  const ring = once('ring', buildRing);
  ring.position.z = RING_Z;
  const dock = new THREE.Group();
  dock.position.z = NOSE_Z;
  group.add(once('core', buildCore), ring, dock);
  return { group, ring, dock, setTime: (t) => void (ring.rotation.z = t * RING_SPEED) };
}
