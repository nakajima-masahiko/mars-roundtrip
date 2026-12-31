import * as THREE from 'three/webgpu';
import { Fn, attribute, float, materialColor, mix, mx_noise_float, normalWorld, positionLocal, smoothstep, vec3 } from 'three/tsl';
import { SOIL } from './terrain';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const cache = new Map<THREE.Material, THREE.Material>();

/** 赤い砂のよごれと、地面ぎわの陰りを足した材質 */
function dusty(src: THREE.Material): THREE.Material {
  const hit = cache.get(src);
  if (hit) return hit;
  const m = src.clone() as THREE.MeshStandardNodeMaterial;
  m.colorNode = Fn(() => {
    const h: N = attribute('aGround', 'float');
    const p: N = positionLocal;
    const n: N = mx_noise_float(p.mul(1.3)).mul(0.6).add(mx_noise_float(p.mul(vec3(5.5, 1.6, 5.5))).mul(0.4)).toVar();
    // 裾ほど濃く、上を向いた面にはうっすら積もる
    const foot: N = smoothstep(float(1.5), float(0), h.add(n.mul(0.9))).pow(1.5).mul(0.62);
    const settle: N = smoothstep(0.45, 0.95, (normalWorld as N).y).mul(n.mul(0.5).add(0.32));
    const k: N = foot.max(settle).add(n.mul(0.07).add(0.05)).clamp(0, 0.75);
    const ao: N = smoothstep(-0.1, 0.9, h).mul(0.5).add(0.5);
    return mix(materialColor as N, vec3(...SOIL).mul(1.25), k).mul(ao);
  })();
  cache.set(src, m);
  return m;
}

/** root の下にある部材を砂でよごす。ground は root の座標での地面の高さ */
export function weather(root: THREE.Object3D, ground: (x: number, z: number) => number = () => 0): void {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.Material;
    if (!mesh.isMesh || !(mat instanceof THREE.MeshStandardNodeMaterial) || mat.colorNode || mat.transparent || ['lamp', 'window', 'red', 'gold', 'solar', 'crop'].includes(mesh.name)) return;
    const pos = mesh.geometry.getAttribute('position');
    const h = new Float32Array(pos.count);
    m.multiplyMatrices(inv, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      h[i] = v.y - ground(v.x, v.z);
    }
    mesh.geometry.setAttribute('aGround', new THREE.BufferAttribute(h, 1));
    mesh.material = dusty(mat);
  });
}
