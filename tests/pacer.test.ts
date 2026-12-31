import { describe, expect, it } from 'vitest';
import { Pacer } from '../src/core/pacer';

/** cost は倍率1のときの描画時間、cap は端末の最短フレーム時間 */
function run(cost: (i: number) => number, cap: number, { frames = 6000, start = 1.5, max = 2 } = {}): { ratio: number; changes: number; slow: number } {
  const p = new Pacer();
  let r = start, changes = 0, slow = 0;
  for (let i = 0; i < frames; i++) {
    const ms = Math.max(cap, cost(i) * r * r);
    if (ms > 34) slow++;
    const n = p.push(ms, r, max);
    if (n !== r) changes++;
    r = n;
  }
  return { ratio: r, changes, slow: slow / frames };
}

describe('細かさの自動調整', () => {
  it('描画が重い端末では下げて、毎秒30コマ以上にする', () => {
    const { ratio } = run(() => 40, 16.7);
    expect(ratio).toBeLessThan(1);
    expect(40 * ratio * ratio).toBeLessThan(33);
  });
  it('余裕のある端末では、上限まで細かくする', () => {
    expect(run(() => 3, 16.7).ratio).toBe(2);
  });
  it('ちょうどよい端末では、何度も上げ下げしない', () => {
    const { changes, slow } = run(() => 8, 16.7, { frames: 9000 });
    expect(changes).toBeLessThan(16);
    expect(slow).toBeLessThan(0.02);
  });
  it('重い場面で下げても、軽い場面になったら戻す', () => {
    expect(run((i) => (i < 1500 ? 30 : 4), 16.7, { frames: 9000 }).ratio).toBeGreaterThan(1.5);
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
