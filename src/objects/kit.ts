import * as THREE from 'three/webgpu';
import { Fn, float, fwidth, mix, mx_noise_float, positionLocal, select, smoothstep, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { foil, hullPanels, solarCells } from './surfaces';

/** 船と基地で共用する材質。場面をまたいで使い回す */
export interface Materials {
  hull: THREE.MeshStandardNodeMaterial;
  hullDark: THREE.MeshStandardNodeMaterial;
  metal: THREE.MeshStandardNodeMaterial;
  dark: THREE.MeshStandardNodeMaterial;
  gold: THREE.MeshStandardNodeMaterial;
  silver: THREE.MeshStandardNodeMaterial;
  solar: THREE.MeshStandardNodeMaterial;
  radiator: THREE.MeshStandardNodeMaterial;
  nozzle: THREE.MeshStandardNodeMaterial;
  window: THREE.MeshStandardNodeMaterial;
  lamp: THREE.MeshStandardNodeMaterial;
  accent: THREE.MeshStandardNodeMaterial;
  heat: THREE.MeshStandardNodeMaterial;
  glass: THREE.MeshPhysicalNodeMaterial;
  fabric: THREE.MeshStandardNodeMaterial;
  rubber: THREE.MeshStandardNodeMaterial;
  red: THREE.MeshStandardNodeMaterial;
  /** 継ぎ目のない白い塗装。小さな部品に使う */
  white: THREE.MeshStandardNodeMaterial;
  wood: THREE.MeshStandardNodeMaterial;
  cloth: THREE.MeshStandardNodeMaterial;
  carpet: THREE.MeshStandardNodeMaterial;
  cream: THREE.MeshStandardNodeMaterial;
}
export type MatName = keyof Materials;

let cache: Materials | undefined;

/** 六角のタイルを敷きつめた耐熱面。軸は z 方向 */
function heatTiles(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.05, roughness: 0.9 });
  /* eslint-disable @typescript-eslint/no-explicit-any */
  m.colorNode = Fn(() => {
    const p: any = (positionLocal as any).xy.div(0.32).add(400);
    const r: any = vec2(1, 1.7320508), h: any = r.mul(0.5);
    const a: any = p.mod(r).sub(h), b: any = p.sub(h).mod(r).sub(h);
    const g: any = select(a.dot(a).lessThan(b.dot(b)), a, b).toVar();
    const d: any = g.abs().dot(vec2(0.5, 0.8660254)).max(g.x.abs());
    const id: any = p.sub(g);
    const tone: any = mx_noise_float(id.mul(3.7)).mul(0.32).add(mx_noise_float((positionLocal as any).mul(1.1)).mul(0.35)).add(1);
    const wide: any = fwidth(p.x).add(fwidth(p.y));
    // 遠くでは目地をぼかして、ちらつきを防ぐ
    const gap: any = smoothstep(float(0.45).sub(wide), float(0.49), d).mul(smoothstep(0.5, 0.12, wide));
    return mix(vec3(0.042, 0.03, 0.024).mul(tone), vec3(0.012, 0.009, 0.008), gap);
  })();
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return m;
}

