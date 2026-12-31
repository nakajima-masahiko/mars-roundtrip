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

  it('探査車に乗って進み、曲がり、降りる', () => {
    const w = new Walk();
    w.ground = flat();
    w.rover.park(0, 0, 0);
    w.board('chase');
    w.input.y = 1;
    run(w, 4);
    expect(w.rover.z).toBeLessThan(-15);
    expect(Math.abs(w.rover.x)).toBeLessThan(0.01);
    w.input.x = 1;
    run(w, 3);
    // 右へ曲がる
    expect(w.rover.x).toBeGreaterThan(3);
    w.input.x = w.input.y = 0;
    run(w, 3);
    expect(w.rover.speed).toBe(0);
    w.alight();
    expect(w.seat).toBeNull();
    expect(w.rover.covers(w.x, w.z)).toBe(false);
  });

  it('探査車は、岩や建物の手前で止まる', () => {
    const w = new Walk();
    w.ground = { height: () => 0, solid: (_x, z, r = 0.4) => z - r < -20 };
    w.rover.park(0, 0, 0);
    w.board('cab');
    w.input.y = 1;
    run(w, 8);
    expect(w.rover.z).toBeGreaterThan(-17);
    expect(w.rover.z).toBeLessThan(-15);
  });

  it('無人ヘリコプターは建物を横から抜けず、上からは越える', () => {
    const w = new Walk();
    w.ground = { ...flat(), tall: (_x, z, r) => z - r < -40 && z + r > -60 };
    Object.assign(w.drone, { x: 0, z: 0, yaw: 0, up: 10 });
    w.board('chase', 'drone');
    w.input.y = 1;
    run(w, 6);
    expect(w.drone.z).toBeGreaterThan(-38);
    w.input.y = 0;
    w.input.lift = 1;
    run(w, 5);
    w.input.y = 1;
    w.input.lift = 0;
    run(w, 8);
    expect(w.drone.z).toBeLessThan(-60);
    w.input.lift = -1;
    run(w, 60);
    // 基地から離れすぎず、地面にもぐらない
    expect(Math.hypot(w.drone.x, w.drone.z)).toBeLessThanOrEqual(520.01);
    expect(w.drone.up).toBe(3);
  });

  it('重さのない通路では、手を離しても流れ、壁の外へは出ない', () => {
    const w = new Walk();
    w.site = 'departure';
    w.place(0, -3, Math.PI, true);
    w.input.y = 1;
    run(w, 1);
    w.input.y = 0;
    const from = w.z;
    run(w, 1);
    expect(w.z).toBeGreaterThan(from + 0.4);
    w.pitch = 0.8;
    w.yaw = 2;
    w.input.y = 1;
    for (let i = 0; i < 1200; i++) {
      w.step(1 / 60);
      expect(Math.max(Math.abs(w.x), Math.abs(w.y))).toBeLessThanOrEqual(0.82);
      expect(w.z).toBeLessThanOrEqual(2.9);
    }
  });

  it('船の外を飛んでも、船体にはめり込まない', () => {
    const w = new Walk();
    w.site = 'eva';
    w.clear = (x, y, z) => Math.hypot(x, y, z) - 10;
    w.place(0.5, 40, 0);
    w.input.y = 1;
    for (let i = 0; i < 900; i++) {
      w.step(1 / 60);
      expect(Math.hypot(w.x, w.y, w.z)).toBeGreaterThan(9.7);
    }
    // 表面に沿って、向こう側へ抜けていく
    expect(w.z).toBeLessThan(0);
  });
});
