import * as THREE from 'three/webgpu';

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** a から b の間を 0 から 1 へ（範囲外は固定） */
export const ramp = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
export const ease = (x: number) => x * x * (3 - 2 * x);
export const smooth = (x: number, a: number, b: number) => ease(ramp(x, a, b));
/** 値が a から b の間だけ 1 になり、両端 f の長さで立ち上がる */
export const pulse = (x: number, a: number, b: number, f: number) => smooth(x, a, a + f) * (1 - smooth(x, b - f, b));
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 再現性のある乱数 */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 時刻つきの通過点をなめらかに結ぶ（速度も連続する三次補間）。両端では止まらず、動きながら始まり、動きながら終わる */
export function track(keys: readonly (readonly [number, number, number, number])[]) {
  const n = keys.length;
  return (t: number, out = new THREE.Vector3()): THREE.Vector3 => {
    if (t <= keys[0]![0]) return out.set(keys[0]![1], keys[0]![2], keys[0]![3]);
    if (t >= keys[n - 1]![0]) return out.set(keys[n - 1]![1], keys[n - 1]![2], keys[n - 1]![3]);
    let i = 1;
    while (keys[i]![0] < t) i++;
    const a = keys[i - 1]!, b = keys[i]!;
    const p = keys[i - 2] ?? a, q = keys[i + 1] ?? b;
    const h = b[0] - a[0];
    const u = (t - a[0]) / h;
    const u2 = u * u, u3 = u2 * u;
    const r = [0, 0, 0];
    for (let k = 1; k <= 3; k++) {
      const m0 = p === a ? b[k]! - a[k]! : ((b[k]! - p[k]!) / (b[0] - p[0])) * h;
      const m1 = q === b ? b[k]! - a[k]! : ((q[k]! - a[k]!) / (q[0] - a[0])) * h;
      r[k - 1] = (2 * u3 - 3 * u2 + 1) * a[k]! + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b[k]! + (u3 - u2) * m1;
    }
    return out.set(r[0]!, r[1]!, r[2]!);
  };
}

/** 1次元の折れ線（なめらか） */
export function curve(keys: readonly (readonly [number, number])[]) {
  const f = track(keys.map(([t, v]) => [t, v, 0, 0] as const));
  const tmp = new THREE.Vector3();
  return (t: number) => f(t, tmp).x;
}

let slice = 0;
/** 長い準備の途中で画面の更新に順番を譲る。前に譲ってから数ミリ秒しかたっていなければ何もしない */
export async function breathe(ms = 7): Promise<void> {
  if (performance.now() - slice < ms) return;
  await new Promise((r) => setTimeout(r));
  slice = performance.now();
}
