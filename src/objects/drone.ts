import * as THREE from 'three/webgpu';
import { Fn, float, smoothstep, uniform, uv, vec2, vec4 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit } from './kit';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const ARM = 2.05, RADIUS = 0.92;

/** 基地の周りを調べて回る、6枚羽根の無人ヘリコプター。前は +z、上は +y */
export class Drone {
  readonly group = new THREE.Group();
  private readonly spin: N = uniform(0);
  private readonly last = new THREE.Vector3();

  constructor() {
    const k = new Kit();
    // 胴体。上に太陽電池、下に観測装置
    k.add('white', new RoundedBoxGeometry(0.92, 0.42, 1.2, 3, 0.1));
    k.add('gold', new RoundedBoxGeometry(0.74, 0.2, 0.96, 2, 0.06), { at: [0, -0.27, 0] });
    k.box('accent', 0.935, 0.07, 1.0, { at: [0, 0.04, 0] });
    k.add('solar', new THREE.CylinderGeometry(0.62, 0.62, 0.03, 24), { at: [0, 0.4, 0] });
    k.rod('metal', [0, 0.18, 0], [0, 0.4, 0], 0.045, 10);
    k.rod('metal', [0.3, 0.2, -0.5], [0.3, 0.85, -0.5], 0.012, 5);
    k.add('dark', new THREE.SphereGeometry(0.15, 18, 12), { at: [0, -0.4, 0.36] });
    k.add('glass', new THREE.SphereGeometry(0.075, 14, 10), { at: [0, -0.42, 0.47] });
    k.add('lamp', new THREE.SphereGeometry(0.04, 10, 8), { at: [0.3, 0.02, 0.61] });
    k.add('red', new THREE.SphereGeometry(0.04, 10, 8), { at: [0, 0.23, -0.52] });
    const discs: THREE.Matrix4[] = [];
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) * Math.PI) / 3, x = Math.sin(a) * ARM, z = Math.cos(a) * ARM;
      k.rod('hullDark', [x * 0.2, 0.05, z * 0.2], [x, 0.1, z], 0.045, 8);
      k.add('dark', new THREE.CylinderGeometry(0.085, 0.1, 0.24, 14), { at: [x, 0.16, z] });
      k.rod('metal', [x, 0.2, z], [x, 0.5, z], 0.02, 6);
      for (const y of [0.33, 0.49]) discs.push(new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(x, y, z));
    }
    // 着陸脚
    for (const s of [-1, 1]) for (const e of [-1, 1]) {
      k.rod('metal', [s * 0.36, -0.2, e * 0.4], [s * 0.86, -0.92, e * 0.78], 0.024, 7);
      k.add('dark', new THREE.CylinderGeometry(0.09, 0.09, 0.03, 12), { at: [s * 0.86, -0.92, e * 0.78] });
    }
    this.group.add(k.build());

    // 速く回る羽根。二枚羽根が流れて、薄い円盤に見える
    const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.5, metalness: 0 });
    mat.colorNode = Fn(() => {
      const p: N = (uv() as N).sub(0.5).mul(2).toVar();
      const r: N = p.length().toVar();
      const c: N = this.spin.cos(), s: N = this.spin.sin();
      const q: N = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).toVar();
      const across: N = q.x.mul(q.x).div(r.mul(r).max(0.001));
      const blade: N = across.pow(5);
      const a: N = blade.mul(0.5).add(0.085).mul(smoothstep(1, 0.96, r)).mul(smoothstep(0.06, 0.12, r));
      const tip: N = smoothstep(0.86, 0.9, r);
      return vec4(float(0.1).add(tip.mul(0.5)), float(0.105).add(tip.mul(0.16)), float(0.12).add(tip.mul(0.02)), a);
    })();
    const rotors = new THREE.InstancedMesh(new THREE.PlaneGeometry(RADIUS * 2, RADIUS * 2), mat, discs.length);
    discs.forEach((m, i) => rotors.setMatrixAt(i, m));
    rotors.frustumCulled = false;
    rotors.renderOrder = 4;
    this.group.add(rotors);
    this.group.visible = false;
  }

  /** 操縦されているときの姿勢。yaw は 0 で -z を向く */
  hover(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, t: number): void {
    this.group.position.set(x, y + 0.08 * Math.sin(t * 1.3), z);
    this.group.rotation.set(pitch + 0.01 * Math.sin(t * 2.3), yaw + Math.PI, roll + 0.012 * Math.sin(t * 1.7), 'YXZ');
    this.spin.value = (t * 9) % (Math.PI * 2);
    this.group.visible = true;
  }

  /** path の上を飛ばす。進む向きを向き、速さに応じて前へ傾く */
  fly(path: (t: number, out: THREE.Vector3) => void, t: number): void {
    const g = this.group, p = g.position, next = this.last;
    path(t + 0.25, next);
    path(t, p);
    const dx = (next.x - p.x) * 4, dz = (next.z - p.z) * 4;
    const speed = Math.hypot(dx, dz);
    p.y += 0.12 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 3.1);
    if (speed > 0.05) g.rotation.set(Math.min(0.24, speed * 0.032) + 0.012 * Math.sin(t * 2.3), Math.atan2(dx, dz), 0.02 * Math.sin(t * 1.7), 'YXZ');
    this.spin.value = (t * 9) % (Math.PI * 2);
    g.visible = true;
  }
}
