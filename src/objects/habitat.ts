import * as THREE from 'three/webgpu';
import { abs, cameraPosition, float, floor, fract, hash, mix, mx_noise_float, positionLocal, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { breathe, rng } from '../core/math';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, arcGeo, boxGeo, latheGeo, type MatName } from './kit';
import { RING_RADIUS } from './ship';

/** 回転居住区の内側。中心軸が z、床は外側（半径の大きい側）で、角度0（+x）が原点の正面 */
export const FLOOR = RING_RADIUS + 1.9;
export const CEILING = RING_RADIUS - 0.75;
const W = 3.0;
export const SPAN = 0.62;
const BAYS = 14;
/** 食卓のある区画と、運動器具のある区画。左の壁ぎわ */
const TABLE_BAY = 7, RUN_BAY = 11;
const bayAngle = (i: number) => -SPAN + (i + 0.5) * ((2 * SPAN) / BAYS);
const SEAT = 0.66, TABLE_Z = -1.85;
/** 食卓の2席と、運動器具の上。乗員を立たせる角度と奥行き */
export const SEATS = [-1, 1].map((s) => ({ a: bayAngle(TABLE_BAY) + (s * SEAT) / FLOOR, z: TABLE_Z, turn: s < 0 ? 0 : Math.PI }));
export const TREADMILL = { a: bayAngle(RUN_BAY), z: -W + 0.72, up: 0.16 };

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** 家具の足元の影と、天井の明かりの落ちる場所を描いた、床の明るさの図 */
function floorLight(): THREE.CanvasTexture {
  const len = 2 * SPAN * FLOOR;
  const w = 2048, h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cfcfcf';
  g.fillRect(0, 0, w, h);
  const px = (s: number) => (s / len) * w, pz = (z: number) => ((z + W) / (2 * W)) * h;
  for (const z of [-1.15, 1.15]) {
    for (let i = 0; i < 24; i++) {
      const x = ((i + 0.5) / 24) * w;
      const e = g.createRadialGradient(x, pz(z), 0, x, pz(z), px(1.3));
      e.addColorStop(0, 'rgba(255,255,255,.55)');
      e.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = e;
      g.fillRect(x - px(1.3), 0, px(2.6), h);
    }
  }
  // 影だけを落とすため、形そのものは画面の外に描く
  const shade = (s: number, z: number, ws: number, wz: number, blur: number, k: number) => {
    g.save();
    g.shadowColor = `rgba(0,0,0,${k})`;
    g.shadowBlur = blur;
    g.shadowOffsetX = w * 2;
    g.fillStyle = '#000';
    g.fillRect(px(s - ws / 2) - w * 2, pz(z - wz / 2), px(ws), pz(wz) - pz(0));
    g.restore();
  };
  for (const s of [-1, 1]) shade(len / 2, s * (W + 0.2), len + 4, 0.7, 60, 0.75);
  for (let i = 0; i < BAYS; i++) {
    const s = ((i + 0.5) / BAYS) * len;
    if (i % 4 !== 3) for (const [b, k] of [[70, 0.6], [18, 0.75]] as const) shade(s, -W + 0.45, 1.95, 0.62, b, k);
    else if (i === TABLE_BAY) {
      shade(s, -2.2, 0.8, 1.5, 60, 0.5);
      for (const e of [-1, 1]) shade(s + e * SEAT, TABLE_Z, 0.36, 0.36, 30, 0.7);
    } else shade(s, -W + 0.72, 1.7, 0.72, 30, 0.8);
    const [z, d] = i % 3 === 0 ? [W - 0.45, 0.7] : i % 3 === 1 ? [W - 0.32, 0.6] : [W - 0.3, 0.56];
    for (const [b, k] of [[70, 0.6], [18, 0.75]] as const) shade(s, z, 1.85, d, b, k);
    if (i % 3 === 0) shade(s + 0.15, W - 1.3, 0.3, 0.3, 26, 0.7);
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

/** 磨いた床に映る天井の明かり。視線を床で折り返し、天井の照明に当たるかを計算する */
function sheen(isFloor: N, s: N, p: N): N {
  const up: N = vec3(p.x, p.y, 0).normalize().negate();
  const along: N = vec3(up.y, up.x.negate(), 0);
  const eye: N = positionWorld.sub(cameraPosition).normalize().toVar();
  const rise: N = eye.dot(up).negate().max(0.02).toVar();
  // 天井までの道のり。床も天井も反っているので、遠くは頭打ちにする
  const far: N = float(FLOOR - CEILING).div(rise).min(9).toVar();
  const z: N = p.z.add(eye.z.mul(far));
  const u: N = s.add(eye.dot(along).mul(far)).div((2 * SPAN * FLOOR) / 24);
  // 板ごとに、映り込みの乱れ方を少し変える
  const board: N = hash(floor(p.z.div(0.15)).add(300)).sub(0.5);
  const blur: N = far.mul(0.035).add(0.09);
  const strip: N = abs(z).sub(1.15).add(board.mul(0.12)).div(blur).pow(2).negate().exp();
  const gap: N = smoothstep(0.5, 0.36, abs(fract(u.add(board.mul(0.12))).sub(0.5)));
  const lamps: N = strip.mul(gap.mul(0.8).add(0.2)).mul(1.5);
  // 天井より先に壁に当たる視線。白い壁、暗い窓、窓の上の間接照明が映る
  const reach: N = float(W).sub(p.z.mul(eye.z.sign())).div(eye.z.abs().max(0.02)).toVar();
  const at: N = rise.mul(reach).add(board.mul(0.16)).toVar();
  const soft: N = reach.mul(0.03).add(0.07).toVar();
  const pane: N = smoothstep(float(0.95).sub(soft), float(0.95).add(soft), at).mul(smoothstep(float(1.95).add(soft), float(1.95).sub(soft), at));
  const led: N = at.sub(1.98).div(soft.mul(0.8)).pow(2).negate().exp();
  const wall: N = pane.oneMinus().mul(0.22).add(led);
  const fresnel: N = float(1).sub(rise).pow(5).mul(0.85).add(0.05);
  return vec3(1, 0.93, 0.82).mul(mix(lamps, wall, smoothstep(2.75, 2.55, at))).mul(fresnel).mul(isFloor);
}

/** 居住区の部材に、板目や継ぎ目と、隅ほど暗くなる陰影をつける */
function finish(group: THREE.Group): void {
  const p: N = positionLocal;
  const rad: N = p.xy.length();
  const ang: N = p.y.atan(p.x);
  const s: N = ang.mul(FLOOR);
  const h: N = float(FLOOR).sub(rad);
  const side: N = float(W).sub(abs(p.z));
  const lightMap = floorLight();
  const onFloor: N = (texture(lightMap, vec2(ang.div(2 * SPAN).add(0.5), p.z.div(2 * W).add(0.5).oneMinus())) as N).r;
  const low: N = smoothstep(0, 0.7, h).mul(0.45).add(0.55);
  const top: N = float(FLOOR - CEILING);
  const shell: N = low.mul(smoothstep(0, 0.5, abs(top.sub(h)).add(side.max(0))).mul(0.28).add(0.72));
  const line = (x: N, w: number): N => smoothstep(w, w * 0.35, abs(fract(x.add(0.5)).sub(0.5)));
  const isFloor: N = smoothstep(0.03, 0.02, h);

  const paint: Partial<Record<MatName, () => N>> = {
    wood: () => {
      const row: N = floor(p.z.div(0.15));
      const along: N = s.div(1.7).add(hash(row.add(40)).mul(7));
      const id: N = hash(row.mul(17).add(floor(along)).add(900));
      const grain: N = mx_noise_float(vec3(s.mul(1.6), p.z.mul(34), rad.mul(30).add(id.mul(20)))).mul(0.5)
        .add(mx_noise_float(vec3(s.mul(7), p.z.mul(120), rad.mul(90))).mul(0.25));
      const seam: N = line(p.z.div(0.15), 0.035).max(line(along, 0.004)).mul(isFloor);
      const c: N = mix(vec3(0.36, 0.2, 0.1), vec3(0.5, 0.3, 0.165), id.mul(isFloor).add(isFloor.oneMinus().mul(0.5)));
      return c.mul(grain.mul(0.3).add(1)).mul(seam.mul(0.55).oneMinus()).mul(mix(low, onFloor, isFloor));
    },
    carpet: () => {
      const weave: N = mx_noise_float(vec3(s.mul(60), p.z.mul(60), 3)).mul(0.22).add(mx_noise_float(vec3(s.mul(2.5), p.z.mul(2.5), 8)).mul(0.08));
      return vec3(0.085, 0.112, 0.135).mul(weave.add(1)).mul(onFloor);
    },
    cream: () => {
      const pitch = (2 * SPAN * FLOOR) / BAYS;
      const seam: N = line(s.div(pitch).add(0.5), 0.004).max(line(h.div(0.9).add(0.08), 0.007).mul(smoothstep(2.35, 2.3, h))).max(line(p.z.div(1.5), 0.004).mul(smoothstep(2.6, 2.63, h)));
      return vec3(0.8, 0.735, 0.62).mul(seam.mul(0.4).oneMinus()).mul(shell).mul(mix(float(1), onFloor, isFloor));
    },
    white: () => vec3(0.66, 0.65, 0.61).mul(low),
    cloth: () => vec3(0.032, 0.105, 0.125).mul(low).mul(mx_noise_float(p.mul(70)).mul(0.2).add(1)),
  };
  for (const m of group.children as THREE.Mesh[]) {
    const f = paint[m.name as MatName];
    if (!f) continue;
    const mat = (m.material as THREE.MeshStandardNodeMaterial).clone();
    mat.colorNode = f();
    if (m.name === 'wood') {
      mat.roughness = 0.42;
      mat.emissiveNode = sheen(isFloor.mul(onFloor.mul(onFloor)), s, p);
    }
    m.material = mat;
  }
}

export async function createHabitat(): Promise<{ group: THREE.Group; screens: THREE.MeshStandardNodeMaterial }> {
  const k = new Kit();
  const r = rng(2036);
  const span = SPAN;
  const slab = (mat: MatName, r0: number, r1: number, z0: number, z1: number, a0 = -span, a1 = span, seg = 40) =>
    k.add(mat, arcGeo([[r1 - RING_RADIUS, z1], [r0 - RING_RADIUS, z1], [r0 - RING_RADIUS, z0], [r1 - RING_RADIUS, z0]], RING_RADIUS, a0, a1, seg));

  slab('wood', FLOOR, FLOOR + 0.2, -W, W);
  slab('carpet', FLOOR - 0.012, FLOOR, -0.8, 0.8);
  for (const z of [-0.86, 0.8]) slab('cream', FLOOR - 0.014, FLOOR, z, z + 0.06);
  slab('cream', CEILING - 0.2, CEILING, -W, W);
  // 天井の明かり
  for (const z of [-1.15, 1.15]) {
    slab('dark', CEILING, CEILING + 0.05, z - 0.2, z + 0.2);
    for (let i = 0; i < 24; i++) {
      const a = -span + (i + 0.5) * ((2 * span) / 24);
      slab('lamp', CEILING + 0.045, CEILING + 0.057, z - 0.1, z + 0.1, a - 0.019, a + 0.019, 2);
    }
  }
  for (let i = 0; i < 5; i++) slab('metal', CEILING + 0.03, CEILING + 0.122, -0.42 + i * 0.21, -0.33 + i * 0.21);

  await breathe();
  // 壁。窓の高さだけ開けておく
  const sill = FLOOR - 0.95, head = FLOOR - 1.95;
  for (const s of [-1, 1]) {
    const z0 = s > 0 ? W : -W - 0.25, z1 = z0 + 0.25;
    slab('cream', sill, FLOOR, z0, z1);
    slab('cream', CEILING, head, z0, z1);
    slab('wood', FLOOR - 0.16, FLOOR, s > 0 ? W - 0.03 : -W, s > 0 ? W : -W + 0.03);
    // 窓の上の間接照明と、手すり
    slab('lamp', head - 0.05, head - 0.02, s > 0 ? W - 0.05 : -W + 0.02, s > 0 ? W - 0.02 : -W + 0.05);
    slab('wood', sill - 0.02, sill + 0.03, s > 0 ? W - 0.2 : -W + 0.12, s > 0 ? W - 0.12 : -W + 0.2);
    slab('metal', sill - 0.05, sill, s > 0 ? W - 0.12 : -W - 0.25, s > 0 ? W + 0.25 : -W + 0.12);
  }
  const bays = BAYS;
  const pitch = (2 * span) / bays;
  const at = (a: number, radius: number, z: number, fn: () => void) => k.at({ rot: [0, 0, a] }, () => k.at({ at: [radius, 0, z] }, fn));
  for (let i = 0; i <= bays; i++) {
    await breathe();
    const a = -span + i * pitch;
    for (const s of [-1, 1]) at(a, (sill + head) / 2, s * (W + 0.1), () => k.add('cream', new RoundedBoxGeometry(1.02, 0.5, 0.36, 2, 0.05)));
    // 天井の梁
    at(a, CEILING + 0.06, 0, () => k.box('cream', 0.14, 0.1, 2 * W));
    for (const s of [-1, 1]) at(a, (FLOOR + CEILING) / 2, s * (W - 0.05), () => k.box('white', FLOOR - CEILING, 0.05, 0.08));
  }
  for (let i = 0; i < bays; i++) {
    await breathe();
    const a = -span + (i + 0.5) * pitch;
    // 左の壁: 水耕栽培の棚。右の壁: 机と座席、寝室の扉
    if (i % 4 !== 3) {
      at(a, FLOOR, -W + 0.45, () => {
        for (const h of [0.35, 0.86]) {
          k.box('white', 0.1, 1.9, 0.62, { at: [-h, 0, 0] });
          k.box('lamp', 0.02, 1.7, 0.05, { at: [-h - 0.44, 0, -0.12] });
          for (let n = 0; n < 13; n++) leaf(k, r, [-h - 0.05, -0.84 + n * 0.14, (n % 2 ? 0.13 : -0.13) + (r() - 0.5) * 0.06], Math.floor(i * 1.7 + h * 3));
        }
        for (const y of [-0.95, 0.95]) k.box('wood', 1.32, 0.05, 0.6, { at: [-0.66, y, 0] });
      });
    }
    if (i === TABLE_BAY) at(a, FLOOR, 0, () => dining(k, r));
    else if (i % 4 === 3) at(a, FLOOR, TREADMILL.z, () => treadmill(k));
    if (i % 3 === 0) {
      at(a, FLOOR, W - 0.55, () => {
        k.add('wood', new RoundedBoxGeometry(0.05, 1.7, 0.75, 2, 0.02), { at: [-0.74, 0, 0.1] });
        for (const y of [-0.75, 0.75]) k.box('white', 0.72, 0.06, 0.6, { at: [-0.36, y, 0.1] });
        k.box('dark', 0.42, 0.72, 0.04, { at: [-1.06, 0.2, 0.3], rot: [0, 0.12, 0] });
        k.add('cloth', latheGeo([[0.01, 0.4], [0.2, 0.41], [0.23, 0.46], [0.2, 0.52], [0.01, 0.53]], 24), { rot: [0, -Math.PI / 2, 0], at: [0, 0.15, -0.75] });
        k.rod('metal', [0, 0.15, -0.75], [-0.42, 0.15, -0.75], 0.035, 10);
        k.add('accent', new THREE.CylinderGeometry(0.042, 0.038, 0.1, 18), { at: [-0.82, -0.5, 0.05], rot: [0, 0, Math.PI / 2] });
        k.add('white', new RoundedBoxGeometry(0.02, 0.44, 0.16, 2, 0.008), { at: [-0.78, 0.2, -0.02] });
        // 本と紙
        for (let n = 0; n < 6; n++) k.box((['cloth', 'accent', 'cream', 'wood', 'hullDark', 'cream'] as const)[n]!, 0.2 + r() * 0.07, 0.035, 0.15, { at: [-0.89, -0.74 + n * 0.042, 0.28] });
        k.box('white', 0.004, 0.21, 0.29, { at: [-0.768, -0.22, 0.02], rot: [0.3, 0, 0] });
      });
    } else if (i % 3 === 1) {
      at(a, FLOOR, W - 0.32, () => {
        k.add('cream', new RoundedBoxGeometry(0.36, 1.9, 0.6, 2, 0.03), { at: [-0.18, 0, 0] });
        for (const y of [-0.47, 0.47]) {
          k.add('cloth', new RoundedBoxGeometry(0.13, 0.9, 0.58, 3, 0.05), { at: [-0.42, y, -0.01] });
          k.add('cloth', new RoundedBoxGeometry(0.44, 0.9, 0.13, 3, 0.05), { at: [-0.68, y, 0.24], rot: [0, -0.12, 0] });
        }
        k.add('accent', new RoundedBoxGeometry(0.32, 0.36, 0.12, 3, 0.05), { at: [-0.62, 0.68, 0.1], rot: [0.12, -0.25, 0] });
      });
    } else {
      // 収納棚
      at(a, FLOOR, W - 0.3, () => {
        k.add('white', new RoundedBoxGeometry(0.9, 1.9, 0.56, 2, 0.025), { at: [-0.45, 0, 0] });
        for (const y of [-0.63, 0, 0.63]) for (const h of [0.24, 0.66]) {
          k.add(y === 0 && h > 0.5 ? 'wood' : 'cream', new RoundedBoxGeometry(0.38, 0.58, 0.03, 2, 0.012), { at: [-h, y, -0.285] });
          k.box('metal', 0.02, 0.16, 0.02, { at: [-h - 0.12, y, -0.31] });
        }
      });
    }
  }
  const screens = new THREE.MeshStandardNodeMaterial({ color: 0x050709, emissive: 0x9fd6ff, emissiveIntensity: 0.9, roughness: 0.3 });
  await breathe();
  const group = k.build(false);
  await breathe();
  finish(group);
  await breathe();
  for (let i = 0; i < bays; i += 3) {
    const a = -span + (i + 0.5) * pitch;
    const g = new THREE.Group();
    g.rotation.z = a;
    const m = new THREE.Mesh(boxGeo(0.34, 0.62, 0.01), screens);
    m.position.set(FLOOR - 1.06, 0.2, W - 0.275);
    m.rotation.y = 0.12;
    g.add(m);
    group.add(g);
  }
  const leaves = new THREE.Mesh(leafGeometry(), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.65, side: THREE.DoubleSide }));
  group.add(leaves);
  await breathe();
  group.add(wallPanels(pitch));
  return { group, screens };
}

