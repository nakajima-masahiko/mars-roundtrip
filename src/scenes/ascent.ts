import * as THREE from 'three/webgpu';
import { breathe, ease, lerp, ramp, smooth, track } from '../core/math';
import { environment } from '../objects/env';
import { createMars, type Planet } from '../objects/planet';
import { Hub } from '../objects/hub';
import { NOSE_Z, createShip, type Ship } from '../objects/ship';
import { PAD, loadCraters } from '../objects/terrain';
import { LANDER_TOP, createLander, type Lander } from '../objects/vehicles';
import { marsSite, restHeight, type MarsSite } from './site';
import { SpaceScene } from './space';
import type { Shot } from './types';

const R = 3_389_500;
const IGNITE = 5;
/** 船内へ切り替わる時刻 */
const HOME = 41.5;

/** 場面7: 火星出発。離陸と、軌道でのドッキング */
export class AscentScene extends SpaceScene {
  private mars!: Planet;
  private ship!: Ship;
  private lander!: Lander;
  private site!: MarsSite;
  private onGround = true;
  private indoors = false;
  private readonly inside = new THREE.Scene();
  private hub!: Hub;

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
    this.scene.add(this.mars.mesh, this.ship.group, this.lander.group);
    await breathe();
    this.scene.environment = environment(renderer, {
      sun: new THREE.Vector3(1, 0.4, 0), planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.28, planetColor: [0.5, 0.28, 0.16], sunPower: 0,
    });
    await breathe();
    this.shadows(70);
    this.hub = await Hub.create();
    this.inside.add(this.hub.group);
    await breathe();
    this.inside.environment = environment(renderer, { sun: new THREE.Vector3(0, 1, 0), sunPower: 0, space: [0.5, 0.48, 0.45], planet: new THREE.Vector3(0, 0, 1), planetEdge: 0.7, planetColor: [0.62, 0.42, 0.3] });
    this.site = await marsSite(this.ctx);
  }

  override get views(): THREE.Scene[] {
    return [this.scene, this.site.scene, this.inside];
  }

  override get active(): THREE.Scene {
    return this.onGround ? this.site.scene : this.indoors ? this.inside : this.scene;
  }

  private readonly camDock = track([[22, 34, 15, 118], [34, 25, 10, 92], [42, 15, 5, 86]]);

  update(t: number): Shot {
    const s = this.shot;
    s.up.set(0, 1, 0);
    s.control = 'orbit';
    s.shake = 0;
    s.floor = undefined;
    s.pitch = [-1.2, 1.2];
    s.fade = Math.max(smooth(1 - t, 0, 1), 1 - Math.min(1, Math.abs(t - 22) / 0.8), 1 - Math.min(1, Math.abs(t - HOME) / 0.5), 1 - Math.min(1, Math.abs(t - 12) / 0.4), smooth(t, 49, 50));
    s.breadth = undefined;
    this.onGround = t < 22;
    this.indoors = t >= HOME;
    if (this.onGround) return this.liftoff(t, s);
    if (this.indoors) return this.home(t - HOME, s);

    // 往還船の機首へ、着陸船の頭頂をゆっくり近づける
    const gap = 24 * (1 - ease(ramp(t, 22, 38.5))) ** 1.5;
    const mesh = this.mars.mesh;
    mesh.position.set(0, -R - 300_000, 0);
    mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.4 - t * 0.008).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 2.2, 0.4)));
    const e = lerp(0.62, 0.3, ramp(t, 22, 50));
    this.setSun(new THREE.Vector3(Math.cos(e) * 0.72, Math.sin(e), Math.cos(e) * 0.55), new THREE.Vector3(0, 0, 20));
    this.sun.intensity = 2.7;
    this.scene.environmentIntensity = 0.6;
    this.sky.brightness.value = 0.35;
    this.ship.setTime(t);
    this.lander.setLegs(0);
    this.lander.group.rotation.set(Math.PI, 0, 0.3 + 0.1 * (1 - ease(ramp(t, 22, 36))));
    this.lander.group.position.set(0.5 * gap * 0.06, 0.3 * gap * 0.06, NOSE_Z + LANDER_TOP - 0.2 + gap);
    s.near = 0.5;
    s.far = 3e7;
    s.exposure = 1.05;
    s.bloom = 0.32;
    this.readout = { altitudeOf: '火星', altitudeKm: 300 };
    s.cut = 2;
    this.camDock(t, s.position);
    s.target.set(0, 0, lerp(66, 60, ramp(t, 22, 42)));
    s.fov = 46;
    return s;
  }

  /** 結合のあと。留守のあいだ暗かった船内へ、6人が帰ってくる */
  private home(u: number, s: Shot): Shot {
    const power = this.hub.welcome(u), v = ramp(u, 0, 8.5);
    this.inside.environmentIntensity = 0.012 + 0.2 * power;
    s.cut = 3;
    s.control = 'look';
    s.breadth = 0.05;
    s.near = 0.05;
    s.far = 100;
    s.position.set(lerp(-0.2, -0.12, v), lerp(-0.14, -0.06, v), lerp(1.0, 0.55, v));
    s.target.set(0.02, 0, -3);
    s.up.set(Math.sin(lerp(-0.12, -0.03, v)), 1, 0).normalize();
    s.fov = 50;
    s.exposure = 1;
    s.bloom = 0.22;
    this.readout = { altitudeOf: '火星', altitudeKm: 300 };
    return s;
  }

  private liftoff(t: number, s: Shot): Shot {
    const { site } = this;
    const u = Math.max(0, t - IGNITE - 0.8);
    const h = 1.7 * u * u + 0.32 * u ** 3;
    const rest = restHeight(site);
    const body = site.lander.body;
    site.lander.ladder.visible = false;
    body.visible = true;
    body.position.set(PAD.x + 0.012 * h * smooth(h, 80, 900), rest + h, PAD.z);
    body.rotation.set(0, 0.6, -0.1 * smooth(h, 100, 700));
    site.lander.setLegs(1 - smooth(t, 10.5, 13.5));
    const on = smooth(t, IGNITE, IGNITE + 0.6);
    const flick = 1 + 0.06 * Math.sin(t * 43) + 0.05 * Math.sin(t * 71);
    site.lander.plumes.group.visible = on > 0.001;
    for (const p of site.lander.plumes.list) {
      p.power.value = on * flick;
      p.time.value = t;
    }
    site.air.set(13, 98, 0, h < 40 ? new THREE.Vector3(PAD.x, site.padY, PAD.z) : body.position);
    const kick = on * (1 - smooth(h, 40, 150));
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
    site.base.dish.rotation.set(-0.5, 1.4, 0);
    site.crew.forEach((c) => (c.group.visible = false));
    site.gardeners.forEach((c) => (c.group.visible = false));
    site.rover.group.position.set(96, site.field.at(96, -44), -44);
    site.rover.group.rotation.set(0, 1.9, 0);
    s.near = 0.4;
    s.far = 100_000;
    s.exposure = 1.05;
    s.bloom = 0.42;
    s.pitch = [-1.4, 1.2];
    if (t >= 12) {
      // 機体と並んで昇り、遠ざかる基地を見下ろす
      s.cut = 1;
      const k = ramp(t, 12, 22);
      // 基地と機体を結ぶ線の、少し上から見る。基地はいつも機体の向こうの足もとにある
      const down = Math.atan2(h, Math.hypot(PAD.x, PAD.z));
      const pitch = Math.min(down - 0.24, lerp(0.95, 1.12, k)), rise = pitch - 0.17;
      const a = Math.atan2(PAD.z, PAD.x) + lerp(0.3, 0.12, ease(k));
      const away = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      s.position.copy(body.position).addScaledVector(away, 34 * Math.cos(rise)).add(new THREE.Vector3(0, 3 + 34 * Math.sin(rise), 0));
      s.target.copy(s.position).addScaledVector(away, -34 * Math.cos(pitch)).add(new THREE.Vector3(0, -34 * Math.sin(pitch), 0));
      s.fov = 54;
      s.shake = 0.035;
      this.readout = { altitudeOf: '火星', altitudeKm: h / 1000 };
      return s;
    }
    s.cut = 0;
    s.floor = (x, z) => site.field.at(x, z) + 0.8;
    s.position.set(PAD.x - 50 - t * 0.4, 0, PAD.z + 40);
    s.position.y = site.field.at(s.position.x, s.position.z) + 2.6;
    s.target.set(body.position.x, rest + 3 + h * 0.96, PAD.z);
    s.fov = lerp(40, 50, smooth(t, 8, 12));
    s.shake = 0.06 * on * (1 - smooth(h, 100, 700));
    this.readout = { altitudeOf: '火星', altitudeKm: h / 1000 };
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.onGround) this.site.prepare(camera);
    else if (!this.indoors) super.beforeRender(camera);
  }
}
