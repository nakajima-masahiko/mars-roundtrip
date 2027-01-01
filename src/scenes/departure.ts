import * as THREE from 'three/webgpu';
import type { Ground, Walk } from '../core/walk';
import { MOON } from '../orbit/constants';
import { breathe, curve, ease, lerp, ramp, smooth, track } from '../core/math';
import { Plume } from '../objects/effects';
import { environment } from '../objects/env';
import { Hub } from '../objects/hub';
import { createEarth, groundTrack, createMoon, type Planet } from '../objects/planet';
import { createFullShip, shipPlumes, type FullShip } from '../objects/fleet';
import { STAR_TILT, SpaceScene, galaxyTilt } from './space';
import type { Shot } from './types';

const R = 6_371_000;
/** 無重力の船内の場面が終わる時刻。始まりは、エンジンが止まる22秒 */
const AFLOAT = 29;

const GALAXY = galaxyTilt(new THREE.Vector3(0.75, -0.2, -1), new THREE.Vector3(-0.8, 1, 0));

/** 場面2: 地球出発。点火と、遠ざかる地球と月 */
export class DepartureScene extends SpaceScene {
  private earth!: Planet;
  private moon!: THREE.Mesh;
  private ship!: FullShip;
  private plumes!: { group: THREE.Group; list: Plume[] };
  private readonly glow = new THREE.PointLight(0xbfd0ff, 0, 160, 1.6);

  /** 船の芯の、重さのない通路。突き当たりの窓に地球が見える */
  private readonly inside = new THREE.Scene();
  private hub!: Hub;
  private outside!: Planet;
  private indoors = false;

  override get views(): THREE.Scene[] {
    return [this.scene, this.inside];
  }

  override get active(): THREE.Scene {
    return this.indoors ? this.inside : this.scene;
  }

  async load(): Promise<void> {
    const { assets, quality, renderer } = this.ctx;
    const [day, mask, moon] = await Promise.all([assets.texture('earth_day'), assets.texture('earth_mask'), assets.texture('moon'), this.loadSky()]);
    this.earth = createEarth(day, mask, quality.atmosphereSteps, quality.level !== 'low');
    if (this.ctx.reducedMotion) this.earth.lightning.value = 0;
    this.earth.mesh.scale.setScalar(R);
    this.planets = [this.earth];
    this.moon = createMoon(moon);
    this.moon.scale.setScalar(MOON.radius * 1000);
    await breathe();
    this.ship = createFullShip();
    await breathe();
    this.plumes = shipPlumes();
    this.ship.group.add(this.plumes.group);
    this.glow.position.set(0, 0, -72);
    this.ship.group.add(this.glow);
    this.scene.add(this.earth.mesh, this.moon, this.ship.group);
    await breathe();
    this.scene.environment = environment(renderer, {
      sun: new THREE.Vector3(0.6, 0.7, -0.3), planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.33, planetColor: [0.3, 0.42, 0.62], sunPower: 0,
    });
    await breathe();
    this.shadows(66);
    await breathe();
    this.outside = createEarth(day, mask, quality.atmosphereSteps, false);
    this.outside.lightning.value = 0;
    this.outside.mesh.scale.setScalar(R);
    this.hub = await Hub.create();
    this.inside.add(this.outside.mesh, this.hub.group);
    await breathe();
    this.inside.environment = environment(renderer, { sun: new THREE.Vector3(0, 1, 0), sunPower: 0, space: [0.5, 0.48, 0.45], planet: new THREE.Vector3(0, 0, 1), planetEdge: 0.7, planetColor: [0.4, 0.55, 0.85] });
    this.inside.environmentIntensity = 0.24;
  }

  /** エンジンが止まり、船内のものが浮かぶ */
  private afloat(t: number): Shot {
    const s = this.shot, v = ramp(t, 22, AFLOAT);
    this.indoors = true;
    this.hub.setTime(t - 22);
    const mesh = this.outside.mesh;
    mesh.position.set(0.012, -0.012, 1).normalize().multiplyScalar(lerp(6.4e7, 8.4e7, v));
    mesh.rotation.set(0.35, 1.3 + v * 0.06, 0.2);
    this.outside.sunDirection.set(-0.75, 0.3, -0.6).normalize();
    this.outside.time.value = t;
    s.cut = 3;
    s.control = 'look';
    s.breadth = 0.4;
    s.near = 0.05;
    s.far = 2e8;
    s.position.set(lerp(0.22, 0.02, v), lerp(-0.12, 0.06, v), lerp(-2.7, -2.15, v));
    s.target.set(0.02, 0.02, 1.5);
    s.up.set(Math.sin(lerp(0.16, 0.04, v)), 1, 0).normalize();
    s.fov = 52;
    s.exposure = 1;
    s.bloom = 0.22;
    return s;
  }

  /** 重さのない所には、足場も壁の地図もいらない */
  ground(): Promise<Ground> {
    return Promise.resolve({ height: () => 0, solid: () => false });
  }

