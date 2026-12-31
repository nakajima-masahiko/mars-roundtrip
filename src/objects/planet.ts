import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { breathe, rng } from '../core/math';
import {
  Fn, If, Loop, bool, cameraPosition, dFdx, dFdy, float, min, mix, mx_noise_float, mx_noise_vec3, normalGeometry, normalLocal, positionGeometry, positionLocal, positionWorld,
  select, smoothstep, texture, transformNormalToView, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { craterMap } from './terrain';
import { EARTH_ATMOSPHERE, LUT_H, LUT_W, MARS_ATMOSPHERE, transmittanceLUT, type AtmosphereSpec } from './atmosphere';

/* TSL の型定義は演算の組み合わせに追いつかないため、シェーダーの内部では any を使う */
/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const PI = Math.PI;

export interface PlanetOptions {
  spec: AtmosphereSpec;
  steps: number;
  /** 地表の色を返す。引数はすべて惑星に固定した座標系の値 */
  surface: (s: SurfaceInput) => N;
}

export interface SurfaceInput {
  /** 地表の点（単位球） */
  p: N;
  uv: N;
  dx: N;
  dy: N;
  sun: N;
  view: N;
  /** 太陽光の色と強さ（大気を通った後） */
  sunLight: N;
  sunAt: (heightKm: N, mu: N) => N;
  skyLight: N;
  /** 地表からカメラまでに光が通り抜ける割合 */
  through: N;
  /** カメラから地表までの距離（惑星半径を1とする） */
  dist: N;
  /** 立体地形から来る法線。ないときは球の法線を使う */
  normal?: N;
}

/**
 * 大気つきの惑星。大気の上端を包む球を1つだけ描き、地表も大気も光線との交差で求める。
 * 分割した球を使わないので、低い軌道から見ても地平線がなめらかになる。
 */
export class Planet {
  readonly mesh: THREE.Mesh;
  readonly sunDirection = new THREE.Vector3(1, 0, 0);
  readonly sunIntensity = uniform(3.4);
  readonly time = uniform(0);
  /** 夜の雲で光る雷の強さ。動きを減らす設定では 0 にする */
  readonly lightning: N = uniform(1);
  private readonly camLocal = uniform(new THREE.Vector3());
  private readonly sunLocal = uniform(new THREE.Vector3(1, 0, 0));
  private readonly inv = uniform(new THREE.Matrix4());
  private readonly tmp = new THREE.Matrix4();

  /** ある高さ（km）と太陽の天頂角の余弦から、届く光の割合を引く */
  private readonly sunAt: (h: N, mu: N) => N;
  private readonly spec: AtmosphereSpec;
  private readonly steps: number;
  private readonly surface: PlanetOptions['surface'];

  constructor(opt: PlanetOptions) {
    const { spec } = opt;
    this.spec = spec;
    this.steps = opt.steps;
    this.surface = opt.surface;
    const lut = transmittanceLUT(spec);
    const kmR = spec.radius;
    const top = 1 + spec.top / kmR;

    this.sunAt = (h: N, mu: N): N => {
      const x = mu.sign().mul(mu.abs().sqrt()).mul(0.5).add(0.5);
      const y = h.div(spec.top).clamp(0, 1).sqrt();
      const uv = vec2(
        x.mul((LUT_W - 1) / LUT_W).add(0.5 / LUT_W),
        y.mul((LUT_H - 1) / LUT_H).add(0.5 / LUT_H),
      );
      return (texture(lut, uv) as N).level(0).rgb;
    };

    const mat = new THREE.NodeMaterial();
    mat.side = THREE.BackSide;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.OneFactor;
    mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;

    const shade = Fn(() => {
      const ro = this.camLocal.toVar();
      const world: N = positionWorld.sub(cameraPosition);
      const rd: N = this.inv.mul(vec4(world, 0)).xyz.normalize().toVar();
      const sun: N = this.sunLocal;

      const b = ro.dot(rd).toVar();
      const cc = ro.dot(ro).toVar();
      // 大気の上端との交差
      const dTop = b.mul(b).sub(cc).add(top * top).max(0).sqrt().toVar();
      const t0 = b.negate().sub(dTop).max(0).toVar();
      const t1 = b.negate().add(dTop).max(0).toVar();
      // 地表との交差
      const perp = ro.sub(rd.mul(b)).toVar();
      const disc = float(1).sub(perp.dot(perp)).toVar();
      const tg = b.negate().sub(disc.max(0).sqrt()).toVar();
      const hit = disc.greaterThan(0).and(tg.greaterThan(0)).toVar();

      // 微分は分岐の外で求める
      const q = ro.add(rd.mul(tg)).normalize().toVar();
      const lon = q.z.negate().atan(q.x).div(2 * PI).toVar();
      const uv = vec2(lon.add(0.5), q.y.clamp(-1, 1).asin().div(PI).add(0.5)).toVar();
      const wrap = (d: N) => d.sub(d.round());
      const lim = 0.02;
      const gx = vec2(wrap(dFdx(uv.x)), dFdx(uv.y)).clamp(-lim, lim).toVar();
      const gy = vec2(wrap(dFdy(uv.x)), dFdy(uv.y)).clamp(-lim, lim).toVar();

      const tEnd = select(hit, tg, t1).toVar();
      const span = tEnd.sub(t0).max(0).toVar();
      const { inscatter, depth } = this.integrate(ro, rd, sun, t0, span, hit);

      const T = depth.negate().exp().toVar();
      const col = inscatter.mul(this.sunIntensity).toVar();
      const alpha = float(1).sub(T.dot(vec3(0.3, 0.5, 0.2))).toVar();

      If(hit, () => {
        col.addAssign(this.shadeGround(q, uv, gx, gy, sun, rd, tg, T).mul(T));
        alpha.assign(1);
      });
      if (spec.airglow) {
        // 大気光。薄い層を真横から見る地平線の上だけ、細い緑の線になる
        const h: N = perp.length().sub(1).mul(kmR).toVar();
        const under: N = float(spec.airglow).sub(h).toVar();
        const line: N = select(under.greaterThan(0), under.div(5).add(1).pow(-0.8), under.div(3.2).exp());
        const dark: N = smoothstep(-0.08, -0.28, perp.normalize().dot(sun));
        const veil: N = smoothstep(-2, 30, h).mul(line).mul(dark).mul(select(b.lessThan(0), float(1), float(0)))
          // カメラが層より低いときは、真横から見る線にならない
          .mul(smoothstep(spec.airglow + 15, spec.airglow + 110, cc.sqrt().sub(1).mul(kmR)));
        col.addAssign(mix(vec3(0.085, 0.05, 0.02), vec3(0.045, 0.105, 0.05), smoothstep(-6, 6, under)).mul(veil));
      }
      return vec4(col, alpha);
    });
    mat.fragmentNode = shade();

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(top * 1.004, 96, 48), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  /** 視線に沿って大気の散乱と減衰を積分する */
  private integrate(ro: N, rd: N, sun: N, t0: N, span: N, hit: N): { inscatter: N; depth: N } {
    const { spec, steps, sunAt } = this;
    const kmR = spec.radius;
    // 大気が濃い場所（最接近点か地表）へ標本を寄せる
    const mu = rd.dot(sun).toVar();
    const phaseR = mu.mul(mu).add(1).mul(3 / (16 * PI));
    const g = spec.mieG;
    const phaseM = float(((1 - g * g) * 3) / (8 * PI * (2 + g * g)))
      .mul(mu.mul(mu).add(1))
      .div(float(1 + g * g).sub(mu.mul(2 * g)).pow(1.5));

    const inscatter = vec3(0).toVar();
    const depth = vec3(0).toVar();
    const bR = vec3(...spec.rayleigh);
    const bMs = vec3(...spec.mieScatter);
    const bMe = vec3(...spec.mieExtinct);
    const bO = vec3(...spec.ozone);

    const remap = (s: N): N => select(
      hit,
      float(1).sub(float(1).sub(s).pow(2)),
      // 中央に寄せる S 字
      s.mul(2).sub(1).mul(s.mul(2).sub(1).abs().mul(0.8).add(0.2)).mul(0.5).add(0.5),
    );
    Loop(steps, ({ i }: N) => {
      const s0 = remap(float(i).div(steps));
      const s1 = remap(float(i).add(1).div(steps));
      const seg = s1.sub(s0).mul(span).mul(kmR).toVar();
      const p = ro.add(rd.mul(t0.add(s0.add(s1).mul(0.5).mul(span)))).toVar();
      const r = p.length().toVar();
      const h = r.sub(1).mul(kmR).max(0).toVar();
      const dR = h.div(-spec.rayleighHeight).exp().toVar();
      const dM = h.div(-spec.mieHeight).exp().toVar();
      const dO = float(1).sub(h.sub(25).abs().div(15)).max(0);
      const ext = bR.mul(dR).add(bMe.mul(dM)).add(bO.mul(dO)).mul(seg).toVar();
      const T = depth.add(ext.mul(0.5)).negate().exp();
      const light = sunAt(h, p.dot(sun).div(r)).toVar();
      const direct = bR.mul(dR).mul(phaseR).add(bMs.mul(dM).mul(phaseM));
      // 多重散乱のおおまかな近似
      const multi = bR.mul(dR).add(bMs.mul(dM)).mul(0.055);
      inscatter.addAssign(T.mul(light).mul(direct.add(multi)).mul(seg));
      depth.addAssign(ext);
    });
    return { inscatter, depth };
  }

  private shadeGround(q: N, uv: N, dx: N, dy: N, sun: N, rd: N, dist: N, through: N, normal?: N): N {
    const { spec, sunAt } = this;
    const muS = q.dot(sun);
    const sunLight = sunAt(float(0.01), muS).mul(this.sunIntensity).toVar();
    const air = spec.rayleigh.map((r, i) => (spec.rayleigh[2] > 1e-3 ? r / spec.rayleigh[2] : 0) + (spec.mieScatter[i]! / spec.mieScatter[0]) * 0.35) as [number, number, number];
    const skyLight = smoothstep(-0.12, 0.5, muS).mul(this.sunIntensity).mul(0.06).mul(vec3(...air));
    return this.surface({
      p: q, uv, dx, dy, sun, view: rd.negate(), sunLight, sunAt: (h, m) => sunAt(h, m).mul(this.sunIntensity), skyLight, dist, through, normal,
    });
  }

  /**
   * 標高データから作った立体地形用の材質。色と大気のかすみを惑星本体とそろえる。
   * 頂点の位置は、惑星の中心を原点、半径を1とする座標で与えること。
   */
  terrainMaterial(origin: THREE.Vector3): THREE.NodeMaterial {
    const mat = new THREE.NodeMaterial();
    const local: N = varying((positionGeometry as N).add(vec3(origin.x, origin.y, origin.z)), 'vTerrain');
    const nrm: N = varying(normalGeometry, 'vTerrainNormal');
    mat.fragmentNode = Fn(() => {
      const ro: N = this.camLocal;
      const d: N = local.sub(ro).toVar();
      const dist: N = d.length().toVar();
      const rd: N = d.div(dist).toVar();
      const q: N = local.normalize().toVar();
      const uv: N = vec2(q.z.negate().atan(q.x).div(2 * PI).add(0.5), q.y.asin().div(PI).add(0.5)).toVar();
      const gx: N = dFdx(uv).toVar(), gy: N = dFdy(uv).toVar();
      const b: N = ro.dot(rd);
      const top = 1 + this.spec.top / this.spec.radius;
      const t0: N = b.negate().sub(b.mul(b).sub(ro.dot(ro)).add(top * top).max(0).sqrt()).max(0).toVar();
      const { inscatter, depth } = this.integrate(ro, rd, this.sunLocal, t0, dist.sub(t0).max(0), bool(true));
      const T: N = depth.negate().exp().toVar();
      const s: N = this.shadeGround(q, uv, gx, gy, this.sunLocal, rd, dist, T, nrm.normalize());
      return vec4(inscatter.mul(this.sunIntensity).add(s.mul(T)), 1);
    })();
    return mat;
  }

  /** 描画の直前に呼ぶ。mesh の位置、向き、大きさを決めた後に使うこと */
  update(camera: THREE.Camera): void {
    this.mesh.updateWorldMatrix(true, false);
    this.tmp.copy(this.mesh.matrixWorld).invert();
    this.inv.value.copy(this.tmp);
    this.camLocal.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.tmp);
    this.sunLocal.value.copy(this.sunDirection).transformDirection(this.tmp);
  }
}

const luma = (c: N): N => c.dot(vec3(0.3, 0.59, 0.11));

/** 接平面の東と北 */
const eastNorth = (p: N): [N, N] => {
  const e = vec3(p.z, 0, p.x.negate()).normalize();
  return [e, p.cross(e)];
};

export function createEarth(day: THREE.Texture, mask: THREE.Texture, steps: number, detail = true): Planet {
  const planet: Planet = new Planet({
    spec: EARTH_ATMOSPHERE,
    steps,
    surface: ({ p, uv, dx, dy, sun, view, sunLight, sunAt, skyLight, dist, through }) => {
      const tex = (t: THREE.Texture, at: N) => (texture(t, at) as N).grad(dx, dy);
      const drift = vec2(planet.time.mul(0.00002), 0);
      const base = tex(day, uv).rgb.toVar();
      const m0 = tex(mask, uv).toVar();
      const water = smoothstep(0.35, 0.65, m0.b).toVar();
      if (detail) {
        // 陸地の細かな濃淡
        const g = mx_noise_float(p.mul(520)).mul(0.5).add(mx_noise_float(p.mul(1700)).mul(0.5));
        base.mulAssign(g.mul(0.42).mul(water.oneMinus()).mul(smoothstep(0.9, 0.12, dist)).add(1));
      }

      // 雲。近くでは解像度の不足を細かなノイズで補う
      const near = smoothstep(0.9, 0.12, dist).toVar();
      const cloudUV = uv.add(drift).toVar();
      const raw = tex(mask, cloudUV).g.toVar();
      const cloud = raw.toVar();
      // 雲の画像そのものを縮めて重ね、縁を崩す。極の近くの引き伸ばされた部分は使わない
      const again = (k: number): N => (texture(mask, vec2(uv.x.mul(k).fract(), uv.y.mul(k).fract().mul(2).sub(1).abs().mul(0.5).add(0.25))) as N).grad(dx.mul(k), dy.mul(k)).g.sub(0.2);
      const n = again(17).add(again(61)).toVar();
      if (detail) n.addAssign(mx_noise_float(p.mul(2600)).mul(0.12));
      cloud.assign(raw.add(n.mul(raw.mul(raw.oneMinus())).mul(2.8).mul(near)).clamp(0, 1));
      if (detail) {
        // 画像では消えている薄い雲
        const bend = mx_noise_float(p.mul(9)).mul(0.5);
        const thin = mx_noise_float(p.mul(vec3(26, 58, 26)).add(bend.mul(6))).mul(0.55).add(n.mul(0.45)).add(mx_noise_float(p.mul(7)).mul(0.45));
        cloud.addAssign(smoothstep(0.12, 0.95, thin).mul(0.42).mul(near.mul(0.6).add(0.4)).mul(cloud.oneMinus()));
      }
      cloud.assign(smoothstep(0.06, 0.95, cloud));

      const [e, north] = eastNorth(p);
      const sunE = sun.dot(e).toVar();
      const sunN = sun.dot(north).toVar();
      const mu = sun.dot(p).toVar();
      // 雲の影と、低い太陽に照らされた雲の立体感
      const lift = min(float(1).div(mu.abs().add(0.12)), 6).mul(0.0011);
      const toSun = vec2(sunE.mul(lift).div(2 * PI).div(p.y.mul(p.y).oneMinus().max(0.05).sqrt()), sunN.mul(lift).div(PI));
      const shadow = tex(mask, cloudUV.add(toSun)).g.toVar();
      const slope = raw.sub(shadow).mul(1.5).add(1).clamp(0.45, 1.5);

      const ocean = vec3(0.004, 0.012, 0.028).add(base.mul(0.13));
      const land = base.mul(1.05).sub(0.004).max(0);
      const albedo = mix(land, ocean, water);
      const lit = sunLight.mul(mu.max(0)).mul(shadow.mul(0.7).oneMinus()).add(skyLight);
      const ground = albedo.mul(lit).div(PI).mul(1.6).toVar();

      // 海面に映る太陽
      const hv = sun.add(view).normalize();
      const nh = p.dot(hv).max(0);
      const a2 = 0.022;
      const D = float(a2).div(nh.mul(nh).mul(a2 - 1).add(1).pow(2).mul(PI));
      const F = float(0.02).add(float(0.98).mul(view.dot(hv).max(0).oneMinus().pow(5)));
      ground.addAssign(sunLight.mul(D).mul(F).mul(0.25).mul(smoothstep(0, 0.08, mu)).mul(water).mul(shadow.oneMinus()).min(6));

      // 夜の街明かり
      const night = smoothstep(0.02, -0.14, mu);
      const urban = m0.r.mul(water.mul(0.8).oneMinus()).toVar();
      const lamp = vec3(1.25, 0.78, 0.4).mul(urban.mul(urban).mul(2.2).add(urban.sub(0.05).max(0).mul(0.14))).toVar();
      if (detail) If(night.mul(urban).greaterThan(0.002), () => {
        // 近くでは、明るい中心街、網の目に伸びる幹線道路、郊外に散らばる町に分ける
        const grain = mx_noise_float(p.mul(5200)).toVar();
        const dust = mx_noise_float(p.mul(9500)).toVar();
        const block = mx_noise_float(p.mul(1150)).toVar();
        const route = smoothstep(0.09, 0, mx_noise_float(p.mul(430)).abs()).toVar();
        const dense = urban.add(block.mul(0.34)).toVar();
        const core = smoothstep(0.42, 0.9, dense).toVar();
        // 暗い場所ほど、強い粒だけが残る
        const town = smoothstep(0.46, 0.86, grain.mul(0.75).add(dust.mul(0.55)).add(dense.mul(0.75)).add(route.mul(0.3))).mul(smoothstep(0.03, 0.2, urban));
        const close = vec3(1.3, 0.62, 0.24).mul(urban.mul(urban).mul(0.24).mul(block.add(0.9)).add(route.mul(urban).mul(0.09)))
          .add(vec3(1.5, 0.92, 0.46).mul(town.mul(1.5)))
          .add(vec3(1.7, 1.35, 0.92).mul(core).mul(dust.mul(1.2).add(0.8).max(0.15)).mul(1.5));
        lamp.assign(mix(lamp, close, smoothstep(0.6, 0.12, dist)));
      });
      else If(night.mul(urban).greaterThan(0.02), () => {
        // 軽い表示でも、近くの街はにじまず粒に見えるようにする
        const grain = mx_noise_float(p.mul(5200));
        const town = smoothstep(0.4, 0.8, grain.mul(1.05).add(urban.mul(0.8))).mul(smoothstep(0.03, 0.2, urban));
        const close = vec3(1.3, 0.62, 0.24).mul(urban.mul(urban).mul(0.22)).add(vec3(1.6, 1.0, 0.52).mul(town.mul(1.6)));
        lamp.assign(mix(lamp, close, smoothstep(0.6, 0.12, dist)));
      });
      ground.addAssign(lamp.mul(night).mul(cloud.mul(0.85).oneMinus()));

      const cloudLight = sunAt(float(7), mu.add(0.03));
      const cl = cloudLight.mul(smoothstep(-0.04, 0.45, mu).mul(0.85).add(mu.max(0).mul(0.25))).mul(slope).add(skyLight.mul(1.4)).div(PI).mul(0.98);
      // 月明かりでうっすら見える夜の地表と雲
      const moonlit = mix(albedo.mul(1.2), vec3(0.75), cloud).mul(vec3(0.034, 0.047, 0.072)).mul(night).toVar();
      if (detail) {
        // 雲の中で光る遠い雷。区画ごとに、決まった間隔で光る
        const g3 = p.mul(30).toVar();
        const id = g3.floor().toVar();
        const rnd = (k: number): N => id.dot(vec3(12.9898 + k, 78.233 - k * 3.1, 37.719 + k * 1.7)).sin().mul(43758.5453).fract();
        const beat = planet.time.mul(rnd(1).mul(0.16).add(0.16)).add(rnd(2)).toVar();
        const f = beat.fract().toVar();
        const again = f.sub(0.045);
        const pulse = f.mul(-70).exp().add(again.mul(-45).exp().mul(smoothstep(0, 0.004, again)).mul(0.7));
        const spot = vec3(rnd(3), rnd(4), rnd(5)).mul(0.4).add(0.3);
        const off = g3.sub(id).sub(spot);
        const glow = off.dot(off).mul(-38).exp().add(off.dot(off).mul(-260).exp().mul(1.5));
        moonlit.addAssign(vec3(0.8, 0.98, 1.5).mul(glow).mul(pulse).mul(smoothstep(0.3, 0.34, rnd(6))).mul(raw.mul(1.2).add(cloud.mul(0.5))).mul(night).mul(planet.lightning));
      }
      // 雲は空気の濃い層より上にあるので、かすみや赤みを受けにくい
      const clear = through.max(0.05).pow(-0.6);
      return mix(ground, cl.mul(clear), cloud.mul(0.96)).add(moonlit);
    },
  });
  return planet;
}

export interface MarsMaps {
  color: THREE.Texture;
  relief: THREE.Texture;
  vallesColor?: THREE.Texture;
  vallesRelief?: THREE.Texture;
}

/** build_textures.py の VALLES と同じ範囲（経度、緯度） */
export const VALLES = { lon0: -100, lon1: -30, lat0: -19.25, lat1: 7 } as const;

export function createMars(maps: MarsMaps, steps: number): Planet {
  const pits = craterMap();
  const planet: Planet = new Planet({
    spec: MARS_ATMOSPHERE,
    steps,
    surface: ({ p, uv, dx, dy, sun, sunLight, skyLight, dist, normal }) => {
      const tex = (t: THREE.Texture, at: N, k: N = 1) => (texture(t, at) as N).grad(dx.mul(k), dy.mul(k));
      const col = tex(maps.color, uv).rgb.toVar();
      const slope = tex(maps.relief, uv).rg.sub(0.5).mul(2 / 6).toVar();

      if (maps.vallesColor && maps.vallesRelief) {
        const v = VALLES;
        const o = vec2((v.lon0 + 180) / 360, (v.lat0 + 90) / 180);
        const s = vec2(360 / (v.lon1 - v.lon0), 180 / (v.lat1 - v.lat0));
        const w = uv.sub(o).mul(s).toVar();
        const f = 0.06;
        const inside = smoothstep(0, f, w.x).mul(smoothstep(1, 1 - f, w.x)).mul(smoothstep(0, f, w.y)).mul(smoothstep(1, 1 - f, w.y)).toVar();
        col.assign(mix(col, tex(maps.vallesColor, w, s).rgb, inside));
        slope.assign(mix(slope, tex(maps.vallesRelief, w, s).rg.sub(0.5).mul(2 / 2.2), inside));
      }
      // 近くで見たときの細かな起伏
      const near = smoothstep(0.35, 0.05, dist);
      const r1 = mx_noise_vec3(p.mul(700)).toVar();
      const r2 = mx_noise_vec3(p.mul(2100)).toVar();
      const rough = r1.xy.mul(0.16).add(r2.xy.mul(0.13)).mul(near).toVar();
      if (normal) {
        const r3 = mx_noise_vec3(p.mul(7200)).toVar();
        rough.addAssign(r3.xy.mul(0.12).mul(smoothstep(0.12, 0.03, dist)));
        col.mulAssign(r3.z.mul(0.1).mul(smoothstep(0.12, 0.03, dist)).add(1));
        // 色の濃淡を少し強める
        col.assign(mix(vec3(0.33, 0.19, 0.115), col, 1.3).max(0.01));
      }
      slope.addAssign(normal ? rough : rough.mul(0.3));
      if (!normal) {
        // 低い軌道から見たときの、画像には写っていない小さなクレーター
        const close = smoothstep(0.42, 0.07, dist).toVar();
        const layer = (k: number, swap: boolean): N => {
          const m = (v: N): N => { const w = v.mul(vec2(2 * k, k)); return swap ? w.yx : w; };
          const c: N = (texture(pits, m(uv)) as N).grad(m(dx), m(dy));
          const s: N = c.rg.sub(0.5);
          return vec3(swap ? s.yx : s, c.b.sub(0.5));
        };
        const c: N = layer(17, false).add(layer(41, true).mul(0.8)).mul(close).toVar();
        slope.addAssign(c.xy.mul(-0.55));
        col.mulAssign(c.z.mul(0.55).add(1));
      }
      const n1 = r1.z;
      const n2 = r2.z;
      col.mulAssign(n1.mul(0.1).add(n2.mul(0.08)).mul(near).mul(normal ? 1 : 0.55).add(1));

      const [e, n] = eastNorth(p);
      const mu = sun.dot(p).toVar();
      const k = normal ? 1.1 : 2.4;
      const nrm = (normal ?? p).sub(e.mul(slope.x.mul(k))).sub(n.mul(slope.y.mul(k))).normalize();
      const nl = nrm.dot(sun).max(0).mul(smoothstep(-0.03, 0.06, mu));
      // 暗部が沈みすぎないように整える
      const l = luma(col);
      const albedo = mix(vec3(l), col, 1.05).max(0).add(vec3(0.012, 0.007, 0.004));
      return albedo.mul(sunLight.mul(nl).add(skyLight)).div(PI).mul(2.0);
    },
  });
  return planet;
}

export function createMoon(map: THREE.Texture): THREE.Mesh {
  const mat = new THREE.MeshStandardNodeMaterial({ map, roughness: 1, metalness: 0 });
  return new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
}

/**
 * 足元（+y）に lon, lat の地点、前方（+z）に heading（北から東回りの度）の方向が来る惑星の向き。
 * ahead ラジアンだけ前へ進んだ状態にもできる。
 */
export function groundTrack(lon: number, lat: number, heading: number, ahead = 0): THREE.Quaternion {
  const d = THREE.MathUtils.DEG2RAD;
  const lo = lon * d, la = lat * d, h = heading * d;
  const up = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
  const east = new THREE.Vector3(-Math.sin(lo), 0, -Math.cos(lo));
  const north = new THREE.Vector3().crossVectors(up, east);
  const f = north.multiplyScalar(Math.cos(h)).addScaledVector(east, Math.sin(h));
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, f), up, f)).invert();
  return q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -ahead));
}

