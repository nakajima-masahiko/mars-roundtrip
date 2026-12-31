import * as THREE from 'three/webgpu';

/** 大気の光学的な性質。長さは km、係数は 1/km */
export interface AtmosphereSpec {
  radius: number;
  top: number;
  /** 夜の側の高い空が、かすかに光る層の高さ（km） */
  airglow?: number;
  rayleigh: [number, number, number];
  rayleighHeight: number;
  mieScatter: [number, number, number];
  mieExtinct: [number, number, number];
  mieHeight: number;
  mieG: number;
  /** オゾン層の吸収（高さ25 kmを中心とする三角形の分布） */
  ozone: [number, number, number];
}

export const EARTH_ATMOSPHERE: AtmosphereSpec = {
  radius: 6371,
  top: 90,
  airglow: 94,
  rayleigh: [5.802e-3, 13.558e-3, 33.1e-3],
  rayleighHeight: 8,
  mieScatter: [3.0e-3, 3.0e-3, 3.0e-3],
  mieExtinct: [3.4e-3, 3.4e-3, 3.4e-3],
  mieHeight: 1.2,
  mieG: 0.8,
  ozone: [0.65e-3, 1.881e-3, 0.085e-3],
};

export const MARS_ATMOSPHERE: AtmosphereSpec = {
  radius: 3389.5,
  top: 80,
  rayleigh: [0.05e-3, 0.12e-3, 0.29e-3],
  rayleighHeight: 11,
  mieScatter: [12.5e-3, 9.6e-3, 7.6e-3],
  mieExtinct: [13.2e-3, 11.0e-3, 10.6e-3],
  mieHeight: 10,
  mieG: 0.62,
  ozone: [0, 0, 0],
};

export const LUT_W = 128;
export const LUT_H = 32;

/**
 * ある高さから、ある天頂角の方向にある太陽の光が届く割合（RGB）を表にする。
 * 横軸は sign(mu)*sqrt(|mu|)、縦軸は sqrt(高さ/上端)。
 */
export function transmittanceLUT(s: AtmosphereSpec): THREE.DataTexture {
  const data = new Uint16Array(LUT_W * LUT_H * 4);
  const half = THREE.DataUtils.toHalfFloat;
  const top = s.radius + s.top;
  for (let j = 0; j < LUT_H; j++) {
    const v = j / (LUT_H - 1);
    const r = s.radius + Math.max(0.01, v * v * s.top);
    for (let i = 0; i < LUT_W; i++) {
      const x = (i / (LUT_W - 1)) * 2 - 1;
      const mu = Math.sign(x) * x * x;
      const b = r * mu;
      const near = r * r * (1 - mu * mu); // 最接近距離の二乗
      const L = -b + Math.sqrt(Math.max(0, b * b - r * r + top * top));
      let dr = 0, dm = 0, dz = 0;
      const N = 80;
      for (let k = 0; k < N; k++) {
        const t = ((k + 0.5) / N) * L;
        const h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - s.radius);
        dr += Math.exp(-h / s.rayleighHeight);
        dm += Math.exp(-h / s.mieHeight);
        dz += Math.max(0, 1 - Math.abs(h - 25) / 15);
      }
      const dt = L / N;
      // 地面に隠れる方向は影にする。太陽の視直径ぶんだけ境目をぼかす
      let vis = 1;
      if (mu < 0) {
        const clear = (Math.sqrt(near) - s.radius) / (s.radius * 0.0045);
        vis = Math.min(1, Math.max(0, clear + 1));
        vis = vis * vis * (3 - 2 * vis);
      }
      const o = (j * LUT_W + i) * 4;
      for (let c = 0; c < 3; c++) {
        const tau = (s.rayleigh[c]! * dr + s.mieExtinct[c]! * dm + s.ozone[c]! * dz) * dt;
        data[o + c] = half(Math.exp(-tau) * vis);
      }
      data[o + 3] = half(1);
    }
  }
  const tex = new THREE.DataTexture(data, LUT_W, LUT_H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
