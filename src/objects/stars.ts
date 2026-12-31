import * as THREE from 'three/webgpu';
import {
  Fn, cameraProjectionMatrix, cameraViewMatrix, float, instancedBufferAttribute, mix, mx_noise_float,
  positionGeometry, screenSize, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Assets } from '../core/assets';

/** 色指数 B-V から星の色を近似する */
function starColor(bv: number, out: THREE.Color): THREE.Color {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const k = t / 100;
  const r = k <= 66 ? 1 : 1.293 * (k - 60) ** -0.1332;
  const g = k <= 66 ? 0.39 * Math.log(k) - 0.632 : 1.13 * (k - 60) ** -0.0755;
  const b = k >= 66 ? 1 : k <= 19 ? 0 : 0.543 * Math.log(k - 10) - 1.196;
  return out.setRGB(Math.min(1, r), Math.min(1, Math.max(0, g)), Math.min(1, Math.max(0, b)), THREE.SRGBColorSpace);
}

/**
 * 実在する星（7等級まで）と天の川。カメラの向きだけに従い、無限遠にあるように見せる。
 */
export class StarSky {
  readonly group = new THREE.Group();
  readonly brightness = uniform(1);
  private readonly rotation = uniform(new THREE.Matrix4());

  constructor(data: ArrayBuffer, milkyway: THREE.Texture) {
    this.group.add(this.buildMilkyWay(milkyway), this.buildStars(data));
  }

  static async load(assets: Assets): Promise<StarSky> {
    const [data, mw] = await Promise.all([assets.buffer('stars.bin'), assets.texture('milkyway')]);
    return new StarSky(data, mw);
  }

  /** 赤道座標（z が天の北極）から場面の座標への回転 */
  setOrientation(q: THREE.Quaternion): void {
    this.rotation.value.makeRotationFromQuaternion(q);
  }

  private buildStars(data: ArrayBuffer): THREE.Mesh {
    const view = new DataView(data);
    const n = data.byteLength / 8;
    const dir = new Float32Array(n * 4);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) dir[i * 4 + k] = view.getInt16(i * 8 + k * 2, true) / 32767;
      const mag = (view.getUint8(i * 8 + 6) / 255) * 8.6 - 1.6;
      dir[i * 4 + 3] = mag;
      starColor((view.getUint8(i * 8 + 7) / 255) * 2.4 - 0.4, c);
      // 明るさの差を少し圧縮して、暗い星も画面で見えるようにする
      const flux = 10 ** (-0.4 * (mag - 2.2) * 0.72);
      col.set([c.r * flux, c.g * flux, c.b * flux], i * 3);
    }
    const quad = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(quad.index);
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    geo.instanceCount = n;
    const aDir = instancedBufferAttribute(new THREE.InstancedBufferAttribute(dir, 4), 'vec4') as any;
    const aCol = instancedBufferAttribute(new THREE.InstancedBufferAttribute(col, 3), 'vec3') as any;

    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
    const corner: any = varying(positionGeometry.xy, 'vStarCorner');
    const tint: any = varying(aCol, 'vStarColor');
    mat.vertexNode = Fn(() => {
      const world = this.rotation.mul(vec4(aDir.xyz, 0)).xyz;
      const v = cameraViewMatrix.mul(vec4(world, 0)).xyz;
      const clip = cameraProjectionMatrix.mul(vec4(v, 1)).toVar();
      // 明るい星ほどわずかに大きく。画面の高さに比例させる
      const px = float(1.5).add(smoothstep(4.0, -1.5, aDir.w).mul(2.6)).mul(screenSize.y.div(1080).max(0.75));
      clip.xy.addAssign(positionGeometry.xy.mul(px).div(screenSize).mul(2).mul(clip.w));
      clip.z.assign(clip.w.mul(0.99999));
      return clip;
    })();
    mat.colorNode = Fn(() => {
      const r2 = corner.dot(corner);
      const core = r2.mul(-4).exp().sub(0.018).max(0);
      return vec4(tint.mul(core).mul(this.brightness).mul(0.9), 1);
    })();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -20;
    return mesh;
  }

  private buildMilkyWay(map: THREE.Texture): THREE.Mesh {
    const mat = new THREE.NodeMaterial();
    mat.side = THREE.BackSide;
    mat.depthWrite = false;
    mat.depthTest = false;
    mat.vertexNode = Fn(() => {
      const v = cameraViewMatrix.mul(vec4(positionGeometry, 0)).xyz;
      const clip = cameraProjectionMatrix.mul(vec4(v, 1)).toVar();
      clip.z.assign(clip.w.mul(0.999995));
      return clip;
    })();
    const dir: any = varying(this.rotation.transpose().mul(vec4(positionGeometry, 0)).xyz, 'vSkyDir');
    mat.colorNode = Fn(() => {
      const d = dir.normalize();
      // 赤経0度が画像の中央。z が北
      const u = d.y.atan(d.x).div(Math.PI * 2).add(0.5);
      const v = d.z.asin().div(Math.PI).add(0.5);
      const t = (texture(map, vec2(u, v)) as any).level(0).rgb;
      // 画像の粗さを、細かな星雲の濃淡で補う
      const f = mx_noise_float(d.mul(14)).mul(0.5).add(mx_noise_float(d.mul(37)).mul(0.35)).add(mx_noise_float(d.mul(96)).mul(0.22));
      const c = t.mul(t.add(0.12)).mul(f.mul(t.x.mul(1.3).add(0.2)).add(1).max(0.15));
      const grey = c.dot(vec3(0.3, 0.59, 0.11));
      return vec4(mix(vec3(grey), c, 0.68).mul(0.1).mul(this.brightness), 1);
    })();
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -30;
    return mesh;
  }
}
