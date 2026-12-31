import { describe, expect, it } from 'vitest';
import { Pacer } from '../src/core/pacer';

/** cost は倍率1のときの描画時間、cap は端末の最短フレーム時間 */
function run(cost: number, cap: number, frames = 3000, start = 1.5): number {
  const p = new Pacer();
  let r = start;
  for (let i = 0; i < frames; i++) r = p.push(Math.max(cap, cost * r * r), r, 1.5);
  return r;
}

describe('細かさの自動調整', () => {
  it('描画が重い端末では下げて、毎秒30コマ以上にする', () => {
    const r = run(40, 16.7);
    expect(r).toBeLessThan(1);
    expect(40 * r * r).toBeLessThan(33);
  });
  it('余裕のある端末では下げない', () => {
    expect(run(3, 16.7)).toBe(1.5);
  });
  it('毎秒30コマに制限された端末では、下げたままにしない', () => {
    const p = new Pacer();
    let r = 1.5, low = 0;
    for (let i = 0; i < 6000; i++) {
      r = p.push(33.3, r, 1.5);
      if (r < 1.4) low++;
    }
    expect(low / 6000).toBeLessThan(0.1);
  });
});
