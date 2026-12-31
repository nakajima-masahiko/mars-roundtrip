import * as THREE from 'three/webgpu';
import { breathe, curve, ease, lerp, ramp, smooth, track } from '../core/math';
import { Cabin } from '../objects/cabin';
import { EntryGlow } from '../objects/effects';
import { environment } from '../objects/env';
import { createMars, type Planet } from '../objects/planet';
import { createShip, type Ship } from '../objects/ship';
import { PAD, loadCraters } from '../objects/terrain';
import { createLander, type Lander } from '../objects/vehicles';
import { marsSite, restHeight, type MarsSite } from './site';
import { SpaceScene } from './space';
import type { Shot } from './types';

const R = 3_389_500;
/** 突入の途中で、操縦席の中へ切り替える時刻 */
const INSIDE = 18.6;

/** 場面5: 降下と着陸。切り離し、大気圏突入、逆噴射、接地 */
export class LandingScene extends SpaceScene {
  private mars!: Planet;
  private ship!: Ship;
  private lander!: Lander;
  private glow!: EntryGlow;
  private site!: MarsSite;
  private readonly entryLight = new THREE.PointLight(0xffa060, 0, 60, 1.4);
  private onGround = false;
  private readonly inside = new THREE.Scene();
  private cabin!: Cabin;
  private indoors = false;

  async load(): Promise<void> {
    const { assets, quality, renderer } = this.ctx;
    const [color, relief] = await Promise.all([assets.texture('mars_color'), assets.texture('mars_relief'), this.loadSky()]);
    await loadCraters();
    this.mars = createMars({ color, relief }, quality.atmosphereSteps);
    this.mars.mesh.scale.setScalar(R);
    this.planets = [this.mars];
    await breathe();
    this.ship = createShip();
    await breathe();
    this.lander = createLander();
    // 耐熱面（-z）を進行方向（+z）へ向けるため、突入の光を逆向きに重ねる
    this.glow = new EntryGlow({ radius: 5, tail: 1.9, length: 13 }, 58, [3.4, 1.75, 0.95], [1.5, 0.36, 0.09]);
    this.glow.group.rotation.y = Math.PI;
    this.lander.group.add(this.glow.group, this.entryLight);
    this.entryLight.position.set(0, 0, -7);
    this.scene.add(this.mars.mesh, this.ship.group, this.lander.group);
    await breathe();
    this.scene.environment = environment(renderer, {
      sun: new THREE.Vector3(1, 0.4, 0), planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.28, planetColor: [0.5, 0.28, 0.16], sunPower: 0,
    });
    await breathe();
    this.shadows(60);
    this.cabin = await Cabin.create();
    await breathe();
    this.inside.add(this.cabin.group);
    this.inside.environment = environment(renderer, { sun: new THREE.Vector3(0, 0, 1), sunPower: 0, space: [0.13, 0.14, 0.16], planet: new THREE.Vector3(0, 0, 1), planetEdge: 0.8, planetColor: [1.1, 0.45, 0.16] });
    await breathe();
    this.site = await marsSite(this.ctx);
  }

  override get views(): THREE.Scene[] {
    return [this.scene, this.inside, this.site.scene];
  }

  override get active(): THREE.Scene {
    return this.onGround ? this.site.scene : this.indoors ? this.inside : this.scene;
  }

  private readonly camA = track([[0, 17, 9, 34], [12, 26, 7, 21]]);
  private readonly camB = track([[12, 27, 8, 16], [26, 19, 3, 27]]);
  /** 着陸場からの高さ（m） */
  private readonly height = curve([[26, 2300], [31, 1450], [36, 720], [40, 270], [44, 118], [47.5, 44], [50.5, 11], [52.5, 1.6], [53.4, 0], [60, 0]]);