/** 窓ぎわの食卓。上が -x、床の弧に沿う向きが y */
function dining(k: Kit, r: () => number): void {
  const z = -2.2, up: [number, number, number] = [0, 0, Math.PI / 2];
  k.add('wood', new RoundedBoxGeometry(0.045, 0.74, 1.46, 3, 0.02), { at: [-0.74, 0, z] });
  k.add('metal', new THREE.CylinderGeometry(0.045, 0.045, 0.72, 16), { at: [-0.36, 0, -1.85], rot: up });
  k.add('hullDark', new RoundedBoxGeometry(0.03, 0.5, 0.5, 2, 0.012), { at: [-0.015, 0, -1.85] });
  for (const s of [-1, 1]) {
    k.add('cloth', latheGeo([[0.01, 0.4], [0.19, 0.41], [0.215, 0.45], [0.19, 0.495], [0.01, 0.5]], 24), { rot: [0, -Math.PI / 2, 0], at: [0, s * SEAT, TABLE_Z] });
    k.rod('metal', [0, s * SEAT, TABLE_Z], [-0.42, s * SEAT, TABLE_Z], 0.035, 10);
    // 盆、椀、皿、箸
    k.add('hullDark', new RoundedBoxGeometry(0.014, 0.25, 0.38, 2, 0.006), { at: [-0.77, s * 0.2, TABLE_Z] });
    const bowl = (y: number, dz: number, w: number, h: number, mat: MatName, food: MatName) => {
      k.add(mat, latheGeo([[w * 0.45, 0], [w * 0.8, h * 0.4], [w, h], [w * 0.93, h], [w * 0.72, h * 0.5]], 20), { at: [-0.777, y, TABLE_Z + dz], rot: [0, -Math.PI / 2, 0] });
      k.add(food, new THREE.CylinderGeometry(w * 0.88, w * 0.7, 0.012, 18), { at: [-0.777 - h * 0.78, y, TABLE_Z + dz], rot: up });
    };
    bowl(s * 0.24, -0.1, 0.058, 0.055, 'accent', 'cream');
    bowl(s * 0.24, 0.09, 0.052, 0.05, 'white', 'accent');
    bowl(s * 0.14, 0, 0.07, 0.022, 'white', 'wood');
    for (const e of [0, 0.012]) k.rod('accent', [-0.782, s * 0.3 + e, TABLE_Z - 0.1], [-0.782, s * 0.3 + e, TABLE_Z + 0.09], 0.003, 5);
  }
  // 窓ぎわの鉢植えと水差し
  k.add('white', latheGeo([[0.01, 0], [0.06, 0], [0.085, 0.13], [0.075, 0.13], [0.07, 0.11], [0.01, 0.11]], 22), { at: [-0.762, 0, -2.72], rot: [0, -Math.PI / 2, 0] });
  for (const y of [-0.03, 0.03]) leaf(k, r, [-0.87, y, -2.72], 1);
  k.add('silver', latheGeo([[0.01, 0], [0.055, 0], [0.058, 0.15], [0.036, 0.2], [0.04, 0.23], [0.01, 0.23]], 22), { at: [-0.762, 0.12, -2.4], rot: [0, -Math.PI / 2, 0] });
}

