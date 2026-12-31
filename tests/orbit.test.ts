import { describe, expect, it } from 'vitest';
import { AU_KM, DAY_S, EARTH, MARS, MU_SUN } from '../src/orbit/constants';
import { propagate } from '../src/orbit/lambert';
import {
  DAYS, FIGURES, TRANSIT_DAYS, crewPosition, dateFromJd, departureDeltaV, entrySpeed,
  inbound, jdAt, jdFromDate, outbound, solveTransfer, telemetry,
} from '../src/orbit/mission';
import { planetPosition, planetState } from '../src/orbit/planets';
import { len, sub } from '../src/orbit/vec';

const iso = (jd: number) => dateFromJd(jd).toISOString().slice(0, 10);

/** 計画書と同じ評価: 両端の余剰速度の二乗和が最小になる出発日 */
function bestDeparture(from: 'earth' | 'mars', to: 'earth' | 'mars', start: string, end: string): number {
  let best = 0;
  let cost = Infinity;
  for (let jd = jdFromDate(start); jd <= jdFromDate(end); jd++) {
    const t = solveTransfer(from, to, jd, TRANSIT_DAYS);
    const c = t.vInfDepart ** 2 + t.vInfArrive ** 2;
    if (c < cost) [best, cost] = [jd, c];
  }
  return best;
}

describe('計画書 第2章の再現', () => {
  it.each([
    [2033, '2033-04-16', 3.59, 5.95],
    [2035, '2035-06-26', 3.64, 5.6],
    [2037, '2037-08-28', 3.96, 5.84],
  ])('%i年の出発日と速度', (year, date, dv, entry) => {
    const jd = bestDeparture('earth', 'mars', `${year}-02-01`, `${year}-11-30`);
    expect(Math.abs(jd - jdFromDate(date))).toBeLessThanOrEqual(1);
    const t = solveTransfer('earth', 'mars', jd, TRANSIT_DAYS);
    expect(Math.abs(departureDeltaV(t.vInfDepart, EARTH, 400) - dv)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(entrySpeed(t.vInfArrive, MARS, 125) - entry)).toBeLessThanOrEqual(0.05);
  });

  it('火星の出発日', () => {
    const jd = bestDeparture('mars', 'earth', '2037-04-01', '2037-11-30');
    expect(Math.abs(jd - jdFromDate('2037-07-18'))).toBeLessThanOrEqual(1);
  });

  it('日付と経過日数', () => {
    expect(iso(jdAt(DAYS.arriveMars))).toBe('2036-01-12');
    expect(iso(jdAt(DAYS.conjunction))).toBe('2036-09-11');
    expect(iso(jdAt(DAYS.departMars))).toBe('2037-07-18');
    expect(iso(jdAt(DAYS.arriveEarth))).toBe('2038-02-03');
  });

  it('帰還時の突入速度は約11.6 km/s', () => expect(Math.abs(FIGURES.earthEntry - 11.6)).toBeLessThanOrEqual(0.05));

  it('最遠時の通信は片道約22分', () => {
    const days = Array.from({ length: 554 }, (_, i) => 200 + i);
    const far = days.reduce((a, b) => (telemetry(b).earthKm > telemetry(a).earthKm ? b : a));
    expect(Math.abs(far - DAYS.conjunction)).toBeLessThanOrEqual(1);
    expect(telemetry(far).lightSeconds / 60).toBeCloseTo(22, 0);
  });
});

describe('軌道計算', () => {
  it('地球は太陽から約1天文単位', () => {
    for (let d = 0; d < 366; d += 30) {
      const r = len(planetPosition('earth', jdAt(d))) / AU_KM;
      expect(r).toBeGreaterThan(0.982);
      expect(r).toBeLessThan(1.018);
    }
  });

  it('飛行経路は両端で惑星に一致する', () => {
    const end = propagate(outbound.start, TRANSIT_DAYS * DAY_S, MU_SUN).r;
    expect(len(sub(end, planetPosition('mars', jdAt(200))))).toBeLessThan(10);
    const back = propagate(inbound.start, TRANSIT_DAYS * DAY_S, MU_SUN).r;
    expect(len(sub(back, planetPosition('earth', jdAt(953))))).toBeLessThan(10);
  });

  it('船の位置は節目で途切れない', () => {
    for (const d of [0, 200, 753, 953]) {
      expect(len(sub(crewPosition(d - 1e-4), crewPosition(d + 1e-4)))).toBeLessThan(2000);
    }
  });

  it('速度は位置の微分に一致する', () => {
    const jd = jdAt(100);
    const h = 1e-2;
    const num = sub(planetPosition('mars', jd + h), planetPosition('mars', jd - h)).map((x) => x / (2 * h * DAY_S));
    const v = planetState('mars', jd).v;
    v.forEach((c, i) => expect(Math.abs(c - num[i]!)).toBeLessThan(1e-3));
  });
});