/**
 * 火星の月フォボス。26×23×18 km のいびつな形で、+z にスティックニー・クレーターがある（単位 m）。
 * 近くを通るときのために、細かなくぼみと平行な溝を法線で描く。
 */
export async function createPhobos(): Promise<THREE.Mesh> {
  const raw = new THREE.IcosahedronGeometry(1, 36);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw, 1e-5);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const r = rng(1877);
  const pits = Array.from({ length: 90 }, (_, i) => {
    const y = r() * 2 - 1, a = r() * Math.PI * 2, k = Math.sqrt(1 - y * y);
    return i ? { at: new THREE.Vector3(Math.cos(a) * k, y, Math.sin(a) * k), size: 0.045 + 0.21 * r() ** 3.4 } : { at: new THREE.Vector3(0.25, 0.1, 1).normalize(), size: 0.4 };
  }).map((p) => ({ ...p, edge: Math.cos(1.5 * p.size) }));
  for (let i = 0; i < pos.count; i++) {
    if (i % 3000 === 0) await breathe();
    v.fromBufferAttribute(pos, i).normalize();
    let h = 1 + 0.05 * Math.sin(v.x * 3.1 + 1) * Math.cos(v.y * 2.7) + 0.035 * Math.sin(v.z * 5.3 + v.x * 4.1);
    for (const p of pits) {
      // 遠いくぼみは、角度を求めずに飛ばす
      const dot = v.dot(p.at);
      if (dot < p.edge) continue;
      const d = Math.acos(Math.min(1, dot)) / p.size;
      // スティックニーは、壁が急で底が平ら
      if (p === pits[0]) h += d < 1 ? -0.15 * (1 - d ** 4) + 0.02 : d < 1.5 ? 0.02 * (1.5 - d) * 2 : 0;
      else if (d < 1.5) h += p.size * (d < 1 ? -0.27 * (1 - d * d) + 0.035 : 0.035 * (1.5 - d) * 2);
    }
    pos.setXYZ(i, v.x * h * 13000, v.y * h * 9100, v.z * h * 11400);
  }
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  const p: N = positionLocal.div(1000), n: N = normalLocal;
  const side: N = n.abs().pow(4);
  const w: N = side.div(side.x.add(side.y).add(side.z));
  const map = craterMap();
  // 3方向から貼ったくぼみの図。xyz が法線のずれ、w が明るさ
  const pitted = (km: number, shift: number): N => {
    const q: N = p.div(km).add(shift);
    const a: N = texture(map, q.zy), b: N = texture(map, q.xz), c: N = texture(map, q.xy);
    const tilt = (s: N): N => s.xy.mul(2).sub(1);
    return vec4(vec3(0, tilt(a).y, tilt(a).x).mul(w.x).add(vec3(tilt(b).x, 0, tilt(b).y).mul(w.y)).add(vec3(tilt(c).x, tilt(c).y, 0).mul(w.z)),
      a.z.mul(w.x).add(b.z.mul(w.y)).add(c.z.mul(w.z)));
  };
  // 幅が数百 m の浅い溝が、何本も平行に走る。スティックニーから離れるほど浅い
  const axis: N = vec3(0.18, 0.95, -0.24).normalize();
  const line: N = p.dot(axis).add(mx_noise_float(p.mul(0.16)).mul(0.9)).mul(4.4);
  const groove: N = line.sin().pow(3).mul(smoothstep(-0.05, 0.35, mx_noise_float(p.mul(vec3(0.12, 0.5, 0.12)).add(5)))).mul(smoothstep(-9, 6, p.z));
  mat.normalNode = Fn(() => {
    const d: N = pitted(9, 0.31).xyz.mul(0.75).add(pitted(2.6, 0.77).xyz.mul(0.7)).add(axis.mul(groove).mul(0.4));
    return transformNormalToView(n.add(d.sub(n.mul(d.dot(n)))).normalize()).normalize();
  })();
  mat.colorNode = Fn(() => {
    const tone: N = pitted(9, 0.31).w.sub(0.5).mul(0.5).add(pitted(2.6, 0.77).w.sub(0.5).mul(0.6)).add(mx_noise_float(p.mul(0.35)).mul(0.13)).add(1);
    // くぼみの縁には、青みのある新しい地肌がのぞく
    const fresh: N = smoothstep(0.1, 0.55, mx_noise_float(p.mul(0.2).add(9)));
    return mix(vec3(0.36, 0.3, 0.255), vec3(0.34, 0.335, 0.33), fresh).mul(tone);
  })();
  return new THREE.Mesh(g, mat);
}
