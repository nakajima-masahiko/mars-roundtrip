import * as THREE from 'three/webgpu';
import { attribute, float, mix, vec3 } from 'three/tsl';

type Height = (x: number, z: number) => number;
const TYRES = 900, FEET = 360;

/** 砂の上に残る、車輪のわだちと足あと。古いものから順に置きかえる */
export class Marks {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly next = { tyre: 0, foot: 0 };
  private readonly car = { x: NaN, z: NaN };
  private readonly man = { x: NaN, z: NaN, left: false };

  constructor() {
    const n = TYRES + FEET, g = new THREE.BufferGeometry(), cell = new Float32Array(n * 12), index: number[] = [];
    for (let i = 0; i < n; i++) {
      [[-1, 0], [1, 0], [-1, 1], [1, 1]].forEach(([u, v], j) => cell.set([u!, v!, i < TYRES ? 0 : 1], (i * 4 + j) * 3));
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    }
    // 使っていない四角は、大きさのない点として地面の下に置く
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 12).fill(-50), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    g.setAttribute('position', this.pos);
    g.setAttribute('cell', new THREE.BufferAttribute(cell, 3));
    g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // 結果 = 地面 × 色。1 なら変わらない
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.ZeroFactor;
    m.blendDst = THREE.SrcColorFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
    const c: any = attribute('cell', 'vec3'), u: any = c.x.abs();
    // わだち。両わきが盛り上がり、中に溝の跡が並ぶ
    const tread: any = c.y.mul(2).fract().sub(0.5).abs().smoothstep(0.12, 0.3);
    const tyre: any = u.smoothstep(0.82, 0.68).mul(tread.mul(0.2).add(0.22)).sub(u.smoothstep(0.7, 0.86).mul(u.smoothstep(1, 0.86)).mul(0.14));
    // 足あと。つま先が広く、底の筋が残る
    const y: any = c.y.sub(0.5).mul(2);
    const sole: any = float(1).sub(u.div(y.mul(0.16).add(0.78)).pow(2.6)).sub(y.abs().pow(4)).smoothstep(0, 0.16);
    const foot: any = sole.mul(c.y.mul(8).fract().sub(0.5).abs().smoothstep(0.1, 0.32).mul(0.22).add(0.26));
    const k: any = mix(tyre, foot, c.z);
    m.colorNode = vec3(1).sub(vec3(0.88, 1, 1.06).mul(k));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** a から b へ、半幅 w の四角を置く */
  private lay(kind: 'tyre' | 'foot', ax: number, az: number, bx: number, bz: number, w: number, height: Height): void {
    const count = kind === 'tyre' ? TYRES : FEET, i = this.next[kind] + (kind === 'tyre' ? 0 : TYRES);
    this.next[kind] = (this.next[kind] + 1) % count;
    const l = Math.hypot(bx - ax, bz - az), sx = (-(bz - az) / l) * w, sz = ((bx - ax) / l) * w;
    [[ax - sx, az - sz], [ax + sx, az + sz], [bx - sx, bz - sz], [bx + sx, bz + sz]].forEach(([x, z], j) => this.pos.setXYZ(i * 4 + j, x!, height(x!, z!) + 0.06, z!));
    this.pos.needsUpdate = true;
  }

  /** 車が x, z まで動いた */
  drive(x: number, z: number, height: Height): void {
    const { car } = this, d = Math.hypot(x - car.x, z - car.z);
    if (d < 0.6) return;
    if (d < 4) {
      const rx = -(z - car.z) / d, rz = (x - car.x) / d;
      for (const s of [-1.62, 1.62]) this.lay('tyre', car.x + rx * s, car.z + rz * s, x + rx * s, z + rz * s, 0.32, height);
    }
    car.x = x;
    car.z = z;
  }

  /** 人が x, z まで歩いた */
  walk(x: number, z: number, height: Height): void {
    const { man } = this, d = Math.hypot(x - man.x, z - man.z);
    if (d < 0.78) return;
    if (d < 2) {
      const fx = (x - man.x) / d, fz = (z - man.z) / d, s = man.left ? -0.15 : 0.15, px = x - fz * s, pz = z + fx * s;
      this.lay('foot', px - fx * 0.17, pz - fz * 0.17, px + fx * 0.17, pz + fz * 0.17, 0.085, height);
      man.left = !man.left;
    }
    man.x = x;
    man.z = z;
  }
}
