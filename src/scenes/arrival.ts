import * as THREE from 'three/webgpu';
import { breathe, ease, lerp, ramp, smooth, track } from '../core/math';
import { Cupola } from '../objects/cupola';
import type { Plume } from '../objects/effects';
import { environment } from '../objects/env';
import { Tag } from '../objects/label';
import { createFullShip, shipPlumes, type FullShip } from '../objects/fleet';
import { loadCraters } from '../objects/terrain';
import { createMars, createPhobos, groundTrack, type Planet } from '../objects/planet';
import { loadValles, RELIEF } from '../objects/valles';
import { StarSky } from '../objects/stars';
import { STAR_TILT, SpaceScene, galaxyTilt } from './space';
import type { Shot } from './types';

const R = 3_389_500;
const DEG = Math.PI / 180;

/** 惑星に固定した座標で、経度と緯度の方向 */
const dirOf = (lon: number, lat: number) => new THREE.Vector3(
  Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.sin(lat * DEG), -Math.cos(lat * DEG) * Math.sin(lon * DEG),
);

/** フォボスのそばを通る場面が始まる時刻 */
const FLYBY = 11.5;
/** 観測室の場面が始まる時刻 */
const WINDOW = 32;

const GALAXY = galaxyTilt(new THREE.Vector3(-0.5, -0.1, 1), new THREE.Vector3(0.7, 1, 0));

/** 場面4: 火星到着。接近、マリネリス峡谷の上空、軌道投入 */
export class ArrivalScene extends SpaceScene {
  private mars!: Planet;
  private valles!: THREE.Mesh;
  private ship!: FullShip;
  private plumes!: { group: THREE.Group; list: Plume[] };
  private readonly glow = new THREE.PointLight(0xbfd0ff, 0, 160, 1.6);

  private phobos!: THREE.Mesh;
  /** 観測室から見る場面。室内と、窓の外の火星 */
  private readonly inside = new THREE.Scene();
  private cupola!: Cupola;
  private outside!: Planet;
  private indoors = false;

  override get views(): THREE.Scene[] {
    return [this.scene, this.inside];
  }

  override get active(): THREE.Scene {
    return this.indoors ? this.inside : this.scene;
  }

  private readonly phobosTag = new Tag('フォボス', 0.03, '#e8ddd0', 'above');

  async load(): Promise<void> {
    const { assets, quality, renderer } = this.ctx;
    const [color, relief, vallesColor, vallesRelief, insideSky] = await Promise.all([
      assets.texture('mars_color'), assets.texture('mars_relief'), assets.texture('valles_color'), assets.texture('valles_relief'),
      StarSky.load(assets), this.loadSky(), assets.buffer('valles_height.bin'),
    ]);
    await loadCraters();
    this.mars = createMars({ color, relief, vallesColor, vallesRelief }, quality.atmosphereSteps);
    this.mars.mesh.scale.setScalar(R);
    this.planets = [this.mars];
    this.valles = await loadValles(assets, this.mars, quality.level === 'high' ? 1 : 2);
    await breathe();
    this.ship = createFullShip();
    await breathe();
    this.plumes = shipPlumes();
    this.ship.group.add(this.plumes.group, this.glow);
    this.glow.position.set(0, 0, -72);
    await breathe();
    this.phobos = await createPhobos();
    this.phobos.castShadow = this.phobos.receiveShadow = false;
    this.scene.add(this.mars.mesh, this.ship.group, this.phobos, this.phobosTag.sprite);
    await breathe();
    this.scene.environment = environment(renderer, {
      sun: new THREE.Vector3(1, 0.4, 0), planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.3, planetColor: [0.46, 0.25, 0.14], sunPower: 0,
    });
    await breathe();
    this.shadows(66);
    await breathe();
    this.outside = createMars({ color, relief, vallesColor, vallesRelief }, quality.atmosphereSteps);
    this.outside.mesh.scale.setScalar(R);
    insideSky.brightness.value = 0.5;
    insideSky.setOrientation(STAR_TILT);
    await breathe();
    this.cupola = await Cupola.create();
    this.inside.add(insideSky.group, this.outside.mesh, this.cupola.group);
    await breathe();
    this.inside.environment = environment(renderer, { sun: new THREE.Vector3(0, 0, 1), sunPower: 0, space: [0.1, 0.105, 0.12], planet: new THREE.Vector3(0, -0.4, 1), planetEdge: 0.75, planetColor: [0.95, 0.48, 0.25] });
  }

  private readonly camA = track([[0, 88, 34, -196], [FLYBY, 50, 23, -154]]);
  private readonly camC = track([[41, 84, 58, 118], [60, 138, 74, 40]]);

