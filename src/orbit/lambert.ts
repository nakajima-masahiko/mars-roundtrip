/**
 * ランベール問題（普遍変数法、1周未満の順行解）と二体問題の伝播。
 */
import { add, cross, dot, len, mul, sub, type V3 } from './vec';
import type { State } from './planets';

function stumpff(z: number): [c: number, s: number] {
  if (z > 1e-6) {
    const q = Math.sqrt(z);
    return [(1 - Math.cos(q)) / z, (q - Math.sin(q)) / (q * z)];
  }
  if (z < -1e-6) {
    const q = Math.sqrt(-z);
    return [(1 - Math.cosh(q)) / z, (Math.sinh(q) - q) / (q * -z)];
  }
  return [1 / 2 - z / 24, 1 / 6 - z / 120];
}

/** r1 から r2 へ dt 秒で移る軌道の両端の速度 */
export function lambert(r1: V3, r2: V3, dt: number, mu: number): { v1: V3; v2: V3 } {
  const R1 = len(r1);
  const R2 = len(r2);
  let dTheta = Math.acos(Math.min(1, Math.max(-1, dot(r1, r2) / (R1 * R2))));
  if (cross(r1, r2)[2] < 0) dTheta = 2 * Math.PI - dTheta;
  const A = Math.sin(dTheta) * Math.sqrt((R1 * R2) / (1 - Math.cos(dTheta)));

  const evalZ = (z: number) => {
    const [C, S] = stumpff(z);
    const y = R1 + R2 + (A * (z * S - 1)) / Math.sqrt(C);
    const t = y < 0 ? -Infinity : ((y / C) ** 1.5 * S + A * Math.sqrt(y)) / Math.sqrt(mu);
    return { y, t };
  };

  let lo = -4 * Math.PI ** 2;
  let hi = 4 * Math.PI ** 2 - 1e-9;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (evalZ(mid).t < dt) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-12) break;
  }
  const { y } = evalZ((lo + hi) / 2);
  const f = 1 - y / R1;
  const g = A * Math.sqrt(y / mu);
  const gd = 1 - y / R2;
  return {
    v1: mul(sub(r2, mul(r1, f)), 1 / g),
    v2: mul(sub(mul(r2, gd), r1), 1 / g),
  };
}

/** 二体問題で状態を dt 秒進める */
export function propagate({ r, v }: State, dt: number, mu: number): State {
  const R = len(r);
  const vr = dot(r, v) / R;
  const alpha = 2 / R - dot(v, v) / mu;
  const sm = Math.sqrt(mu);
  let x = sm * Math.abs(alpha) * dt;
  for (let i = 0; i < 100; i++) {
    const z = alpha * x * x;
    const [C, S] = stumpff(z);
    const F = ((R * vr) / sm) * x * x * C + (1 - alpha * R) * x ** 3 * S + R * x - sm * dt;
    const dF = ((R * vr) / sm) * x * (1 - z * S) + (1 - alpha * R) * x * x * C + R;
    const d = F / dF;
    x -= d;
    if (Math.abs(d) < 1e-9 * Math.max(1, Math.abs(x))) break;
  }
  const z = alpha * x * x;
  const [C, S] = stumpff(z);
  const f = 1 - ((x * x) / R) * C;
  const g = dt - (x ** 3 / sm) * S;
  const rn = add(mul(r, f), mul(v, g));
  const Rn = len(rn);
  const fd = (sm / (Rn * R)) * (z * S - 1) * x;
  const gd = 1 - ((x * x) / Rn) * C;
  return { r: rn, v: add(mul(r, fd), mul(v, gd)) };
}
