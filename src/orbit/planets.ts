/**
 * 惑星の近似位置。
 * 出典: JPL "Approximate Positions of the Planets" Table 1（1800〜2050年用）
 * 座標は J2000 黄道座標系、単位は km と km/s。
 */
import { AU_KM, DAY_S, J2000_JD, MU_SUN } from './constants';
import type { V3 } from './vec';

type Elements = readonly [a: number, e: number, i: number, L: number, peri: number, node: number];

const TABLE = {
  mercury: [
    [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  ],
  venus: [
    [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  ],
  earth: [
    [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0],
    [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  ],
  mars: [
    [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  ],
  jupiter: [
    [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  ],
  saturn: [
    [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  ],
} as const satisfies Record<string, readonly [Elements, Elements]>;

export type PlanetName = keyof typeof TABLE;

const RAD = Math.PI / 180;

export function solveKepler(M: number, e: number): number {
  let m = M % (2 * Math.PI);
  if (m > Math.PI) m -= 2 * Math.PI;
  if (m < -Math.PI) m += 2 * Math.PI;
  let E = m + e * Math.sin(m);
  for (let i = 0; i < 30; i++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-13) break;
  }
  return E;
}

export interface State {
  r: V3;
  v: V3;
}

/** ユリウス日 jd における太陽中心の位置と速度 */
export function planetState(name: PlanetName, jd: number): State {
  const T = (jd - J2000_JD) / 36525;
  const [e0, rate] = TABLE[name];
  const at = (k: number) => e0[k]! + rate[k]! * T;
  const a = at(0) * AU_KM;
  const e = at(1);
  const inc = at(2) * RAD;
  const L = at(3) * RAD;
  const peri = at(4) * RAD;
  const node = at(5) * RAD;
  const w = peri - node;
  const E = solveKepler(L - peri, e);
  const b = Math.sqrt(1 - e * e);
  const n = Math.sqrt(MU_SUN / a ** 3);
  const Ed = n / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e);
  const y = a * b * Math.sin(E);
  const vx = -a * Math.sin(E) * Ed;
  const vy = a * b * Math.cos(E) * Ed;
  const cw = Math.cos(w), sw = Math.sin(w);
  const cn = Math.cos(node), sn = Math.sin(node);
  const ci = Math.cos(inc), si = Math.sin(inc);
  const rot = (px: number, py: number): V3 => [
    (cw * cn - sw * sn * ci) * px + (-sw * cn - cw * sn * ci) * py,
    (cw * sn + sw * cn * ci) * px + (-sw * sn + cw * cn * ci) * py,
    sw * si * px + cw * si * py,
  ];
  return { r: rot(x, y), v: rot(vx, vy) };
}

export const planetPosition = (name: PlanetName, jd: number): V3 => planetState(name, jd).r;

/** 公転周期（日）。軌道線を一周分描くために使う */
export function orbitalPeriodDays(name: PlanetName): number {
  return (2 * Math.PI * Math.sqrt((TABLE[name][0][0] * AU_KM) ** 3 / MU_SUN)) / DAY_S;
}
