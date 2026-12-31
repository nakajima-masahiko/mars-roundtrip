import * as THREE from 'three/webgpu';
import { breathe, curve, lerp, smooth, track } from '../core/math';
import { environment } from '../objects/env';
import { createFullShip, type FullShip } from '../objects/fleet';
import { createEarth, groundTrack, type Planet } from '../objects/planet';
import { SpaceScene } from './space';
import type { Shot } from './types';

const R = 6_371_000;
const ALT = 400_000;
const DEG = Math.PI / 180;

/** 場面1: 地球周回軌道。夜明けから昼へ */
export class OrbitScene extends SpaceScene {
  private earth!: Planet;
  private ship!: FullShip;
  /** 夜明け前の船を浮かび上がらせる月明かり */
  private readonly moon = new THREE.DirectionalLight(0xa9c2f0, 0);

  async load(): Promise<void> {
    const { assets, quality, renderer } = this.ctx;
    const [day, mask] = await Promise.all([assets.texture('earth_day'), assets.texture('earth_mask'), this.loadSky()]);
    this.earth = createEarth(day, mask, quality.atmosphereSteps, quality.level !== 'low');
    if (this.ctx.reducedMotion) this.earth.lightning.value = 0;
    this.earth.mesh.scale.setScalar(R);
    this.earth.mesh.position.set(0, -R - ALT, 0);
    this.planets = [this.earth];
    await breathe();
    this.ship = createFullShip();
    this.moon.position.set(-70, 60, -90);
    this.scene.add(this.earth.mesh, this.ship.group, this.moon, this.moon.target);
    await breathe();
    this.scene.environment = environment(renderer, {
      sun: new THREE.Vector3(0.3, 0.6, 0.7), planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.33, planetColor: [0.34, 0.46, 0.66], sunPower: 0,
    });
    await breathe();
    this.shadows(62);
  }

  /** 太陽の高さ（度）。高度400 kmでは約-20度で地平線から昇る */
  private readonly elevation = curve([[0, -27], [9, -20.6], [17, -14], [30, 14], [44, 34], [60, 50]]);
  private readonly camA = track([[0, -26, 72, -150], [9, -6, 50, -152], [17, 30, 26, -122]]);
  private readonly camB = track([[17, 74, 20, -92], [30, 88, 26, 26]]);
  private readonly camC = track([[30, 17, 48, 60], [43, 47, 20, 64]]);
  private readonly camD = track([[43, -60, 34, 116], [60, -150, 66, 176]]);

  update(t: number): Shot {
    const s = this.shot;
    const e = this.elevation(t) * DEG;
    this.setSun(new THREE.Vector3(Math.cos(e) * 0.34, Math.sin(e), Math.cos(e) * 0.94));
    const lit = smooth(e / DEG, -20.4, -17.5);
    const warm = 1 - smooth(e / DEG, -19, -13);
    this.sun.intensity = 3.6 * lit;
    this.sun.color.setRGB(1, 0.95 - 0.33 * warm, 0.88 - 0.58 * warm);
    this.moon.intensity = 0.34 * (1 - smooth(e / DEG, -17, -4));
    this.scene.environmentIntensity = 0.075 + 0.9 * smooth(e / DEG, -14, 22);
    this.sky.brightness.value = 1 - 0.75 * smooth(e / DEG, -18, 0);

    // 軌道運動に合わせて足元の地球が流れる
    // 東シナ海から日本列島を越え、朝の太平洋へ
    this.earth.mesh.quaternion.copy(groundTrack(124, 26, 52, (t / 60) * 1.0));
    this.earth.time.value = t;
    this.ship.setTime(t);

    s.near = 1;
    s.far = 4e7;
    s.exposure = 1.0 + 0.7 * (1 - smooth(e / DEG, -19, 0));
    s.bloom = 0.35;
    s.fade = 1 - smooth(t, 0.2, 3.5);
    if (t < 17) {
      s.cut = 0;
      this.camA(t, s.position);
      s.target.set(0, lerp(-6, 4, smooth(t, 3, 17)), 10);
      s.fov = 42;
    } else if (t < 30) {
      s.cut = 1;
      this.camB(t, s.position);
      s.target.set(0, 0, -6 + (t - 17) * 1.6);
      s.fov = 40;
    } else if (t < 43) {
      s.cut = 2;
      this.camC(t, s.position);
      s.target.set(6, 14, 24);
      s.fov = 46;
    } else {
      s.cut = 3;
      this.camD(t, s.position);
      s.target.set(0, 0, 4);
      s.fov = 38;
    }
    return s;
  }
}
