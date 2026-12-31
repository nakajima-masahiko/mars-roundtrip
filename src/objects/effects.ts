import * as THREE from 'three/webgpu';
import {
  Fn, Loop, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, hash, instancedBufferAttribute, min, mix, modelWorldMatrixInverse,
  mx_noise_float, positionGeometry, positionLocal, screenCoordinate, screenSize, select, smoothstep, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { rng } from '../core/math';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** 無限遠の太陽。まわりのにじみも描く */
export class SunDisc {
  readonly mesh: THREE.Mesh;
  readonly direction: N = uniform(new THREE.Vector3(1, 0, 0));
  readonly color: N = uniform(new THREE.Color(1, 0.95, 0.88));
  readonly power: N = uniform(1);
  /** 視半径（ラジアン）。地球から見た太陽は 0.00465 */
  readonly radius: N = uniform(0.00465);

  constructor() {
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
    const size = 0.5;
    mat.vertexNode = Fn(() => {
      const d: N = this.direction.normalize();
      const v: N = (cameraViewMatrix as N).mul(vec4(d, 0)).xyz;
      const x: N = vec3(0, 1, 0).cross(v).normalize();
      const y: N = v.cross(x);
      const p: N = v.add(x.mul((positionGeometry as N).x).add(y.mul((positionGeometry as N).y)).mul(size));
      const clip: N = (cameraProjectionMatrix as N).mul(vec4(p, 1)).toVar();
      clip.z.assign(clip.w.mul(0.99998));
      return clip;
    })();
    mat.colorNode = Fn(() => {
      const c: N = (uv() as N).sub(0.5).mul(2 * size);
      const r: N = c.length();
      const edge: N = screenSize.y.reciprocal().mul(1.2);
      const disc = smoothstep(this.radius.add(edge), this.radius.sub(edge).max(0), r).mul(70);
      const k = r.div(this.radius);
      const halo = k.mul(k).mul(0.6).add(1).reciprocal().mul(2.4).add(k.mul(0.22).add(1).pow(-2).mul(0.16));
      const fade = smoothstep(size, size * 0.3, r);
      return vec4(this.color.mul(disc.add(halo.mul(fade))).mul(this.power), 1);
    })();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -15;
  }
}

export interface PlumeSpec {
  /** 噴射口の内側を光らせるときの、奥行きとのどの半径 */
  bell?: { depth: number; throat: number };
  r0: number;
  r1: number;
  length: number;
  core: [number, number, number];
  edge: [number, number, number];
  /** 明るさの倍率。昼の空に負けないようにするとき上げる */
  gain?: number;
}

/** 噴流の中で光を調べる回数 */
const STEPS = 12;

/** 噴射。原点から -z へ伸びる */
export class Plume {
  readonly group = new THREE.Group();
  readonly power: N = uniform(1);
  readonly time: N = uniform(0);

  constructor(s: PlumeSpec) {
    const { r0, r1, length: L } = s;
    // 噴流をすっぽり包む円錐台。この中だけ、視線に沿って光を積み重ねる
    const a0 = r0 * 1.35 + r1 * 0.12, slope = (r1 * 1.55 - a0) / L;
    const hull = new THREE.CylinderGeometry(a0, a0 + slope * L, L, 40, 1);
    hull.rotateX(Math.PI / 2);
    hull.translate(0, 0, -L / 2);
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
    mat.colorNode = Fn(() => {
      const eye: N = (modelWorldMatrixInverse as N).mul(vec4(cameraPosition, 1)).xyz;
      const p0: N = (positionLocal as N).toVar();
      const d: N = p0.sub(eye).normalize().toVar();
      // 円錐台から出る場所
      const w: N = float(a0).sub(p0.z.mul(slope));
      const A: N = d.x.mul(d.x).add(d.y.mul(d.y)).sub(d.z.mul(d.z).mul(slope * slope)).toVar();
      const B: N = p0.x.mul(d.x).add(p0.y.mul(d.y)).add(w.mul(d.z).mul(slope));
      const C: N = p0.x.mul(p0.x).add(p0.y.mul(p0.y)).sub(w.mul(w));
      const side: N = B.negate().add(B.mul(B).sub(A.mul(C)).max(0).sqrt()).div(A.max(1e-5));
      const plane: N = select(d.z.greaterThan(0), p0.z.negate(), float(-L).sub(p0.z)).div(select(d.z.abs().lessThan(1e-4), float(1e-4), d.z)).abs();
      const span: N = min(plane, select(A.greaterThan(1e-4), side, float(1e6))).toVar();
      const dt: N = span.div(STEPS);
      const jitter: N = hash(screenCoordinate.x.add(screenCoordinate.y.mul(4096)));
      const sum: N = vec3(0).toVar();
      Loop(STEPS, ({ i }: N) => {
        const p: N = p0.add(d.mul(dt.mul(float(i).add(jitter)))).toVar();
        const u: N = p.z.div(-L).clamp(0, 1).toVar();
        const R: N = u.pow(0.72).mul(r1 - r0).add(r0).toVar();
        const q: N = p.xy.length().div(R).toVar();
        // 出口では縁がはっきりし、離れるほどぼける
        const body: N = q.pow(mix(float(7), float(2), smoothstep(0, 0.16, u))).mul(-2.1).exp();
        const core: N = q.mul(q).mul(-13).exp();
        const thin: N = float(r0).div(R).pow(1.45);
        const hot: N = u.mul(-6).exp();
        const c: N = mix(vec3(...s.edge), vec3(...s.core), hot.mul(0.75)).mul(body).mul(0.42).add(vec3(...s.core).mul(core).mul(1.5));
        // 噴流の中の明るい節
        const knots: N = u.mul(40).sin().mul(0.5).add(0.5).pow(4).mul(u.mul(-9).exp()).mul(core).mul(3).add(1);
        sum.addAssign(c.mul(thin).mul(knots).mul(u.oneMinus().pow(2)));
      });
      const mid: N = p0.add(d.mul(span.mul(0.5)));
      const flow: N = mx_noise_float(vec3(mid.xy.mul(0.9 / r0), mid.z.mul(0.2 / r0).add(this.time.mul(9)))).mul(0.24).add(1);
      return vec4(sum.mul(dt.div(r0 * 2)).mul(flow).mul(this.power).mul(s.gain ?? 1), 1);
    })();
    const jet = new THREE.Mesh(hull, mat);
    jet.renderOrder = 5;
    jet.frustumCulled = false;
    this.group.add(jet);
    if (s.bell) {
      // 噴射口の内側にたまる、のどに近いほど明るいガス
      const { depth, throat } = s.bell;
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 14; i++) pts.push(new THREE.Vector2((throat + (s.r0 * 1.1 - throat) * Math.pow(i / 14, 0.62)) * 0.94, depth * (1 - i / 14)));
      const g = new THREE.LatheGeometry(pts, 40);
      g.rotateX(Math.PI / 2);
      const mat = new THREE.NodeMaterial();
      mat.transparent = true;
      mat.blending = THREE.AdditiveBlending;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
      const k: N = (positionLocal as N).z.div(depth).clamp(0, 1);
      mat.colorNode = vec4(mix(vec3(...s.edge).mul(0.5), vec3(...s.core).mul(9), k.pow(3)).mul(k.mul(0.93).add(0.07)).mul(this.power), 1);
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = 4;
      this.group.add(m);
    }
  }
}

