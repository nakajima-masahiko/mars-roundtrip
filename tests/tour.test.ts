import { describe, expect, it } from 'vitest';
import { CAPTIONS, CHAPTERS, DURATION, locate, missionDay } from '../src/core/tour';
import { formatDelay, formatKm } from '../src/ui/format';

describe('ツアーの構成', () => {
  it('8場面、合計540秒', () => {
    expect(CHAPTERS).toHaveLength(8);
    expect(DURATION).toBe(540);
  });

  it('経過日数は後戻りせず、0日目に始まり953日目に終わる', () => {
    let prev = -Infinity;
    for (let t = 0; t <= DURATION; t += 0.25) {
      const d = missionDay(locate(t));
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    expect(missionDay(locate(0))).toBe(0);
    expect(prev).toBe(953);
  });

  it('字幕は場面の中に収まり、重ならず、読める長さで出る', () => {
    for (const ch of CHAPTERS) {
      const list = CAPTIONS.filter((c) => c.scene === ch.id);
      expect(list.length).toBeGreaterThan(0);
      list.forEach((c, i) => {
        expect(c.to).toBeLessThanOrEqual(ch.duration);
        if (i) expect(c.from).toBeGreaterThanOrEqual(list[i - 1]!.to);
        // 1秒あたり8文字まで
        expect(c.text.length / (c.to - c.from)).toBeLessThanOrEqual(8);
      });
    }
  });
});

describe('表示の書式', () => {
  it('距離', () => {
    expect(formatKm(400)).toBe('400 km');
    expect(formatKm(384_400)).toBe('38.4万 km');
    expect(formatKm(5_500_000)).toBe('550万 km');
    expect(formatKm(396_000_000)).toBe('3.96億 km');
  });
  it('通信の遅れ', () => {
    expect(formatDelay(0.4)).toBe('1秒未満');
    expect(formatDelay(1325)).toBe('22分05秒');
  });
});
