import { describe, expect, it } from 'vitest';
import { Walk } from '../src/core/walk';
import { TALKS } from '../src/ui/talks';

const beside = () => {
  const w = new Walk();
  w.place(0, 0, 0);
  w.folk = [{ id: 'ice', x: 0.5, z: -3, reach: 4 }, { id: 'radio', x: 0, z: 2, reach: 4 }];
  return w;
};
const pass = (w: Walk, seconds: number) => { for (let i = 0; i < seconds * 30; i++) w.step(1 / 30); };

describe('基地の人との会話', () => {
  it('正面の近い人に話しかけられる', () => {
    const w = beside();
    expect(w.near?.id).toBe('ice');
    w.yaw = Math.PI;
    expect(w.near?.id).toBe('radio');
  });
  it('話し始めると相手へ向き直り、終えると元に戻る', () => {
    const w = beside();
    w.greet('ice');
    pass(w, 2);
    expect(w.warmth).toBe(1);
    expect(w.yaw).toBeCloseTo(Math.atan2(-0.5, 3), 1);
    w.part();
    pass(w, 1);
    expect(w.friend).toBeNull();
  });
  it('離れると、会話が終わる', () => {
    const w = beside();
    w.greet('ice');
    w.z = 5;
    w.step(1 / 30);
    expect(w.talking).toBe(false);
  });
  it('重さのない所では、高さも含めて相手を探し、目の高さから見上げる', () => {
    const w = new Walk();
    w.place(0, 0, 0);
    w.site = 'eva';
    w.y = 0;
    w.folk = [{ id: 'outside', x: 0, z: -3, reach: 8, face: [0, 2, -3] }];
    expect(w.near?.id).toBe('outside');
    w.y = -12;
    expect(w.near).toBeNull();
    w.y = 0;
    w.greet('outside');
    pass(w, 2);
    expect(w.pitch).toBeCloseTo(Math.atan2(2, 3) - 0.2, 1);
  });
  it('答えは、画面に収まる長さに分けてある', () => {
    for (const t of Object.values(TALKS)) {
      expect(t.asks.length).toBe(3);
      for (const { q, a } of t.asks) {
        expect(q.length).toBeLessThanOrEqual(20);
        for (const page of a) expect(page.length, page).toBeLessThanOrEqual(85);
      }
    }
  });
});