/** 走る運動器具。前は y の正の向き */
function treadmill(k: Kit): void {
  k.add('hullDark', new RoundedBoxGeometry(0.15, 1.75, 0.74, 3, 0.03), { at: [-0.075, 0, 0] });
  k.box('rubber', 0.012, 1.55, 0.5, { at: [-0.154, 0, 0] });
  for (const s of [-1, 1]) {
    k.add('white', new RoundedBoxGeometry(0.05, 1.7, 0.09, 2, 0.015), { at: [-0.16, 0, s * 0.31] });
    k.rod('metal', [-0.12, 0.72, s * 0.33], [-1.2, 0.88, s * 0.33], 0.026, 10);
    k.rod('accent', [-1.0, 0.3, s * 0.33], [-1.0, 0.85, s * 0.33], 0.024, 10);
  }
  k.rod('metal', [-1.2, 0.88, -0.33], [-1.2, 0.88, 0.33], 0.026, 10);
  k.add('hullDark', new RoundedBoxGeometry(0.26, 0.04, 0.46, 2, 0.015), { at: [-1.3, 0.89, 0], rot: [0, 0, -0.25] });
  k.box('lamp', 0.05, 0.01, 0.3, { at: [-1.33, 0.862, 0], rot: [0, 0, -0.25] });
}