export interface DustSpec {
  count: number;
  seed: number;
  color: [number, number, number];
  /** 横へ引き伸ばす倍率。風で流れる砂の筋に使う */
  stretch?: number;
  /** 時刻と濃さを別の粒子と共用するとき */
  clock?: N;
  strength?: N;
  /** 粒の陰影の強さ。1が標準 */
  relief?: number;
  opacity: number;
  /** 粒子の位置（m）、大きさ、濃さを、番号ごとの乱数と時刻から決める */
  motion: (rand: N, time: N) => { position: N; size: N; alpha: N };
  additive?: boolean;
  /** 地面の高さ。粒子と地面が交わる線が見えないように、近くで薄くする */
  ground?: number;
  /** 太陽の側を明るくする強さ */
  light?: N;
}

/** 柔らかい粒子の集まり。位置は時刻だけで決まるので、どこへ移動しても同じ絵になる */
export class Particles {
  readonly mesh: THREE.Mesh;
  readonly time: N;
  readonly gain: N;

  constructor(s: DustSpec) {
    this.gain = s.strength ?? uniform(1);
    const relief = s.relief ?? 1;
    this.time = s.clock ?? uniform(0);
    const r = rng(s.seed);
    const rand = new Float32Array(s.count * 4);
    for (let i = 0; i < rand.length; i++) rand[i] = r();
    const quad = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(quad.index);
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    geo.instanceCount = s.count;
    const a: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rand, 4), 'vec4');
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    if (s.additive) mat.blending = THREE.AdditiveBlending;
    const alpha: N = varying(float(0), 'vPartAlpha');
    const seed: N = varying(a.xy, 'vPartSeed');
    const corner: N = varying((positionGeometry as N).xy, 'vPartCorner');
    const lift: N = varying(float(1), 'vPartLift');
    mat.vertexNode = Fn(() => {
      const m = s.motion(a, this.time);
      alpha.assign(m.alpha);
      if (s.ground !== undefined) lift.assign(m.position.y.sub(s.ground).div(m.size).add((positionGeometry as N).y));
      const v: N = (cameraViewMatrix as N).mul(vec4(m.position, 1)).toVar();
      // カメラの目前にある粒子は消して、画面が埋まるのを防ぐ
      alpha.mulAssign(smoothstep(m.size.mul(0.4), m.size.mul(1.6), v.z.negate()));
      v.xy.addAssign((positionGeometry as N).xy.mul(m.size).mul(vec2(s.stretch ?? 1, 1)));
      return (cameraProjectionMatrix as N).mul(v);
    })();
    mat.fragmentNode = Fn(() => {
      const d: N = corner.length();
      const n: N = mx_noise_float(vec3(corner.mul(1.7).add(seed.mul(40)), seed.x.mul(9))).mul(0.5).add(mx_noise_float(vec3(corner.mul(4).add(seed.mul(70)), 0)).mul(0.25));
      const shape: N = smoothstep(1, 0.05, d.add(n.mul(0.55)));
      const o: N = shape.mul(s.ground === undefined ? float(1) : smoothstep(0, 0.7, lift)).mul(alpha).mul(s.opacity).mul(this.gain).clamp(0, 1);
      const shade: N = n.mul(0.35 * relief).add(1).add(corner.y.mul(0.18 * relief));
      const c: N = vec3(...s.color).mul(shade).mul(s.light ?? 1);
      return s.additive ? vec4(c.mul(o), 1) : vec4(c, o);
    })();
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
}

