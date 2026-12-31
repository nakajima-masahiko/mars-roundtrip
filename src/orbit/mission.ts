/** ミッション日程と、任意の経過日数での船と惑星の位置（描画から独立） */
import { DAY_S, EARTH, LIGHT_KM_S, MARS, MU_SUN } from './constants';
import { lambert, propagate } from './lambert';
import { planetPosition, planetState, type State } from './planets';
import { len, sub, type V3 } from './vec';

export const jdFromDate = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000 + 2_440_587.5;
export const dateFromJd = (jd: number): Date => new Date((jd - 2_440_587.5) * 86_400_000);

export const DEPARTURE_JD = jdFromDate('2035-06-26');

/** 経過日数 */
export const DAYS = {
  departEarth: 0,
  arriveMars: 200,
  conjunction: 443,
  departMars: 753,
  arriveEarth: 953,
} as const;

export const TRANSIT_DAYS = 200;

export const jdAt = (day: number): number => DEPARTURE_JD + day;

export interface Transfer {
  departJd: number;
  start: State;
  vInfDepart: number;
  vInfArrive: number;
}

export function solveTransfer(from: 'earth' | 'mars', to: 'earth' | 'mars', departJd: number, days: number): Transfer {
  const a = planetState(from, departJd);
  const b = planetState(to, departJd + days);
  const { v1, v2 } = lambert(a.r, b.r, days * DAY_S, MU_SUN);
  return {
    departJd,
    start: { r: a.r, v: v1 },
    vInfDepart: len(sub(v1, a.v)),
    vInfArrive: len(sub(v2, b.v)),
  };
}

export const outbound = solveTransfer('earth', 'mars', jdAt(DAYS.departEarth), TRANSIT_DAYS);
export const inbound = solveTransfer('mars', 'earth', jdAt(DAYS.departMars), TRANSIT_DAYS);

/** 円軌道からの離脱に必要な加速量 */
export function departureDeltaV(vInf: number, body: { mu: number; radius: number }, altitude: number): number {
  const r = body.radius + altitude;
  return Math.sqrt(vInf ** 2 + (2 * body.mu) / r) - Math.sqrt(body.mu / r);
}

export function entrySpeed(vInf: number, body: { mu: number; radius: number }, altitude: number): number {
  return Math.sqrt(vInf ** 2 + (2 * body.mu) / (body.radius + altitude));
}

export const FIGURES = {
  earthDepartureDv: departureDeltaV(outbound.vInfDepart, EARTH, 400),
  marsEntry: entrySpeed(outbound.vInfArrive, MARS, 125),
  earthEntry: entrySpeed(inbound.vInfArrive, EARTH, 120),
};

/** 太陽中心の往還船（乗員）の位置 */
export function crewPosition(day: number): V3 {
  if (day <= DAYS.departEarth) return planetPosition('earth', jdAt(day));
  if (day < DAYS.arriveMars) return propagate(outbound.start, day * DAY_S, MU_SUN).r;
  if (day <= DAYS.departMars) return planetPosition('mars', jdAt(day));
  if (day < DAYS.arriveEarth) return propagate(inbound.start, (day - DAYS.departMars) * DAY_S, MU_SUN).r;
  return planetPosition('earth', jdAt(day));
}

export interface Telemetry {
  day: number;
  date: Date;
  earthKm: number;
  marsKm: number;
  sunKm: number;
  /** 地球との片道通信時間（秒） */
  lightSeconds: number;
}

export function telemetry(day: number): Telemetry {
  const jd = jdAt(day);
  const p = crewPosition(day);
  const earthKm = len(sub(p, planetPosition('earth', jd)));
  return {
    day,
    date: dateFromJd(jd),
    earthKm,
    marsKm: len(sub(p, planetPosition('mars', jd))),
    sunKm: len(p),
    lightSeconds: earthKm / LIGHT_KM_S,
  };
}