/** 壁に掛ける案内板や絵。1枚の画像に4列2段で描く */
function panelArt(): THREE.CanvasTexture {
  const w = 512, h = 208;
  const c = document.createElement('canvas');
  c.width = w * 4;
  c.height = h * 2;
  const g = c.getContext('2d')!;
  const font = (px: number, weight = 600) => { g.font = `${weight} ${px}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif`; };
  const text = (t: string, x: number, y: number, px: number, color: string, weight = 600) => { font(px, weight); g.fillStyle = color; g.fillText(t, x, y); };
  const disc = (x: number, y: number, r: number, color: string) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const r = rng(77);
  const cells: (() => void)[] = [
    // 居住区の案内
    () => {
      g.fillStyle = '#1c2a33'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#d4562c'; g.fillRect(0, 0, 118, h);
      text('B', 28, 138, 96, '#fff', 800);
      text('居住区', 148, 92, 62, '#f3eee4', 700);
      text('HABITAT RING  0.38 G', 150, 148, 27, '#a9bcc4');
    },
    // 火星の絵
    () => {
      g.fillStyle = '#e9c9a0'; g.fillRect(0, 0, w, h);
      disc(388, 74, 44, '#fbeed4');
      ['#c9793f', '#a94f28', '#7a3219'].forEach((col, i) => {
        g.fillStyle = col; g.beginPath(); g.moveTo(0, h);
        for (let x = 0; x <= w; x += 32) g.lineTo(x, 104 + i * 32 + Math.sin(x * 0.012 * (i + 1) + i * 2) * 20);
        g.lineTo(w, h); g.fill();
      });
      text('ARCADIA', 26, 50, 32, '#7a3219', 800);
    },
    // 子どもの絵
    () => {
      g.fillStyle = '#f6f2e6'; g.fillRect(0, 0, w, h);
      disc(100, 104, 62, '#4a90c8'); disc(82, 88, 20, '#6cae5a'); disc(126, 124, 16, '#6cae5a');
      disc(420, 104, 44, '#d8703c');
      g.strokeStyle = '#444'; g.lineWidth = 5; g.setLineDash([14, 12]);
      g.beginPath(); g.moveTo(168, 90); g.quadraticCurveTo(268, 10, 370, 84); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#e4b43c'; g.beginPath(); g.moveTo(292, 48); g.lineTo(246, 34); g.lineTo(250, 68); g.fill();
      text('いってらっしゃい', 176, 182, 27, '#c04a3a', 700);
    },
    // 家族や友人の写真
    () => {
      g.fillStyle = '#b98d5c'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5; i++) {
        g.save(); g.translate(62 + i * 97, 104 + (r() - 0.5) * 40); g.rotate((r() - 0.5) * 0.22);
        g.fillStyle = '#f7f3ea'; g.fillRect(-41, -50, 82, 100);
        const top = ['#8fc0dc', '#f0c48c', '#a8cfa0', '#c9b4dc', '#f2dc9c'][i]!;
        g.fillStyle = top; g.fillRect(-34, -43, 68, 68);
        g.fillStyle = ['#4e8a57', '#c0714c', '#3f7f92', '#7a6590', '#5f9760'][i]!; g.fillRect(-34, 4, 68, 21);
        disc(-10, -4, 9, '#5a3b2b'); disc(12, -1, 8, '#2f2320');
        g.restore();
      }
    },
    // 栽培の表示
    () => {
      g.fillStyle = '#e8efe2'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#4c8a4e';
      for (const [x, y, t] of [[82, 118, -0.7], [118, 92, 0.6], [92, 70, -0.5]] as const) { g.save(); g.translate(x, y); g.rotate(t); g.beginPath(); g.ellipse(0, 0, 46, 19, 0, 0, 7); g.fill(); g.restore(); }
      g.fillRect(96, 74, 8, 108);
      text('水耕栽培', 176, 94, 58, '#2f5e38', 700);
      text('葉物  ハーブ  いちご', 180, 146, 29, '#55735a');
    },
    // 航路の図
    () => {
      g.fillStyle = '#0e1a24'; g.fillRect(0, 0, w, h);
      g.lineWidth = 3;
      for (const [rr, col] of [[42, '#4b88c4'], [72, '#c4683a']] as const) { g.strokeStyle = col; g.beginPath(); g.arc(112, 104, rr, 0, 7); g.stroke(); }
      disc(112, 104, 11, '#ffd58a'); disc(112, 146, 7, '#7fb8ec'); disc(112, 32, 6, '#e88a58');
      g.strokeStyle = '#f3eee4'; g.beginPath(); g.ellipse(112, 89, 57, 57, 0, Math.PI / 2, -Math.PI / 2, true); g.stroke();
      text('地球から火星へ', 214, 92, 38, '#f3eee4', 700);
      text('KANATA  2035', 216, 142, 29, '#8fb0c4');
    },
    // 非常時の案内
    () => {
      g.fillStyle = '#f1ece0'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#2d8a5a'; g.fillRect(24, 28, 152, 152);
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(52, 90); g.lineTo(104, 90); g.lineTo(104, 58); g.lineTo(154, 104); g.lineTo(104, 150); g.lineTo(104, 118); g.lineTo(52, 118); g.fill();
      text('退避区画', 206, 98, 58, '#24513a', 700);
      text('STORM SHELTER', 210, 148, 31, '#5a6f62');
    },
    // 山と海の絵
    () => {
      const e = g.createLinearGradient(0, 0, 0, h); e.addColorStop(0, '#f3b78a'); e.addColorStop(0.6, '#f8e2c0'); e.addColorStop(0.61, '#3f7c98'); e.addColorStop(1, '#1f4f6c');
      g.fillStyle = e; g.fillRect(0, 0, w, h);
      g.fillStyle = '#5b6f94'; g.beginPath(); g.moveTo(90, 126); g.quadraticCurveTo(208, 96, 240, 40); g.lineTo(284, 40); g.quadraticCurveTo(318, 96, 440, 126); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(240, 40); g.lineTo(284, 40); g.lineTo(302, 74); g.lineTo(276, 62); g.lineTo(260, 78); g.lineTo(244, 62); g.lineTo(222, 74); g.fill();
    },
  ];
  cells.forEach((draw, i) => {
    g.save();
    g.translate((i % 4) * w, Math.floor(i / 4) * h);
    g.beginPath(); g.rect(0, 0, w, h); g.clip();
    draw();
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 窓の上の壁に、案内板と絵を並べる */
function wallPanels(pitch: number): THREE.Mesh {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const hw = 0.54, hh = 0.22, radius = CEILING + 0.36;
  const plan: [bay: number, side: -1 | 1, cell: number][] = [
    [1, 1, 5], [3, -1, 0], [4, 1, 7], [5, -1, 4], [6, 1, 3], [8, -1, 1], [8, 1, 0], [9, 1, 2], [10, -1, 4], [11, 1, 6], [12, -1, 7], [13, 1, 1],
  ];
  for (const [bay, side, cell] of plan) {
    const a = -SPAN + (bay + 0.5) * pitch;
    const up = new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0), n = new THREE.Vector3(0, 0, -side);
    const right = new THREE.Vector3().crossVectors(up, n);
    const o = new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, side * (W - 0.045));
    const b = pos.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const q = o.clone().addScaledVector(right, x * hw).addScaledVector(up, y * hh);
      pos.push(q.x, q.y, q.z);
      nor.push(n.x, n.y, n.z);
      uv.push(((cell % 4) + (x + 1) / 2) / 4, 1 - (Math.floor(cell / 4) + (1 - y) / 2) / 2);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ map: panelArt(), roughness: 0.6 }));
}

