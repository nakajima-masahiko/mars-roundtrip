import * as THREE from 'three/webgpu';
import { Fn, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, float, mix, mx_noise_float, positionGeometry, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** 平原を渡る塵旋風。カメラを向く1枚の板に、回る砂の柱を描く */
export class DustDevil {
  readonly mesh: THREE.Mesh;
  /** 根元の位置 */
  readonly foot: N = uniform(new THREE.Vector3());
  readonly time: N = uniform(0);
  readonly gain: N = uniform(1);
  /** 日の当たり方。x は画面の右から光が来るとき正 */
  readonly side: N = uniform(0);

  constructor(height: number, width: number, seed: number) {
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    const at: N = varying((positionGeometry as N).xy, 'vDevil');
    mat.vertexNode = Fn(() => {
      const g: N = positionGeometry;
      const v: N = this.foot.sub(cameraPosition);
      const right: N = vec3(v.z.negate(), 0, v.x).normalize();
      const p: N = this.foot.add(right.mul(g.x.mul(width))).add(vec3(0, g.y.mul(height), 0));
      return (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul(vec4(p, 1)));
    })();
    mat.fragmentNode = Fn(() => {
      const t: N = this.time;
      const y: N = at.y.toVar();
      // 柱は風下へ傾き、上ほど大きくゆれる
      const bend: N = mx_noise_float(vec3(y.mul(1.7).sub(t.mul(0.1)), t.mul(0.07), seed)).mul(0.42).mul(y.pow(0.8)).add(y.mul(y).mul(0.24));
      const half: N = float(0.1).add(y.pow(0.7).mul(0.3)).toVar();
      const x: N = at.x.sub(bend).div(half).toVar();
      const inside: N = x.mul(x).oneMinus().max(0);
      // 円柱の表面を回る砂の筋
      const turn: N = x.clamp(-1, 1).asin();
      const spin: N = turn.sub(t.mul(1.5));
      const swirl = (k: number, rise: number, z: number): N =>
        mx_noise_float(vec3(spin.cos().mul(k), spin.sin().mul(k).add(z), y.mul(k * 4.2).add(turn.mul(0.9)).sub(t.mul(rise))));
      const n: N = swirl(1.3, 0.5, seed).mul(0.6).add(swirl(3.1, 0.9, seed + 7).mul(0.4)).toVar();
      const column: N = inside.pow(0.8).mul(n.mul(1.1).add(0.72)).max(0).mul(smoothstep(1, 0.35, y)).mul(mix(float(1), float(0.5), y));
      // 根元で巻き上がる砂
      const low: N = mx_noise_float(vec3(at.x.mul(9).sub(t.mul(0.5)), y.mul(34).sub(t.mul(0.7)), t.mul(0.35))).mul(0.6).add(0.62);
      const skirt: N = at.x.div(0.42).pow(2).negate().exp().mul(y.div(0.085).pow(1.3).negate().exp()).mul(low).max(0);
      const edge: N = smoothstep(1, 0.8, at.x.abs());
      const a: N = column.mul(1.15).add(skirt.mul(1.0)).clamp(0, 0.88).mul(edge).mul(this.gain);
      const lit: N = x.clamp(-1, 1).mul(this.side).mul(0.24).add(1).add(n.mul(0.22));
      return vec4(vec3(0.93, 0.575, 0.325).mul(lit), a);
    })();
    const quad = new THREE.PlaneGeometry(2, 1, 1, 1);
    quad.translate(0, 0.5, 0);
    this.mesh = new THREE.Mesh(quad, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }
}