export function materials(): Materials {
  if (cache) return cache;
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardNodeMaterial(p);
  const white = hullPanels(11, [222, 222, 218], 0.075);
  const gray = hullPanels(23, [82, 86, 92], 0.35);
  const cells = solarCells();
  const crumple = foil(3);
  const n = (v: number) => new THREE.Vector2(v, v);
  cache = {
    hull: std({ ...white, metalness: 0.08, roughness: 0.95, normalScale: n(0.55) }),
    hullDark: std({ ...gray, metalness: 0.45, roughness: 0.95, normalScale: n(0.7) }),
    metal: std({ color: 0xa9adb3, metalness: 0.92, roughness: 0.36, roughnessMap: gray.roughnessMap }),
    dark: std({ color: 0x1b1d21, metalness: 0.4, roughness: 0.62 }),
    gold: std({ color: 0xd9a03e, metalness: 1, roughness: 0.3, normalMap: crumple, normalScale: n(0.9) }),
    silver: std({ color: 0xd4d6da, metalness: 1, roughness: 0.27, normalMap: crumple, normalScale: n(0.55) }),
    solar: std({ ...cells, metalness: 0.35, roughness: 0.9, side: THREE.DoubleSide }),
    radiator: std({ color: 0xe9e9e6, metalness: 0.02, roughness: 0.5, normalMap: white.normalMap, normalScale: n(0.3), side: THREE.DoubleSide }),
    nozzle: std({ color: 0x9a8b80, metalness: 0.75, roughness: 0.5, side: THREE.DoubleSide }),
    window: std({ color: 0x05070a, metalness: 0.2, roughness: 0.12, emissive: 0xffd2a0, emissiveIntensity: 1.1 }),
    lamp: std({ color: 0xffffff, emissive: 0xfff2dc, emissiveIntensity: 7 }),
    accent: std({ color: 0xc8552b, metalness: 0.1, roughness: 0.6 }),
    heat: heatTiles(),
    glass: new THREE.MeshPhysicalNodeMaterial({ color: 0xcfe6ea, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    fabric: std({ color: 0xd8d2c6, metalness: 0, roughness: 0.93, normalMap: crumple, normalScale: n(0.35) }),
    rubber: std({ color: 0x26241f, metalness: 0.35, roughness: 0.75 }),
    white: std({ color: 0xd6d3cb, metalness: 0.02, roughness: 0.62, roughnessMap: gray.roughnessMap }),
    wood: std({ color: 0xb07a4c, metalness: 0, roughness: 0.6 }),
    cloth: std({ color: 0x2f5a63, metalness: 0, roughness: 0.95, normalMap: crumple, normalScale: n(0.3) }),
    carpet: std({ color: 0x59626b, metalness: 0, roughness: 1 }),
    cream: std({ color: 0xe9dfcd, metalness: 0, roughness: 0.78 }),
    red: std({ color: 0x7a1010, emissive: 0xff2a1a, emissiveIntensity: 5 }),
  };
  return cache;
}

const M = new THREE.Matrix4();

export interface Place {
  at?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number] | number;
}

function matrix({ at = [0, 0, 0], rot = [0, 0, 0], scale = 1 }: Place): THREE.Matrix4 {
  const s = typeof scale === 'number' ? [scale, scale, scale] as const : scale;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...s),
  );
}

/** UV に長さ（m）を掛けて、模様の細かさを部品の大きさによらず一定にする */
function scaleUV(g: THREE.BufferGeometry, u: number, v: number): THREE.BufferGeometry {
  const a = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * u, a.getY(i) * v);
  return g;
}

const TILE = 8;

export function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]] as const;
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, (uv.getX(k) * dims[f]![0]) / TILE + f * 0.17, (uv.getY(k) * dims[f]![1]) / TILE + f * 0.31);
  }
  return g;
}

/** z軸方向に伸びる円筒（r0: 手前 z-、r1: 奥 z+） */
export function tubeGeo(r0: number, r1: number, length: number, seg = 32, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, length, seg, 1, open);
  g.rotateX(Math.PI / 2);
  return scaleUV(g, Math.max(1, Math.round((Math.PI * (r0 + r1)) / TILE)), Math.max(0.25, length / TILE));
}

/** z軸まわりの回転体。points は [半径, z] */
export function latheGeo(list: readonly (readonly [number, number])[], seg = 40, from = 0, turn = Math.PI * 2): THREE.BufferGeometry {
  // z が増える順に並べると、面が外を向く
  const points = list[0]![1] <= list[list.length - 1]![1] ? list : [...list].reverse();
  const g = new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-4), z)), seg, from, turn);
  g.rotateX(Math.PI / 2);
  let len = 0, rm = 0;
  points.forEach((p, i) => {
    rm = Math.max(rm, p[0]);
    if (i) len += Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1]);
  });
  return scaleUV(g, Math.max(1, Math.round((turn * rm) / TILE)), len / TILE);
}

