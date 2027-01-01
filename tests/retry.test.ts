import { describe, expect, it } from 'vitest';
import { backoff, retry } from '../src/core/retry';

describe('読み込みのやり直し', () => {
  it('途中で成功すれば、その結果を返す', async () => {
    let n = 0;
    expect(await retry(async () => { if (++n < 3) throw new Error('途切れ'); return n; }, [0, 0])).toBe(3);
  });
  it('最後まで失敗すれば、最後の失敗を伝える', async () => {
    let n = 0;
    await expect(retry(async () => { throw new Error(`${++n}回目`); }, [0, 0])).rejects.toThrow('3回目');
  });
  it('待つ時間は延びていき、15秒で頭打ちになる', () => {
    expect([1, 2, 3, 4, 5, 9].map(backoff)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });
});
