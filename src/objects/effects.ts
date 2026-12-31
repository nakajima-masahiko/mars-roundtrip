import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, instancedBufferAttribute, mix,
  mx_noise_float, normalWorld, positionGeometry, positionLocal, positionWorld, screenSize, smoothstep, uniform, uv, varying, vec2, vec3, vec4,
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
}

/** 噴射。原点から -z へ伸びる */
export class Plume {
  readonly group = new THREE.Group();
  readonly power: N = uniform(1);
  readonly time: N = uniform(0);

  constructor(s: PlumeSpec) {
    for (const [k, gain, sharp] of [[1, 0.5, 1.6], [0.5, 1.7, 1.2]] as const) {
      const pts: THREE.Vector2[] = [];
      const n = 28;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        pts.push(new THREE.Vector2(s.r0 * (k < 1 ? 0.7 : 1) + (s.r1 * k - s.r0 * k) * Math.pow(u, 0.72), -u * s.length * (0.55 + 0.45 * k)));
      }
      const g = new THREE.LatheGeometry(pts, 48);
      g.rotateX(Math.PI / 2);
      const mat = new THREE.NodeMaterial();
      mat.transparent = true;
      mat.blending = THREE.AdditiveBlending;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
      const u: N = (positionLocal as N).z.negate().div(s.length * (0.55 + 0.45 * k));
      mat.colorNode = Fn(() => {
        const v: N = (cameraPosition as N).sub(positionWorld).normalize();
        const facing: N = (normalWorld as N).dot(v).abs();
        const soft = facing.pow(sharp);
        const flow = mx_noise_float(vec3((positionLocal as N).xy.mul(0.9 / s.r0), (positionLocal as N).z.mul(0.22 / s.r0).add(this.time.mul(9)))).mul(0.28).add(1);
        const fall = u.oneMinus().max(0).pow(2.3).mul(smoothstep(0, 0.012, u).mul(0.7).add(0.3));
        // 噴流の中の明るい節
        const knots = u.mul(34).sin().mul(0.5).add(0.5).pow(3).mul(float(-9).mul(u).exp()).mul(1.4).add(1);
        const hot = float(-5).mul(u).exp();
        const c = mix(vec3(...s.edge), vec3(...s.core), hot);
        return vec4(c.mul(soft).mul(fall).mul(flow).mul(knots).mul(this.power).mul(gain), 1);
      })();
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = 5;
      m.frustumCulled = false;
      this.group.add(m);
    }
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
      mat.colorNode = vec4(mix(vec3(...s.edge).mul(0.9), vec3(...s.core).mul(4.5), k.pow(1.7)).mul(k.mul(0.8).add(0.2)).mul(this.power), 1);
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
  /** 時刻を別の粒子と共用するとき */
  clock?: N;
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
  readonly gain: N = uniform(1);

  constructor(s: DustSpec) {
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
      const shade: N = n.mul(0.35).add(1).add(corner.y.mul(0.18));
      const c: N = vec3(...s.color).mul(shade).mul(s.light ?? 1);
      return s.additive ? vec4(c.mul(o), 1) : vec4(c, o);
    })();
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
}

/** 大気圏突入の光。鈍い面を +z に向けた機体を包む */
export class EntryGlow {
  readonly group = new THREE.Group();
  readonly power: N = uniform(1);
  readonly time: N = uniform(0);

  constructor(radius: number, wake: number, hot: [number, number, number], cool: [number, number, number]) {
    const layers = [
      { r: 1.1, len: 0.4, gain: 0.4, sharp: 1.5 },
      { r: 1.3, len: 0.75, gain: 0.36, sharp: 1.2 },
      { r: 1.62, len: 1.15, gain: 0.24, sharp: 1.0 },
    ];
    layers.forEach((l, i) => {
      const pts: THREE.Vector2[] = [];
      const R = radius * l.r;
      for (let j = 0; j <= 14; j++) {
        const a = (j / 14) * (Math.PI / 2);
        pts.push(new THREE.Vector2(Math.sin(a) * R + 1e-3, Math.cos(a) * R * 0.42 + radius * 0.14 * (i + 0.4)));
      }
      const L = wake * l.len;
      for (let j = 1; j <= 26; j++) {
        const u = j / 26;
        pts.push(new THREE.Vector2(R * (1 + 0.42 * Math.sin(Math.min(1, u * 1.4) * Math.PI) - 0.62 * u), -u * L));
      }
      const g = new THREE.LatheGeometry(pts, 72);
      g.rotateX(Math.PI / 2);
      const mat = new THREE.NodeMaterial();
      mat.transparent = true;
      mat.blending = THREE.AdditiveBlending;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
      mat.colorNode = Fn(() => {
        const p: N = positionLocal;
        const v: N = (cameraPosition as N).sub(positionWorld).normalize();
        const f: N = (normalWorld as N).dot(v).abs();
        // 薄い殻なので、縁ほど厚く光って見える。輪郭そのものはぼかす
        const facing: N = f.oneMinus().pow(l.sharp).mul(0.6).add(i ? 0.3 : 0.5).mul(smoothstep(0, 0.95, f).pow(1.4)).mul(2.1);
        const back: N = p.z.negate().div(L).clamp(0, 1);
        const front: N = smoothstep(-0.2 * radius, 0.75 * radius, p.z);
        // 頭の側で筋が一点に集まらないよう、向きではなく位置でゆらす
        const ang: N = p.xy.div(R);
        // 前から後ろへ流れる筋
        const q: N = vec3(ang.mul(3.2 + i), p.z.div(radius).mul(0.5).add(this.time.mul(5.5 + i)));
        const n: N = mx_noise_float(q).mul(0.6).add(mx_noise_float(q.mul(vec3(3.1, 3.1, 1.7))).mul(0.4));
        // 外側の層は正面では消し、輪に見えないようにする
        const only: N = i ? smoothstep(0.2 * radius, -1.7 * radius, p.z) : float(1);
        const streak: N = n.mul(1.5).add(0.62).max(0);
        // 耐熱面では中央をおさえ、縁へ向かって明るくする
        const rim: N = p.xy.div(R).dot(p.xy.div(R)).mul(0.5).add(0.12);
        const body: N = back.oneMinus().pow(1.7).mul(mix(streak, float(1), front.mul(0.94)));
        const c: N = mix(vec3(...cool), vec3(...hot), front.mul(0.85).add(back.oneMinus().pow(5).mul(0.35)).clamp(0, 1));
        return vec4(c.mul(body).mul(facing).mul(front.mul(0.35).add(0.75)).mul(mix(float(1), rim, front)).mul(l.gain).mul(only).mul(this.power), 1);
      })();
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = 7 + i;
      m.frustumCulled = false;
      this.group.add(m);
    });
  }
}
