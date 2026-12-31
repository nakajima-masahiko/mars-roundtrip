import * as THREE from 'three/webgpu';
import { Fn, cameraPosition, float, mix, mx_noise_float, normalize, positionGeometry, positionLocal, positionWorld, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** 波の成分: 方向、波長、振幅（m） */
const WAVES = [
  [1.0, 0.25, 46, 0.52], [0.72, -0.6, 27, 0.27], [0.2, 1.0, 15.5, 0.13], [-0.5, 0.85, 9.1, 0.075], [0.9, 0.7, 5.3, 0.04],
].map(([x, z, l, a]) => {
  const n = Math.hypot(x!, z!);
  const k = (2 * Math.PI) / l!;
  return { x: (x! / n) * k, z: (z! / n) * k, w: Math.sqrt(9.81 * k), a: a! };
});

export function waveHeight(x: number, z: number, t: number): number {
  return WAVES.reduce((s, w) => s + w.a * Math.sin(w.x * x + w.z * z - w.w * t), 0);
}

export function waveNormal(x: number, z: number, t: number): THREE.Vector3 {
  let sx = 0, sz = 0;
  for (const w of WAVES) {
    const c = w.a * Math.cos(w.x * x + w.z * z - w.w * t);
    sx += w.x * c;
    sz += w.z * c;
  }
  return new THREE.Vector3(-sx, 1, -sz).normalize();
}

/** 地球の朝の海と空 */
export class EarthSea {
  readonly group = new THREE.Group();
  readonly time: N = uniform(0);
  readonly sunDir: N = uniform(new THREE.Vector3(0, 0.12, 1));
  /** 太陽の高さで決まる色。0で日の出、1で昼 */
  readonly day: N = uniform(0.3);
  /** 泡の濃さと半径（m） */
  readonly foam: N = uniform(0);
  readonly foamRadius: N = uniform(1);
  /** 小舟の位置 (x, z) と進む向き (x, z)、航跡の濃さ */
  readonly boat: N = uniform(new THREE.Vector4(0, 0, 0, 1));
  readonly wake: N = uniform(0);
  /** 1で、夜明け前の暗さになる */
  readonly night: N = uniform(0);
  /** 夜空を横切る光。頭の方角と明るさ、尾が伸びる向き（頭の方角と直交）と長さ */
  readonly meteor: N = uniform(new THREE.Vector4(0, 1, 0, 0));
  readonly tail: N = uniform(new THREE.Vector4(1, 0, 0, 0.5));
  private readonly dome: THREE.Mesh;
  private readonly sea: THREE.Mesh;

  constructor(quality: 'low' | 'medium' | 'high') {
    /** 帰ってくるカプセルの光と、空に残る尾 */
    const streak = (d: N): N => {
      const rel: N = d.sub(this.meteor.xyz).toVar();
      const along: N = rel.dot(this.tail.xyz).toVar();
      const across: N = d.dot(this.meteor.xyz.cross(this.tail.xyz)).abs();
      const u: N = along.div(this.tail.w).clamp(0, 1);
      const width: N = mix(float(0.0026), float(0.0075), u.pow(0.6));
      const body: N = across.div(width).pow(1.5).negate().exp().mul(smoothstep(-0.004, 0.004, along)).mul(u.oneMinus().pow(1.25));
      const head: N = rel.length().toVar();
      const front: N = smoothstep(0.7, 0.4, d.dot(this.meteor.xyz).oneMinus());
      const c: N = mix(vec3(5, 3.4, 2.2), vec3(1.6, 0.5, 0.16), smoothstep(0, 0.5, u)).mul(body)
        .add(vec3(14, 11, 8).mul(head.div(0.0045).pow(1.6).negate().exp()))
        .add(vec3(0.45, 0.3, 0.2).mul(head.div(0.032).negate().exp()));
      return c.mul(front).mul(this.meteor.w);
    };
    /** 夜明け前の色へ寄せる。東の地平だけ、うすく明るい */
    const dusk = (c: N): N => mix(c, c.mul(0.05).add(vec3(0.0022, 0.0045, 0.0115)), this.night);
    const sky = (d: N): N => {
      const up: N = d.y.max(0);
      const k: N = d.dot(this.sunDir).clamp(-1, 1);
      const side: N = vec2(d.x, d.z).normalize().dot(vec2(this.sunDir.x, this.sunDir.z).normalize()).mul(0.5).add(0.5);
      const zen: N = mix(vec3(0.035, 0.085, 0.24), vec3(0.09, 0.22, 0.58), this.day);
      const hor: N = mix(mix(vec3(0.2, 0.21, 0.32), vec3(1.0, 0.47, 0.2), side.pow(3)), vec3(0.5, 0.64, 0.82), this.day);
      const c: N = mix(hor, zen, smoothstep(0, 0.62, up.pow(0.62))).toVar();
      const ang: N = k.acos();
      c.addAssign(vec3(1, 0.62, 0.32).mul(ang.div(0.42).pow(1.4).negate().exp()).mul(0.5));
      c.addAssign(vec3(1, 0.8, 0.55).mul(ang.div(0.09).pow(1.3).negate().exp()).mul(0.8));
      return c;
    };
    const mat = new THREE.NodeMaterial();
    mat.side = THREE.BackSide;
    mat.depthWrite = false;
    mat.colorNode = Fn(() => {
      const d: N = (normalize(positionLocal) as N).toVar();
      const c: N = sky(d).toVar();
      const k: N = d.dot(this.sunDir);
      // 高い空の雲。太陽の側ほど明るく染まる
      const p: N = d.xz.div(d.y.max(0.02).add(0.09)).mul(1.15).add(this.time.mul(0.004));
      const warp: N = mx_noise_float(vec3(p.mul(0.8), 3)).mul(0.6);
      const f: N = mx_noise_float(vec3(p.mul(1.4).add(warp), 0)).mul(0.55)
        .add(mx_noise_float(vec3(p.mul(3.3).add(warp), 1)).mul(0.3))
        .add(mx_noise_float(vec3(p.mul(7.9), 2)).mul(0.16)).toVar();
      const cover: N = smoothstep(0.0, 0.42, f).mul(smoothstep(0.015, 0.16, d.y)).mul(0.82);
      const warm: N = mix(vec3(0.95, 0.52, 0.34), vec3(1.02, 1.0, 0.98), this.day);
      const lit: N = warm.mul(smoothstep(-0.4, 1, k).mul(0.75).add(0.3)).mul(f.mul(-0.5).add(1.05));
      c.assign(mix(c, lit, cover.mul(this.night.mul(0.55).oneMinus())));
      c.addAssign(vec3(1, 0.86, 0.66).mul(smoothstep(0.99994, 0.99998, k)).mul(60).mul(cover.oneMinus()).mul(this.night.oneMinus()));
      return vec4(dusk(c).add(streak(d).mul(cover.mul(0.5).oneMinus())), 1);
    })();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(40_000, 48, 32), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -5;

    // 手前が細かい円形の格子
    const rings = quality === 'high' ? 200 : 130, sectors = quality === 'high' ? 256 : 176;
    const pos = new Float32Array((rings + 1) * sectors * 3);
    for (let i = 0; i <= rings; i++) {
      const r = i === 0 ? 0 : 1.2 * Math.pow(30_000 / 1.2, (i - 1) / (rings - 1));
      for (let j = 0; j < sectors; j++) {
        const a = ((j + (i % 2) * 0.5) / sectors) * Math.PI * 2;
        pos.set([Math.cos(a) * r, 0, Math.sin(a) * r], (i * sectors + j) * 3);
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < rings; i++) for (let j = 0; j < sectors; j++) {
      const a = i * sectors + j, b = i * sectors + ((j + 1) % sectors), c = a + sectors, d = b + sectors;
      if (i % 2) idx.push(a, b, d, a, d, c);
      else idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);

    const water = new THREE.NodeMaterial();
    const flat: N = varying((positionGeometry as N).xz, 'vSea');
    water.positionNode = Fn(() => {
      const p: N = (positionGeometry as N).toVar();
      const damp: N = smoothstep(1400, 160, p.xz.length());
      const h: N = float(0).toVar();
      for (const w of WAVES) h.addAssign(p.x.mul(w.x).add(p.z.mul(w.z)).sub(this.time.mul(w.w)).sin().mul(w.a));
      p.y.assign(h.mul(damp));
      return p;
    })();
    water.colorNode = Fn(() => {
      const v: N = (positionWorld as N).sub(cameraPosition).toVar();
      const dist: N = v.length().toVar();
      const vd: N = v.div(dist);
      const sx: N = float(0).toVar(), sz: N = float(0).toVar();
      for (const w of WAVES) {
        // 遠くでは規則正しい縞に見えるので、短い波から順に消す
        const len = (2 * Math.PI) / Math.hypot(w.x, w.z);
        const c: N = flat.x.mul(w.x).add(flat.y.mul(w.z)).sub(this.time.mul(w.w)).cos().mul(w.a).mul(smoothstep(len * 8, len * 2.5, dist));
        sx.addAssign(c.mul(w.x));
        sz.addAssign(c.mul(w.z));
      }
      // 細かなさざ波
      const T: N = this.time;
      const near: N = smoothstep(420, 8, dist).toVar();
      const q1: N = vec3(flat.mul(0.85).add(vec2(T.mul(0.7), T.mul(0.25))), T.mul(0.6));
      const q2: N = vec3(flat.mul(2.7).sub(vec2(T.mul(0.5), T.mul(-0.8))), T.mul(0.9));
      sx.addAssign(mx_noise_float(q1).mul(0.16).add(mx_noise_float(q2).mul(0.11)).mul(near.mul(0.85).add(0.15)));
      sz.addAssign(mx_noise_float(q1.add(17)).mul(0.16).add(mx_noise_float(q2.add(31)).mul(0.11)).mul(near.mul(0.85).add(0.15)));
      const q3: N = vec3(flat.mul(8.3).add(vec2(T.mul(0.9), T.mul(0.6))), T.mul(1.6));
      const close: N = smoothstep(70, 4, dist);
      sx.addAssign(mx_noise_float(q3).mul(0.13).mul(close));
      sz.addAssign(mx_noise_float(q3.add(43)).mul(0.13).mul(close));
      // 遠くの海面は、大きさの違う不規則なうねりで描く
      const wide: N = smoothstep(90, 420, dist);
      const w1: N = vec3(flat.mul(vec2(0.021, 0.034)).add(T.mul(0.05)), T.mul(0.12));
      const w2: N = vec3(flat.mul(vec2(0.074, 0.105)).sub(T.mul(0.09)), T.mul(0.2));
      const w3: N = vec3(flat.mul(0.0032), 4);
      const calm: N = mx_noise_float(w3).mul(0.7).add(1);
      sx.addAssign(mx_noise_float(w1).mul(0.09).add(mx_noise_float(w2).mul(0.11)).mul(calm).mul(wide));
      sz.addAssign(mx_noise_float(w1.add(9)).mul(0.09).add(mx_noise_float(w2.add(7)).mul(0.11)).mul(calm).mul(wide));
      const fade: N = smoothstep(9000, 200, dist).mul(0.85).add(0.15);
      const n: N = vec3(sx.negate().mul(fade), 1, sz.negate().mul(fade)).normalize().toVar();
      const refl: N = vd.sub(n.mul(vd.dot(n).mul(2))).toVar();
      refl.y.assign(refl.y.abs().max(0.01));
      const F: N = float(0.02).add(float(0.98).mul(vd.negate().dot(n).clamp(0, 1).oneMinus().pow(5)));
      const deep: N = mix(vec3(0.006, 0.028, 0.045), vec3(0.01, 0.06, 0.09), this.day);
      // 波頭の明るさ。遠くでは規則正しい点に見えるので消し、近くもむらをつける
      const crest: N = smoothstep(0.15, 0.9, (positionWorld as N).y).mul(smoothstep(190, 40, dist)).mul(mx_noise_float(vec3(flat.mul(0.045), 6)).mul(0.9).add(0.75).max(0));
      const body: N = deep.add(vec3(0.02, 0.1, 0.1).mul(crest).mul(this.day.add(0.35)));
      const mirror: N = refl.normalize().toVar();
      const c: N = mix(body, sky(mirror), F).toVar();
      const h: N = this.sunDir.sub(vd).normalize();
      const spec: N = n.dot(h).max(0).pow(mix(float(900), float(160), smoothstep(100, 4000, dist)));
      c.addAssign(vec3(1, 0.7, 0.42).mul(spec).mul(7).mul(F.add(0.12)).mul(this.night.oneMinus()));
      // 着水でできた白い泡の輪
      const fr: N = flat.length();
      const fn: N = mx_noise_float(vec3(flat.mul(0.9), 5)).add(mx_noise_float(vec3(flat.mul(3.1), 8)).mul(0.6));
      const ring: N = smoothstep(this.foamRadius, this.foamRadius.mul(0.55), fr.add(fn.mul(1.6))).mul(smoothstep(-0.35, 0.5, fn));
      c.assign(mix(c, mix(vec3(0.5, 0.44, 0.45), vec3(0.8, 0.8, 0.82), this.day), ring.mul(this.foam).clamp(0, 0.9)));
      // 小舟の航跡。船の後ろへ広がりながら薄れる
      const rel: N = flat.sub(this.boat.xy);
      const back: N = rel.dot(this.boat.zw).negate().toVar();
      const across: N = rel.x.mul(this.boat.w).sub(rel.y.mul(this.boat.z)).abs();
      const half: N = back.max(0).mul(0.13).add(0.9);
      const trail: N = smoothstep(half.mul(1.35), half.mul(0.55), across.add(fn.mul(0.5))).mul(smoothstep(-3.4, -1.5, back)).mul(back.max(0).div(-26).exp()).mul(smoothstep(-0.5, 0.35, fn));
      c.assign(mix(c, mix(vec3(0.5, 0.44, 0.45), vec3(0.8, 0.8, 0.82), this.day), trail.mul(this.wake).clamp(0, 0.85)));
      // 水平線を空になじませる
      const rim: N = vec3(vd.x, 0.004, vd.z).normalize();
      const haze: N = smoothstep(4000, 26000, dist).mul(0.85);
      // 光の筋は、波に揺れて縦に伸びた反射になる
      const glint: N = this.meteor.xyz.sub(vd).normalize();
      const shine: N = n.dot(glint).max(0).pow(mix(float(420), float(90), smoothstep(60, 3000, dist))).mul(this.meteor.w).mul(this.night);
      return vec4(dusk(mix(c, sky(rim), haze as N) as N).add(vec3(1, 0.66, 0.4).mul(shine).mul(F.mul(2).add(0.08))), 1);
    })();
    this.sea = new THREE.Mesh(geo, water);
    this.sea.frustumCulled = false;
    this.group.add(this.dome, this.sea);
  }

  follow(camera: THREE.Camera): void {
    this.dome.position.copy(camera.position);
    this.dome.updateMatrixWorld();
  }
}
