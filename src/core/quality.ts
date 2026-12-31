export type QualityLevel = 'low' | 'medium' | 'high';

export interface Quality {
  level: QualityLevel;
  /** デバイスの画素密度に対する上限 */
  maxPixelRatio: number;
  /** 描き始めの画素の倍率。余裕があれば上限まで上げる */
  startPixelRatio: number;
  samples: number;
  smallTextures: boolean;
  anisotropy: number;
  /** 大気の積分の段数 */
  atmosphereSteps: number;
  shadowSize: number;
  bloom: boolean;
  /** 粒子や岩の数の倍率 */
  density: number;
}

const LEVELS: Record<QualityLevel, Quality> = {
  low: { level: 'low', maxPixelRatio: 1, startPixelRatio: 1, samples: 0, smallTextures: true, anisotropy: 2, atmosphereSteps: 8, shadowSize: 1024, bloom: true, density: 0.35 },
  medium: { level: 'medium', maxPixelRatio: 2, startPixelRatio: 1.5, samples: 4, smallTextures: true, anisotropy: 4, atmosphereSteps: 10, shadowSize: 1024, bloom: true, density: 0.6 },
  high: { level: 'high', maxPixelRatio: 2, startPixelRatio: 2, samples: 4, smallTextures: false, anisotropy: 8, atmosphereSteps: 14, shadowSize: 2048, bloom: true, density: 1 },
};

export const isMobile = (): boolean =>
  /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

export function pickQuality(override: string | null): Quality {
  if (override === 'low' || override === 'medium' || override === 'high') return { ...LEVELS[override] };
  return { ...LEVELS[isMobile() ? 'medium' : 'high'] };
}
