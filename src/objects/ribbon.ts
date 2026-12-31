import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, float, screenSize, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** 画面上で一定の太さに見える線。軌道と飛行経路に使う */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  /** 描いてある区間の終わり（0〜1）。ここより先は薄い破線になる */
  readonly head: N = uniform(1);
  readonly opacity: N = uniform(1);

  constructor(points: THREE.Vector3[], color: [number, number, number], width: number, opts: { trail?: number; ahead?: number } = {}) {
    const n = points.length;
    const pos = new Float32Array(n * 6), next = new Float32Array(n * 6), side = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      const a = points[Math.max(0, i - 1)]!, b = points[Math.min(n - 1, i + 1)]!;
      for (let s = 0; s < 2; s++) {
        pos.set([p.x, p.y, p.z], (i * 2 + s) * 3);
        next.set([b.x - a.x, b.y - a.y, b.z - a.z], (i * 2 + s) * 3);
        side.set([s * 2 - 1, i / (n - 1)], (i * 2 + s) * 2);
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('along', new THREE.BufferAttribute(next, 3));
    g.setAttribute('edge', new THREE.BufferAttribute(side, 2));
    g.setIndex(idx);
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.blending = THREE.AdditiveBlending;
    mat.side = THREE.DoubleSide;
    const e: N = varying(attribute('edge', 'vec2') as N, 'vRibbon');
    mat.vertexNode = Fn(() => {
      const p: N = attribute('position', 'vec3');
      const d: N = (attribute('along', 'vec3') as N).normalize();
      const vp: N = (cameraProjectionMatrix as N).mul(cameraViewMatrix);
      const c0: N = vp.mul(vec4(p, 1)).toVar();
      const c1: N = vp.mul(vec4(p.add(d.mul(c0.w.abs().mul(0.01).max(0.001))), 1)).toVar();
      const asp: N = screenSize.x.div(screenSize.y);
      const s0: N = c0.xy.div(c0.w.abs().max(1e-4)), s1: N = c1.xy.div(c1.w.abs().max(1e-4));
      const t: N = s1.sub(s0).toVar();
      t.x.mulAssign(asp);
      const u: N = t.div(t.length().max(1e-6)).toVar();
      const nrm: N = vec3(u.y.negate().div(asp), u.x, 0).xy;
      c0.xy.addAssign(nrm.mul((attribute('edge', 'vec2') as N).x).mul(width / 1080 * 2).mul(c0.w));
      return c0;
    })();
    mat.colorNode = Fn(() => {
      const soft: N = smoothstep(1, 0.15, e.x.abs());
      const past: N = smoothstep(this.head.add(0.0008), this.head, e.y);
      const tail: N = opts.trail ? smoothstep(this.head.sub(opts.trail), this.head, e.y) : float(1);
      const dash: N = smoothstep(0.42, 0.5, e.y.mul(90).fract().sub(0.5).abs().mul(2).oneMinus()).mul(opts.ahead ?? 0);
      return vec4(vec3(...color).mul(past.mul(tail).add(past.oneMinus().mul(dash))).mul(soft).mul(this.opacity), 1);
    })();
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
}
