import * as THREE from 'three/webgpu';
import { attribute, positionLocal, uniform, vec3 } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** 海鳥の形。前は +z、翼は左右の x。翼の先ほど大きく上下する */
function body(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const put = (x: number, y: number, z: number, c: number) => {
    pos.push(x, y, z);
    col.push(c, c, c * 1.02);
    return pos.length / 3 - 1;
  };
  // 胴。輪切りをつなぐ
  const rings = [[-0.34, 0.012, 0], [-0.24, 0.045, 0], [-0.05, 0.075, -0.01], [0.12, 0.07, 0], [0.22, 0.045, 0.015], [0.28, 0.046, 0.02], [0.33, 0.028, 0.012], [0.4, 0.004, 0]] as const;
  const around = 8;
  rings.forEach(([z, r, y], i) => {
    for (let j = 0; j < around; j++) {
      const a = (j / around) * Math.PI * 2;
      put(Math.cos(a) * r, Math.sin(a) * r + y, z, i === 7 ? 0.35 : 0.82);
      if (!i) continue;
      const p = (i - 1) * around, q = i * around, n = (j + 1) % around;
      idx.push(p + j, p + n, q + j, q + j, p + n, q + n);
    }
  });
  const tail = [put(-0.03, 0, -0.28, 0.8), put(0.03, 0, -0.28, 0.8), put(-0.09, 0, -0.48, 0.8), put(0.09, 0, -0.48, 0.8)];
  idx.push(tail[0]!, tail[1]!, tail[2]!, tail[2]!, tail[1]!, tail[3]!);
  // 翼。付け根、手首、先の順に、後ろへ流れる
  const wing = [[0.05, 0.1, -0.12], [0.2, 0.13, -0.11], [0.36, 0.13, -0.09], [0.52, 0.06, -0.12], [0.68, -0.04, -0.15], [0.78, -0.13, -0.17]] as const;
  for (const s of [-1, 1]) wing.forEach(([x, front, back], i) => {
    const tone = i > 3 ? 0.14 : 0.5;
    const a = put(s * x, 0.03, front, i > 4 ? 0.1 : 0.62);
    put(s * x, 0.02, back, tone);
    if (i) idx.push(a - 2, a, a - 1, a - 1, a, a + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Path { radius: number; height: number; speed: number; phase: number; x: number; z: number; beat: number }

/** ゆっくり輪を描く海鳥の群れ */
export class Gulls {
  readonly group = new THREE.Group();
  private readonly birds: { mesh: THREE.Mesh; lift: N; path: Path }[] = [];

  constructor(paths: readonly Path[]) {
    const geo = body();
    for (const path of paths) {
      const lift: N = uniform(0);
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, side: THREE.DoubleSide });
      m.colorNode = attribute('color', 'vec3') as N;
      const p: N = positionLocal;
      const out: N = p.x.abs().sub(0.05).max(0);
      // 手首から先が少し遅れて曲がる
      m.positionNode = vec3(p.x.mul(lift.abs().mul(0.12).oneMinus()), p.y.add(out.mul(lift).mul(0.75)).sub(out.mul(out).mul(lift.mul(0.35).add(0.16))), p.z);
      const mesh = new THREE.Mesh(geo, m);
      mesh.scale.setScalar(1.35);
      mesh.frustumCulled = false;
      this.birds.push({ mesh, lift, path });
      this.group.add(mesh);
    }
  }

  setTime(t: number): void {
    for (const { mesh, lift, path } of this.birds) {
      const at = (x: number) => {
        const a = path.phase + (x * path.speed) / path.radius;
        return new THREE.Vector3(path.x + Math.cos(a) * path.radius, path.height + 0.9 * Math.sin(x * 0.42 + path.phase * 3), path.z + Math.sin(a) * path.radius * 0.8);
      };
      const p = at(t), ahead = at(t + 0.2).sub(p).normalize();
      mesh.position.copy(p);
      const bank = 0.32 * Math.sign(path.speed);
      mesh.quaternion.setFromEuler(new THREE.Euler(-Math.asin(ahead.y), Math.atan2(ahead.x, ahead.z), bank, 'YXZ'));
      // しばらく羽ばたいては、翼を広げて滑空する
      const flap = THREE.MathUtils.smoothstep(Math.sin(t * 0.5 + path.phase * 2), -0.25, 0.35);
      lift.value = flap * Math.sin(t * path.beat) * 0.75 + 0.28 * (1 - flap * 0.5);
    }
  }
}
