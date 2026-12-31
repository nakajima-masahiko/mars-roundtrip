import { describe, expect, it } from 'vitest';
import { GRAVITY, Walk, type Ground } from '../src/core/walk';

const flat = (solid: Ground['solid'] = () => false): Ground => ({ height: () => 0, solid });
const run = (w: Walk, s: number) => { for (let i = 0; i < s * 60; i++) w.step(1 / 60); };

describe('基地を歩く', () => {
  it('向いているほうへ、歩く速さで進む', () => {
    const w = new Walk();
    w.ground = flat();
    w.place(0, 0, Math.PI / 2);
    w.input.y = 1;
    run(w, 5);
    // yaw 90度は -x を向く
    expect(w.x).toBeLessThan(-11);
    expect(w.x).toBeGreaterThan(-13.5);
    expect(Math.abs(w.z)).toBeLessThan(0.01);
  });

  it('壁は通り抜けず、沿って滑る', () => {
    const w = new Walk();
    w.ground = flat((_x, z) => z < -2);
    w.place(0, 0, -0.6);
    w.input.y = 1;
    run(w, 4);
    expect(w.z).toBeGreaterThanOrEqual(-2);
    expect(w.x).toBeGreaterThan(3);
  });

  it('火星の重力で跳び、着地して止まる', () => {
    const w = new Walk();
    w.ground = flat();
    w.jump();
    let top = 0, air = 0;
    for (let i = 0; i < 240; i++) {
      w.step(1 / 60);
      top = Math.max(top, w.lift);
      if (w.lift > 0) air += 1 / 60;
    }
    expect(top).toBeCloseTo(3.2 ** 2 / (2 * GRAVITY), 1);
    expect(air).toBeCloseTo((2 * 3.2) / GRAVITY, 1);
    expect(w.lift).toBe(0);
  });
});