/** 葉はまとめて1つの形にするので、いったんためておく */
let pending: { m: THREE.Matrix4; c: THREE.Color }[] = [];
/** 葉物、香草、豆の苗。種類ごとの葉の枚数、長さ、幅、開き方、色合い */
const PLANTS = [
  { n: 11, len: [0.1, 0.17], wide: 1.45, open: [0.35, 1.25], hue: [0.245, 0.03], light: 0.24 },
  { n: 15, len: [0.07, 0.13], wide: 0.95, open: [0.2, 1.15], hue: [0.315, 0.03], light: 0.15 },
  { n: 9, len: [0.14, 0.27], wide: 0.42, open: [0.1, 0.65], hue: [0.28, 0.03], light: 0.19 },
] as const;

function leaf(k: Kit, r: () => number, at: [number, number, number], kind: number): void {
  const base = k.current;
  const plant = PLANTS[kind % PLANTS.length]!;
  const n = plant.n + Math.floor(r() * 4);
  const hue = plant.hue[0] + (r() - 0.5) * plant.hue[1];
  for (let i = 0; i < n; i++) {
    // 外側の葉ほど寝て、内側の若い葉ほど立って明るい
    const u = i / (n - 1);
    const size = plant.len[1] + (plant.len[0] - plant.len[1]) * u;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(at[0] - u * 0.02, at[1], at[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 2.4 + r() * 0.5, 0, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.5, 0, plant.open[1] + (plant.open[0] - plant.open[1]) * u + (r() - 0.5) * 0.2))),
      new THREE.Vector3(size, size, size * plant.wide).multiplyScalar(0.85 + r() * 0.3),
    );
    pending.push({ m: new THREE.Matrix4().multiplyMatrices(base, m), c: new THREE.Color().setHSL(hue - 0.02 * u, 0.62 + r() * 0.15, plant.light * (0.75 + 0.55 * u + r() * 0.15)) });
  }
}