/** 突入する機体のおおよその形。光が機体の向こう側に隠れることを計算に使う */
export interface EntryBody {
  /** 耐熱面の半径（m） */
  radius: number;
  /** 後ろの端の半径 */
  tail: number;
  /** 前後の長さ */
  length: number;
}

const ENTRY_STEPS = 18;

/**
 * 大気圏突入の光。鈍い面を +z に向けた機体を包む。
 * 円柱の中を視線に沿って調べ、耐熱面の前で光る衝撃波と、後ろへ流れる炎を積み重ねる。
 */
export class EntryGlow {
  readonly group = new THREE.Group();
  readonly power: N = uniform(1);
  readonly time: N = uniform(0);

  constructor(body: EntryBody, wake: number, hot: [number, number, number], cool: [number, number, number]) {
    const a = body.radius;
    const R = a * 2, front = a * 0.8, L = wake + front;
    const hull = new THREE.CylinderGeometry(R, R, L, 40, 1);
    hull.rotateX(Math.PI / 2);
    hull.translate(0, 0, front - L / 2);
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
    mat.colorNode = Fn(() => {
      const eye: N = (modelWorldMatrixInverse as N).mul(vec4(cameraPosition, 1)).xyz;
      const p0: N = (positionLocal as N).toVar();
      const d: N = p0.sub(eye).normalize().toVar();
      const A: N = d.xy.dot(d.xy).max(1e-5).toVar();
      const B: N = p0.xy.dot(d.xy).toVar();
      const C: N = p0.xy.dot(p0.xy).sub(R * R);
      const side: N = B.negate().add(B.mul(B).sub(A.mul(C)).max(0).sqrt()).div(A);
      const dz: N = select(d.z.abs().lessThan(1e-4), float(1e-4), d.z).toVar();
      const plane: N = select(dz.greaterThan(0), float(front).sub(p0.z), float(front - L).sub(p0.z)).div(dz).abs();
      // 機体の円錐に当たったら、そこで打ち切る
      const slope = (a - body.tail) / body.length;
      const w: N = float(a).add(p0.z.mul(slope));
      const a2: N = A.sub(d.z.mul(d.z).mul(slope * slope)).toVar();
      const b2: N = B.sub(w.mul(d.z).mul(slope)).toVar();
      const c2: N = p0.xy.dot(p0.xy).sub(w.mul(w)).toVar();
      const disc: N = b2.mul(b2).sub(a2.mul(c2)).toVar();
      const tCone: N = b2.negate().sub(disc.max(0).sqrt()).div(select(a2.abs().lessThan(1e-5), float(1e-5), a2)).toVar();
      const zCone: N = p0.z.add(d.z.mul(tCone));
      const far = float(1e6);
      const hitCone: N = select(disc.greaterThan(0).and(tCone.greaterThan(0)).and(zCone.lessThan(a * 0.17)).and(zCone.greaterThan(-body.length)), tCone, far);
      // 耐熱面はふくらんでいるので、中ほどの深さの円板とみなす
      const tDisc: N = float(a * 0.17).sub(p0.z).div(dz).toVar();
      const onDisc: N = p0.xy.add(d.xy.mul(tDisc)).length();
      const hitDisc: N = select(tDisc.greaterThan(0).and(onDisc.lessThan(a * (1 + slope * 0.17))).and(dz.lessThan(0)), tDisc, far);
      const tBack: N = float(-body.length).sub(p0.z).div(dz).toVar();
      const hitBack: N = select(tBack.greaterThan(0).and(p0.xy.add(d.xy.mul(tBack)).length().lessThan(body.tail)).and(dz.greaterThan(0)), tBack, far);
      const span: N = min(min(side, plane), min(hitCone, min(hitDisc, hitBack))).max(0).toVar();
      const dt: N = span.div(ENTRY_STEPS).toVar();
      const jitter: N = hash(screenCoordinate.x.add(screenCoordinate.y.mul(4096)));
      const sum: N = vec3(0).toVar();
      Loop(ENTRY_STEPS, ({ i }: N) => {
        const p: N = p0.add(d.mul(dt.mul(float(i).add(jitter)))).div(a).toVar();
        const r: N = p.xy.length().toVar();
        // 耐熱面のすぐ前にできる、お椀形の衝撃波。深さは波の前面からの距離
        const deep: N = float(0.5).sub(r.pow(3).mul(0.36)).sub(p.z).toVar();
        const shock: N = smoothstep(0, 0.12, deep).mul(deep.max(0).mul(-3).exp()).mul(r.div(1.3).pow(6).negate().exp());
        // 肩からはがれて後ろへ流れる炎
        const u: N = p.z.negate().mul(a / wake).clamp(0, 1).toVar();
        const width: N = float(1.16).add(u.pow(0.6).mul(0.35)).toVar();
        const ring: N = r.div(width).toVar();
        const sheet: N = ring.pow(5).mul(-1.4).exp().mul(mix(ring.mul(ring).mul(0.8).add(0.2), float(1), smoothstep(0.1, 0.5, u)));
        const flow: N = mx_noise_float(vec3(p.xy.mul(2.6), p.z.mul(0.42).add(this.time.mul(5)))).toVar();
        const lick: N = flow.mul(1.7).add(0.55).max(0);
        const fire: N = sheet.mul(lick).mul(smoothstep(0.15, -0.25, p.z)).mul(u.mul(-3.6).exp()).mul(u.oneMinus());
        const heat: N = u.mul(-5).exp().mul(flow.mul(0.5).add(0.8)).clamp(0, 1);
        sum.addAssign(mix(vec3(...hot), vec3(...cool), smoothstep(0.75, 1.4, r)).mul(shock).mul(2.3).add(mix(vec3(...cool), vec3(...hot), heat.mul(0.6)).mul(fire).mul(0.75)));
      });
      return vec4(sum.mul(dt.div(a)).mul(this.power), 1);
    })();
    const m = new THREE.Mesh(hull, mat);
    m.renderOrder = 7;
    m.frustumCulled = false;
    this.group.add(m);
  }
}
