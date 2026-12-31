import * as THREE from 'three/webgpu';
import { SunDisc } from '../objects/effects';
import type { Planet } from '../objects/planet';
import { StarSky } from '../objects/stars';
import { TourScene, type SceneContext } from './types';

/** 天の北極を、場面の上方向から少し傾けた既定の向き */
export const STAR_TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.41, 0, 0.7));

/** 宇宙空間の場面に共通するもの: 太陽の光、星、影 */
export abstract class SpaceScene extends TourScene {
  protected readonly sun = new THREE.DirectionalLight(0xfff4e6, 3.4);
  protected readonly disc = new SunDisc();
  protected readonly sunDir = new THREE.Vector3(1, 0, 0);
  protected planets: Planet[] = [];
  protected sky!: StarSky;

  constructor(ctx: SceneContext) {
    super(ctx);
    this.scene.add(this.sun, this.sun.target, this.disc.mesh);
  }

  /** 影をつける範囲（m） */
  protected shadows(half: number, depth = half * 3): void {
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.setScalar(this.ctx.quality.shadowSize);
    const c = s.shadow.camera;
    c.left = c.bottom = -half;
    c.right = c.top = half;
    c.near = 1;
    c.far = depth * 2;
    s.shadow.bias = -0.0006;
    s.shadow.normalBias = half * 0.0012;
    s.userData.distance = depth;
  }

  protected async loadSky(): Promise<void> {
    this.sky = await StarSky.load(this.ctx.assets);
    this.sky.setOrientation(STAR_TILT);
    this.scene.add(this.sky.group);
  }

  protected setSun(dir: THREE.Vector3, focus: THREE.Vector3 = new THREE.Vector3()): void {
    this.sunDir.copy(dir).normalize();
    const d = (this.sun.userData.distance as number) ?? 100;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, d);
    this.sun.target.updateMatrixWorld();
    this.disc.direction.value.copy(this.sunDir);
    for (const p of this.planets) p.sunDirection.copy(this.sunDir);
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    for (const p of this.planets) if (p.mesh.visible) p.update(camera);
  }
}