  update(t: number): Shot {
    const s = this.shot;
    s.near = 1;
    s.control = 'orbit';
    this.sky.setOrientation(t < 20 ? GALAXY : STAR_TILT);
    s.shake = 0;
    s.note = undefined;
    s.bloom = 0.32;
    this.ship.setTime(t);
    this.valles.visible = false;
    this.ship.group.visible = true;
    this.indoors = false;
    this.readout = {};
    const burn = smooth(t, 44, 45) * (1 - smooth(t, 57.5, 58.8));
    const flicker = 1 + 0.05 * Math.sin(t * 47) + 0.04 * Math.sin(t * 31.3);
    this.plumes.group.visible = burn > 0.001;
    for (const p of this.plumes.list) {
      p.power.value = burn * flicker * 0.5;
      p.time.value = t;
    }
    this.glow.intensity = burn * 2600 * flicker;
    s.fade = Math.max(smooth(1.6 - t, 0, 1.6), 1 - Math.min(1, Math.abs(t - FLYBY) / 0.7), smooth(t, 19, 20) * (1 - smooth(t, 20, 21.2)), 1 - Math.min(1, Math.abs(t - WINDOW) / 0.8), smooth(t, 40, 41) * (1 - smooth(t, 41, 42)), smooth(t, 59, 60));
    const mesh = this.mars.mesh;
    this.phobos.visible = t < 20;
    this.phobosTag.opacity = smooth(t, FLYBY + 1.2, FLYBY + 2.2) * (1 - smooth(t, 18.2, 19));

    if (t >= FLYBY && t < 20) return this.flyby(t);
    if (t < 20) {
      // 接近。船の行く手で火星が大きくなる
      const d = Math.exp(lerp(Math.log(2.6e8), Math.log(1.6e7), ease(ramp(t, 0, FLYBY + 1)) * 0.55 + ramp(t, 0, FLYBY + 1) * 0.45));
      this.ship.group.position.set(0, 0, 0);
      mesh.position.copy(new THREE.Vector3(-0.17, 0.05, 1).normalize().multiplyScalar(d));
      mesh.rotation.set(0.25, 2.7 + t * 0.012, 0.42);
      // 火星の中心から 9,376 km をまわる月。大きさも距離も実際のとおり
      this.phobos.position.copy(mesh.position).add(new THREE.Vector3(0.27 + t * 0.004, -0.11, -0.95).normalize().multiplyScalar(9.376e6));
      this.phobos.rotation.set(0.3, 1.9 + t * 0.01, 0.2);
      this.phobosTag.sprite.position.copy(this.phobos.position);
      this.setSun(new THREE.Vector3(0.86, 0.34, -0.42));
      this.sun.intensity = 2.5;
      this.scene.environmentIntensity = 0.1;
      this.sky.brightness.value = 0.85;
      s.cut = 0;
      s.breadth = undefined;
      s.far = 1e9;
      this.camA(t, s.position);
      s.target.set(-8, 4, 40);
      s.fov = 38;
      s.exposure = 1.2;
      this.readout = { altitudeOf: '火星', altitudeKm: (d - R) / 1000 };
      return s;
    }

    this.sun.intensity = 2.6;
    if (t >= WINDOW && t < 41) return this.window(t);
    if (t < 41) {
      // 峡谷に沿って東へ
      this.ship.group.visible = false;
      this.valles.visible = true;
      const u = ramp(t, 20, WINDOW) * 0.72;
      const lon = lerp(-88, -62, u), lat = lerp(-9.4, -12.2, u);
      const alt = lerp(150_000, 82_000, ease(u));
      const up = dirOf(lon, lat);
      const north = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y).normalize();
      const east = new THREE.Vector3().crossVectors(north, up).normalize();
      // 真上が y、進行方向（東）が +z になるように惑星を回す
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(north.clone(), up.clone(), east.clone())).invert();
      mesh.quaternion.copy(q);
      mesh.position.set(0, -R, 0);
      this.setSun(new THREE.Vector3(0.74, 0.36, 0.52));
      this.sky.brightness.value = 0.2;
      s.cut = 1;
      s.breadth = undefined;
      s.near = 200;
      s.far = 1.2e7;
      s.position.set(lerp(-34_000, 30_000, u), alt, 0);
      s.target.set(lerp(8_000, 0, u), lerp(-20_000, 0, u), 290_000);
      s.fov = 50;
      s.exposure = 1.12;
      s.note = `地形の高さは${RELIEF}倍に強調表示`;
      this.readout = { altitudeOf: '火星', altitudeKm: alt / 1000 };
      return s;
    }

    // 軌道投入。進行方向と逆に噴く
    const alt = lerp(330_000, 262_000, ramp(t, 41, 60));
    mesh.position.set(0, -R - alt, 0);
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.6 + t * 0.011).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.6, 0.5)));
    this.ship.group.position.set(0, 0, 0);
    const e = lerp(42, 12, ramp(t, 41, 60)) * DEG;
    this.setSun(new THREE.Vector3(Math.cos(e) * 0.55, Math.sin(e), Math.cos(e) * 0.83));
    this.sun.color.setRGB(1, 0.94, 0.86);
    this.scene.environmentIntensity = lerp(0.6, 0.14, ramp(t, 44, 60));
    this.sky.brightness.value = lerp(0.35, 0.8, ramp(t, 44, 60));
    s.cut = 2;
    s.breadth = 0.8;
    s.far = 3e7;
    this.camC(t, s.position);
    s.target.set(0, -12, -16);
    s.fov = 44;
    s.exposure = 1.15;
    s.shake = 0.08 * burn;
    this.readout = { altitudeOf: '火星', altitudeKm: alt / 1000 };
    return s;
  }

  private passing = 0;

  /** 月と火星を置く。縦長の画面（tall が 1）では、上に火星、下に月が来るようにする */
  private arrange(tall: number): void {
    const u = this.passing;
    // 船の横を、いびつな月が毎秒2 km ほどで流れていく
    this.phobos.position.set(lerp(lerp(-15_500, -9_500, u), -3_500, tall), lerp(lerp(-7_500, -5_500, u), lerp(-21_000, -15_500, u), tall), lerp(52_000, 36_000, u));
    this.phobosTag.sprite.position.copy(this.phobos.position).add(new THREE.Vector3(0, 10_500, 0));
    // 火星の中心から 9,376 km。火星は、見かけの直径が42度になる
    this.mars.mesh.position.set(lerp(0.5, 0.12, tall), lerp(0.03, 0.42, tall), 1).normalize().multiplyScalar(9.376e6);
    this.mars.mesh.updateMatrixWorld();
  }

  /** 軌道へ入る前に、火星の月フォボスのそばを通り過ぎる */
  private flyby(t: number): Shot {
    const s = this.shot, u = ramp(t, FLYBY, 20);
    const mesh = this.mars.mesh;
    this.sky.setOrientation(STAR_TILT);
    this.ship.group.position.set(0, 0, 0);
    this.phobos.rotation.set(0.1, 2.74 + 0.16 * u, -0.2);
    this.passing = u;
    this.arrange(0);
    mesh.rotation.set(0.25, 3.0 + t * 0.012, 0.42);
    this.setSun(new THREE.Vector3(0.76, 0.42, -0.34));
    this.sun.intensity = 2.5;
    this.scene.environmentIntensity = 0.1;
    this.sky.brightness.value = 0.6;
    s.cut = 4;
    s.breadth = 0.3;
    s.far = 1e9;
    s.position.set(lerp(-34, -60, u), lerp(52, 38, u), lerp(-230, -262, u));
    s.target.set(lerp(-12, -20, u), 14, 40);
    s.fov = 46;
    s.exposure = 1.2;
    this.readout = { altitudeOf: '火星', altitudeKm: (9.376e6 - R) / 1000 };
    return s;
  }

  /** 観測室の窓から、6人のうちの3人が火星を見る */
  private window(t: number): Shot {
    const s = this.shot;
    const u = ramp(t, WINDOW, 41);
    this.indoors = true;
    this.cupola.setTime(t);
    this.cupola.glow.intensity = 3.2;
    this.inside.environmentIntensity = 0.16;
    // 火星が窓の下半分を占めるように、足元の向きを手前へ傾ける
    const up = new THREE.Vector3(0.16, 0.84, -0.52).normalize();
    const alt = 420_000;
    const mesh = this.outside.mesh;
    mesh.position.copy(up).multiplyScalar(-R - alt);
    mesh.quaternion.copy(groundTrack(-86, -11, 80, u * 0.05)).premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up));
    this.outside.sunDirection.set(0.72, 0.62, 0.12).normalize();
    s.cut = 3;
    s.control = 'look';
    s.breadth = 0.5;
    s.near = 0.05;
    s.far = 1.2e7;
    s.position.set(lerp(-0.34, 0.12, u), lerp(0.02, 0.1, u), lerp(-3.9, -3.3, u));
    s.target.set(0.05, -0.02, 0);
    s.fov = 50;
    s.exposure = 1.1;
    s.bloom = 0.22;
    this.readout = { altitudeOf: '火星', altitudeKm: alt / 1000 };
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.indoors) {
      this.outside.update(camera);
      return;
    }
    if (this.shot.cut === 4) this.arrange(smooth(1.5 - camera.aspect, 0, 0.9));
    super.beforeRender(camera);
    if (this.phobosTag.sprite.visible) this.phobosTag.update(camera);
  }
}