/** 断面（半径方向, 軸方向）を z 軸まわりの円弧に沿って押し出す */
export function arcGeo(profile: readonly (readonly [number, number])[], R: number, a0: number, a1: number, seg: number, caps = true): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const n = profile.length;
  let acc = 0;
  for (let j = 0; j < n; j++) {
    const p = profile[j]!, q = profile[(j + 1) % n]!;
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      for (const [k, e] of [[p, 0], [q, L]] as const) {
        const r = R + k[0];
        pos.push(Math.cos(a) * r, Math.sin(a) * r, k[1]);
        uv.push((a * R) / TILE, (acc + e) / TILE);
      }
      if (i < seg) {
        const o = base + i * 2;
        idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
    }
    acc += L;
  }
  if (caps) for (const [a, flip] of [[a0, false], [a1, true]] as const) {
    const base = pos.length / 3;
    for (const p of profile) {
      const r = R + p[0];
      pos.push(Math.cos(a) * r, Math.sin(a) * r, p[1]);
      uv.push(p[0] / TILE, p[1] / TILE);
    }
    for (let j = 1; j < n - 1; j++) flip ? idx.push(base, base + j, base + j + 1) : idx.push(base, base + j + 1, base + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export const roundRect = (w: number, h: number, r: number, seg = 3): [number, number][] => {
  const out: [number, number][] = [];
  for (const [cx, cy, a] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]] as const) {
    for (let i = 0; i <= seg; i++) {
      const t = ((a + i / seg) * Math.PI) / 2;
      out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
    }
  }
  return out;
};

/** 部品を材質ごとにまとめ、少ない描画回数で表示する */
export class Kit {
  private parts = new Map<MatName, THREE.BufferGeometry[]>();
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  /** いま部品を置いている座標系 */
  get current(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1]!;
  }

  add(mat: MatName, geo: THREE.BufferGeometry, place: Place = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(M.multiplyMatrices(this.stack[this.stack.length - 1]!, matrix(place)));
    const list = this.parts.get(mat);
    if (list) list.push(g);
    else this.parts.set(mat, [g]);
    return this;
  }

  /** 位置をまとめてずらした中で部品を足す */
  at(place: Place, fn: () => void): this {
    this.stack.push(new THREE.Matrix4().multiplyMatrices(this.stack[this.stack.length - 1]!, matrix(place)));
    fn();
    this.stack.pop();
    return this;
  }

  box(mat: MatName, w: number, h: number, d: number, place: Place = {}): this {
    return this.add(mat, boxGeo(w, h, d), place);
  }

  tube(mat: MatName, r0: number, r1: number, l: number, place: Place = {}, seg = 32): this {
    return this.add(mat, tubeGeo(r0, r1, l, seg), place);
  }

  /** 2点を結ぶ棒 */
  rod(mat: MatName, a: readonly [number, number, number], b: readonly [number, number, number], r: number, seg = 6): this {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const d = q.clone().sub(p);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    const c = p.add(q).multiplyScalar(0.5);
    return this.add(mat, g, { at: [c.x, c.y, c.z] });
  }

  /** z方向に伸びる四角い骨組み */
  truss(mat: MatName, w: number, z0: number, z1: number, bays: number, r: number): this {
    const h = w / 2;
    const c = [[h, h], [-h, h], [-h, -h], [h, -h]] as const;
    const s = (z1 - z0) / bays;
    for (let k = 0; k < 4; k++) {
      const [x, y] = c[k]!, [u, v] = c[(k + 1) % 4]!;
      this.rod(mat, [x, y, z0], [x, y, z1], r * 1.4, 8);
      for (let i = 0; i <= bays; i++) {
        const z = z0 + i * s;
        this.rod(mat, [x, y, z], [u, v, z], r);
        if (i < bays) this.rod(mat, i % 2 ? [x, y, z] : [u, v, z], i % 2 ? [u, v, z + s] : [x, y, z + s], r * 0.8);
      }
    }
    return this;
  }

  build(shadows = true): THREE.Group {
    const group = new THREE.Group();
    const mats = materials();
    for (const [name, list] of this.parts) {
      const g = mergeGeometries(list, false);
      if (!g) throw new Error(`部品を結合できません: ${name}`);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mats[name]);
      m.name = name;
      m.castShadow = shadows && name !== 'glass';
      m.receiveShadow = shadows;
      group.add(m);
      list.forEach((x) => x.dispose());
    }
    return group;
  }
}

const templates = new Map<string, THREE.Group>();

/** 同じ形を何度も作り直さない。形と材質は共用するので、受け取った側で書き換えないこと */
export function once(name: string, make: () => THREE.Group): THREE.Group {
  let t = templates.get(name);
  if (!t) templates.set(name, (t = make()));
  return t.clone();
}
