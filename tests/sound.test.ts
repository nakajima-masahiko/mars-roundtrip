import { describe, expect, it } from 'vitest';
import { harmony, levels } from '../src/core/sound';
import { DURATION } from '../src/core/tour';

describe('音', () => {
  it('どの時刻でも、強さは0から1に収まる', () => {
    for (let t = 0; t <= DURATION; t += 0.5) for (const v of Object.values(levels(t))) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it('噴射と突入の場面で低い響きが出て、静かな場面では消える', () => {
    expect(levels(410).rumble).toBeGreaterThan(0.9);
    expect(levels(250).rumble).toBeGreaterThan(0.9);
    expect(levels(30).rumble).toBe(0);
    expect(levels(530).sea).toBeGreaterThan(0.9);
  });
  it('和音は、どの時刻でも5つの音からなる', () => {
    for (let t = 0; t <= DURATION; t += 1) expect(harmony(t).chord).toHaveLength(5);
  });
});