  /** 漂う人の目から見た、船の芯の通路 */
  roam(w: Walk): Shot {
    // 浮いているものは、行きつ戻りつ、ゆっくり漂う
    const s = this.update(22 + 3.5 - 3.2 * Math.cos(w.clock * 0.16)), flat = Math.cos(w.pitch);
    w.people = this.hub.people;
    w.folk = this.hub.attend(w);
    s.cut = 93;
    s.up.set(0.05 * Math.sin(w.clock * 0.21), 1, 0).normalize();
    s.position.set(w.x, w.y + 0.012 * Math.sin(w.clock * 0.7), w.z);
    s.target.set(-Math.sin(w.yaw) * flat, Math.sin(w.pitch), -Math.cos(w.yaw) * flat).add(s.position);
    s.fov = 60;
    s.breadth = 0.3;
    s.fade = w.dim * w.dim * (3 - 2 * w.dim);
    w.sight = null;
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.indoors) this.outside.update(camera);
    else super.beforeRender(camera);
  }

  private readonly camA = track([[0, 34, 11, -118], [11, 21, 5, -98]]);
  private readonly camC = track([[AFLOAT, -74, 26, 128], [40, -128, 34, 176]]);
  private readonly distance = curve([[AFLOAT, Math.log(4e7)], [34, Math.log(3.2e8)], [40, Math.log(9.5e8)]]);

  update(t: number): Shot {
    const s = this.shot;
    this.indoors = false;
    s.control = 'orbit';
    s.up.set(0, 1, 0);
    const burn = smooth(t, 1.6, 2.6) * (1 - smooth(t, 20.5, 21.8));
    const flicker = 1 + 0.05 * Math.sin(t * 47) + 0.04 * Math.sin(t * 31.3);
    for (const p of this.plumes.list) {
      p.power.value = burn * flicker * (t < 11 ? 0.17 : 0.55);
      p.time.value = t;
    }
    this.plumes.group.visible = burn > 0.001;
    this.glow.intensity = burn * (t < 11 ? 700 : 2400) * flicker;
    this.ship.setTime(60 + t);
    this.sky.setOrientation(t < 22 ? STAR_TILT : GALAXY);
    this.sky.brightness.value = t < 22 ? 0.25 : 0.8;
    s.near = 1;
    s.bloom = 0.42;
    s.shake = 0;
    s.fade = smooth(1 - t, 0.4, 1) + 0.999 * Math.max(smooth(t, 21.3, 22) * (1 - smooth(t, 22, 23)), 1 - Math.min(1, Math.abs(t - AFLOAT) / 0.7));
    this.earth.time.value = t;

    if (t < 22) {
      this.moon.visible = false;
      const alt = 400_000 + 90_000 * ramp(t, 2, 22) ** 2;
      this.earth.mesh.position.set(0, -R - alt, 0);
      // インド洋の雲の上を通る
      this.earth.mesh.quaternion.copy(groundTrack(70, -2, 50, t * 0.012));
      this.scene.environmentIntensity = 0.75;
      s.far = 4e7;
      s.exposure = 0.95;
      if (t < 11) {
        this.ship.group.position.set(0, 0, 0);
        this.setSun(new THREE.Vector3(0.62, 0.62, 0.34));
        s.cut = 0;
        s.breadth = 0.8;
        this.camA(t, s.position);
        s.target.set(0, 0, -52);
        s.fov = 44;
        s.shake = 0.07 * burn;
      } else {
        // カメラの前を船が追い越していく
        const u = t - 11;
        const z = -210 + 9 * u + 3.1 * u * u;
        this.ship.group.position.set(0, 0, z);
        this.setSun(new THREE.Vector3(0.62, 0.62, 0.34), this.ship.group.position);
        s.cut = 1;
        s.breadth = undefined;
        s.position.set(96, 34, 62);
        s.target.set(0, 0, z * 0.94 + 6);
        s.fov = lerp(44, 34, ease(ramp(t, 15, 22)));
        s.shake = 0.12 * burn * smooth(t, 13, 17);
      }
      return s;
    }

    if (t < AFLOAT) return this.afloat(t);

    // 遠ざかる地球。船の後ろに見える
    const d = Math.exp(this.distance(t));
    this.ship.group.position.set(0, 0, 0);
    const dir = new THREE.Vector3(0.36, -0.13, -1).normalize();
    this.earth.mesh.position.copy(dir).multiplyScalar(d);
    this.earth.mesh.rotation.set(0.35, 1.9 + (t - 22) * 0.12, 0.2);
    this.moon.visible = true;
    // 船は月の軌道のすぐ外を通り、月が画面の左から入ってくる
    this.moon.position.copy(this.earth.mesh.position).addScaledVector(dir, -3.55e8).add(new THREE.Vector3(-2.1e7, 4e6, -1.35e7));
    this.moon.rotation.y = 2.2;
    this.setSun(new THREE.Vector3(-0.95, 0.32, 0.12));
    this.scene.environmentIntensity = 0.12;
    s.cut = 2;
    s.breadth = 0.68;
    s.far = 3e9;
    s.exposure = 1.05;
    this.camC(t, s.position);
    s.target.set(22, -6, -40);
    s.fov = 36;
    return s;
  }
}