  update(t: number): Shot {
    const s = this.shot;
    s.up.set(0, 1, 0);
    s.pitch = [-1.2, 1.2];
    s.floor = undefined;
    s.control = 'orbit';
    s.shake = 0;
    s.fade = Math.max(smooth(1 - t, 0, 1), 1 - Math.min(1, Math.abs(t - 12) / 0.7), 1 - Math.min(1, Math.abs(t - INSIDE) / 0.3), 1 - Math.min(1, Math.abs(t - 26) / 0.7), 1 - Math.min(1, Math.abs(t - 40) / 0.4), 1 - Math.min(1, Math.abs(t - 47) / 0.35), smooth(t, 59.2, 60));
    this.onGround = t >= 26;
    this.indoors = t >= INSIDE && t < 26;
    s.breadth = undefined;
    if (this.onGround) return this.descend(t, s);

    const mesh = this.mars.mesh;
    s.near = 0.5;
    s.far = 3e7;
    const entry = smooth(t, 12.5, 15) * (1 - smooth(t, 24, 26) * 0.75);
    this.glow.group.visible = t >= 12 && entry > 0.001;
    this.glow.time.value = t;
    this.glow.power.value = entry * (1 + 0.07 * Math.sin(t * 41) + 0.05 * Math.sin(t * 67));
    this.entryLight.intensity = t < 12 ? 0 : entry * 260 * (1 + 0.1 * Math.sin(t * 53));
    this.lander.setLegs(0);
    this.ship.group.visible = t < 12;
    this.ship.setTime(t);
    this.sun.intensity = 2.7;
    if (t < 12) {
      // 往還船から離れる
      mesh.position.set(0, -R - 260_000, 0);
      mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.1 - t * 0.006).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.4, 0.5)));
      this.setSun(new THREE.Vector3(0.7, 0.5, 0.35));
      const gap = 5 + 0.6 * t + 0.16 * t * t;
      this.lander.group.position.set(0, 0, 0);
      this.lander.group.rotation.set(Math.PI, 0, 0.3);
      this.ship.group.position.set(0, 0, -13 - 58 - gap);
      this.scene.environmentIntensity = 0.65;
      this.sky.brightness.value = 0.3;
      s.cut = 0;
      this.camA(t, s.position);
      s.target.set(0, 1, lerp(-9, -14, t / 12));
      s.fov = 48;
      s.exposure = 1.05;
      s.bloom = 0.3;
      this.readout = { altitudeOf: '火星', altitudeKm: 260 };
      return s;
    }
    // 突入。機体は少し傾けて、耐熱面で受ける
    const u = ramp(t, 12, 26);
    const alt = lerp(118_000, 46_000, u);
    mesh.position.set(0, -R - alt, 0);
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.0 - t * 0.02).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.4, 0.5)));
    this.setSun(new THREE.Vector3(-0.35, 0.16, 0.9));
    this.sun.intensity = 1.5;
    this.lander.group.position.set(0, 0, 0);
    this.lander.group.rotation.set(Math.PI - 0.28 + 0.012 * Math.sin(t * 5.1), 0.02 * Math.sin(t * 3.7), 0);
    this.scene.environmentIntensity = 0.3;
    this.sky.brightness.value = 0.5;
    s.cut = 1;
    this.camB(t, s.position);
    s.target.set(0, 1.5, -7);
    s.fov = 52;
    s.exposure = 1;
    s.bloom = 0.32;
    s.shake = 0.05 * entry;
    this.readout = { altitudeOf: '火星', altitudeKm: alt / 1000, speedKmS: lerp(5.6, 2.4, ease(u)) };
    if (this.indoors) {
      const v = ramp(t, INSIDE, 26);
      this.cabin.power.value = lerp(1, 0.3, ease(ramp(v, 0.55, 1))) * (1 + 0.07 * Math.sin(t * 41));
      this.cabin.setTime(t, lerp(1, 0.55, v), u * 0.8);
      this.inside.environmentIntensity = 0.3;
      s.cut = 5;
      s.control = 'look';
      s.breadth = 0.35;
      s.near = 0.05;
      s.far = 50;
      s.position.set(lerp(0.22, 0.05, v), 1.82, lerp(-2.0, -1.55, v));
      s.target.set(0, 1.4, 1.4);
      s.fov = 50;
      s.exposure = 1.1;
      s.bloom = 0.3;
      s.shake = 0.012 * lerp(1, 0.5, v);
    }
    return s;
  }

  private descend(t: number, s: Shot): Shot {
    const { site } = this;
    const h = Math.max(0, this.height(t));
    const rest = restHeight(site);
    const body = site.lander.body;
    site.lander.ladder.visible = false;
    const sway = smooth(h, 20, 400);
    const drift = smooth(h, 0, 2300);
    body.visible = true;
    body.position.set(PAD.x - 900 * drift ** 1.4, rest + h, PAD.z + 260 * drift ** 1.4);
    body.rotation.set(0.05 * sway * Math.sin(t * 0.9), 0.6, -0.16 * sway + 0.03 * sway * Math.sin(t * 1.3));
    site.lander.setLegs(smooth(t, 40.5, 43.5));
    const on = smooth(t, 26.4, 27.4) * (1 - smooth(t, 53.2, 53.7));
    const flick = 1 + 0.06 * Math.sin(t * 43) + 0.05 * Math.sin(t * 71);
    site.lander.plumes.group.visible = on > 0.001;
    for (const p of site.lander.plumes.list) {
      p.power.value = on * flick * 0.85;
      p.time.value = t;
    }
    site.air.set(36, 118, 0, t < 40 ? body.position.clone().setY(body.position.y - 20) : new THREE.Vector3(PAD.x, site.padY, PAD.z));
    // 地面に近づくほど砂が舞う
    const kick = smooth(150 - h, 0, 120) * (1 - smooth(t, 53.5, 58.5));
    site.blast.mesh.visible = kick > 0.001;
    site.blast.gain.value = kick;
    site.blast.time.value = t;
    site.storm.mesh.visible = site.trail.mesh.visible = false;
    site.sky.brightness.value = 0;
    site.evening.visible = false;
    for (const d of site.devils) d.mesh.visible = false;
    site.drone.group.visible = false;
    site.scene.environmentIntensity = 0.4;
    site.base.setGrow(1);
    site.base.dish.rotation.set(-0.7, 2.2, 0);
    site.crew.forEach((c) => (c.group.visible = false));
    site.gardeners.forEach((c) => (c.group.visible = false));
    site.rover.group.position.set(58, site.field.at(58, -34), -34);
    site.rover.group.rotation.set(0, 1.9, 0);

    s.near = 0.4;
    s.far = 100_000;
    s.exposure = 0.95;
    s.bloom = 0.4;
    this.readout = { altitudeOf: '火星', altitudeKm: h / 1000 };
    if (t < 40) {
      // 機体の斜め上から見る。目指す基地と着陸場が、向こうの足もとで大きくなっていく
      s.cut = 2;
      const k = ramp(t, 26, 40);
      const goal = new THREE.Vector3(PAD.x * 0.6, rest, PAD.z * 0.6);
      const down = Math.atan2(h, Math.max(1, goal.x - body.position.x));
      const pitch = Math.min(down - 0.2, 1.18), rise = pitch - 0.17;
      const a = lerp(2.75, 3.0, ease(k));
      const away = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      s.position.copy(body.position).addScaledVector(away, 41 * Math.cos(rise)).add(new THREE.Vector3(0, 3 + 41 * Math.sin(rise), 0));
      s.target.copy(s.position).addScaledVector(away, -41 * Math.cos(pitch)).add(new THREE.Vector3(0, -41 * Math.sin(pitch), 0));
      s.fov = 50;
      s.shake = 0.03;
      return s;
    }
    if (t < 47) {
      // 基地ごしに、降りてくる機体を見る
      s.cut = 3;
      const k = ramp(t, 40, 47);
      s.position.set(-46 + 5 * k, 0, 40 - 4 * k);
      s.position.y = site.field.at(s.position.x, s.position.z) + 6 + 1.5 * k;
      const d = Math.hypot(body.position.x - s.position.x, body.position.z - s.position.z);
      const el = Math.atan2(rest + h - s.position.y, d);
      s.target.set(body.position.x, s.position.y + Math.tan(Math.max(0.07, el * 0.55 - 0.02)) * d, body.position.z);
      s.fov = 50;
      s.floor = (x, z) => site.field.at(x, z) + 0.8;
      s.pitch = [-1.4, 1.2];
      return s;
    }
    // 着陸場のそばから見上げる
    s.cut = 4;
    const u = ramp(t, 47, 60);
    s.position.set(PAD.x - 66, 0, PAD.z + 38);
    s.position.x += 9 * u;
    s.position.y = site.field.at(s.position.x, s.position.z) + 2.2;
    const look = Math.min(h, 330);
    s.target.set(lerp(body.position.x, PAD.x, 0.4), rest + look * 0.93 + 4, lerp(body.position.z, PAD.z, 0.4));
    s.fov = lerp(46, 30, smooth(t, 47, 55));
    s.shake = 0.05 * smooth(220 - h, 0, 200) * (1 - smooth(t, 53, 54));
    s.floor = (x, z) => site.field.at(x, z) + 0.8;
    s.pitch = [-1.4, 1.2];
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.indoors) return;
    if (this.onGround) this.site.prepare(camera);
    else super.beforeRender(camera);
  }
}
