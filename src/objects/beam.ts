import * as THREE from 'three/webgpu';
import { attribute, float, uniform, vec3 } from 'three/tsl';

const U = 26, V = 14;

/** 夜の地面を照らす前灯り。光源を増やさずに、描いてある地面の色を何倍かに明るくする */
export class Beam {
  readonly mesh: THREE.Mesh;
  private readonly gain = uniform(0);

  constructor() {
    const g = new THREE.BufferGeometry();
    const uv: number[] = [], index: number[] = [];
    for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
      uv.push(i / U, (j / V) * 2 - 1);
      if (i < U && j < V) {
        const a = i * (V + 1) + j, b = a + V + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(uv.length / 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('spread', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    // 結果 = 地面 × 光 + 地面
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.DstColorFactor;
    m.blendDst = THREE.OneFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
    const s: any = attribute('spread', 'vec2');
    const far: any = s.x.oneMinus();
    const side: any = float(1).sub(s.y.mul(s.y));
    m.colorNode = vec3(1, 0.9, 0.76).mul(s.x.smoothstep(0, 0.1).mul(far.mul(far)).mul(side.mul(side)).mul(this.gain));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  /** x, z から yaw の向きへ、長さ reach の扇形に照らす。near と wide は手前と奥の半幅 */
  aim(x: number, z: number, yaw: number, gain: number, reach: number, near: number, wide: number, height: (x: number, z: number) => number): void {
    this.mesh.visible = gain > 0;
    if (gain <= 0) return;
    this.gain.value = gain;
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, spread = this.mesh.geometry.getAttribute('spread');
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (let i = 0; i < pos.count; i++) {
      const u = spread.getX(i), ahead = u * u * reach, side = spread.getY(i) * (near + (wide - near) * u * u);
      const px = x - s * ahead + c * side, pz = z - c * ahead - s * side;
      pos.setXYZ(i, px, height(px, pz) + 0.05 + 0.12 * u, pz);
    }
    pos.needsUpdate = true;
  }
}