function leafGeometry(): THREE.BufferGeometry {
  // 根元から -x（内側＝上）へ伸びて外へ反る葉。中央の葉脈がくぼみ、縁は少し波打つ
  const rows = [[0, 0.03], [0.14, 0.1], [0.34, 0.24], [0.58, 0.3], [0.8, 0.22], [0.95, 0.08], [1, 0.01]] as const;
  const shape: [number, number, number, number][] = [];
  const tri: number[] = [];
  rows.forEach(([u, w], j) => {
    const bend = -0.5 * u * u, fold = w * 0.38;
    const wave = 0.03 * Math.sin(j * 2.6);
    shape.push([-u - bend * 0.4, bend + fold + wave, w, 0.95], [-u - bend * 0.4, bend, 0, 1.22], [-u - bend * 0.4, bend + fold - wave, -w, 0.95]);
    if (!j) return;
    const a = (j - 1) * 3, b = j * 3;
    tri.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  });
  const per = shape.length;
  const pos = new Float32Array(pending.length * per * 3), col = new Float32Array(pending.length * per * 3);
  const idx: number[] = [];
  const v = new THREE.Vector3();
  pending.forEach(({ m, c }, i) => {
    shape.forEach(([x, y, z, tone], j) => {
      v.set(x, y, z).applyMatrix4(m).toArray(pos, (i * per + j) * 3);
      const b = tone * (0.45 + 0.65 * Math.min(1, -x * 1.6));
      col.set([c.r * b, c.g * b, c.b * b], (i * per + j) * 3);
    });
    for (const t of tri) idx.push(t + i * per);
  });
  pending = [];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
