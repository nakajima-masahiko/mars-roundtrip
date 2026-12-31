import * as THREE from 'three/webgpu';
import { breathe, ease, lerp, ramp, smooth, track } from '../core/math';
import { Cupola } from '../objects/cupola';
import { createCrew, type Crew } from '../objects/crew';
import { EntryGlow, Particles } from '../objects/effects';
import { environment } from '../objects/env';
import { Gulls } from '../objects/gulls';
import { EarthSea, waveHeight, waveNormal } from '../objects/ocean';
import { createEarth, groundTrack, type Planet } from '../objects/planet';
import { StarSky } from '../objects/stars';
import { SystemMap } from '../objects/systemmap';
import { NOSE_Z, createShip, type Ship } from '../objects/ship';
import { createCapsule, createParachutes, createRecoveryShip, createTender } from '../objects/vehicles';
import { vec3 } from 'three/tsl';
import { STAR_TILT, SpaceScene, galaxyTilt } from './space';
import type { Shot } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

const R = 6_371_000;
const SPLASH = 66;
/** 太陽系の図から、近づく地球へ切り替える時刻 */
const MAP = 7.5;
/** 観測室の窓から地球を見る時刻 */
const WINDOW = 13.5;
/** 夜の海から、突入の光を見上げる時刻 */
const STREAK = 44.5;

const GALAXY = galaxyTilt(new THREE.Vector3(0.6, -0.1, 1), new THREE.Vector3(-0.7, 1, 0));

/** 場面8: 復路と帰還。近づく地球、突入、パラシュート、着水 */
export class ReturnScene extends SpaceScene {
  private earth!: Planet;
  private drift = 0;
  private ship!: Ship;
  private capsule!: THREE.Group;
  private glow!: EntryGlow;
  private readonly entryLight = new THREE.PointLight(0xffb070, 0, 40, 1.3);

  private readonly surface = new THREE.Scene();
  private sea!: EarthSea;
  private seaCapsule!: THREE.Group;
  private chutes!: ReturnType<typeof createParachutes>;
  private splash!: Particles;
  private recovery!: THREE.Group;
  private tender!: ReturnType<typeof createTender>;
  private greeter!: Crew;
  private hatch!: THREE.Group;
  private lid!: THREE.Group;
  private gulls!: Gulls;
  private readonly seaSun = new THREE.DirectionalLight(0xffc890, 3.2);
  private atSea = false;
  private seaSky!: StarSky;

  private readonly inside = new THREE.Scene();
  private cupola!: Cupola;
  private outside!: Planet;
  private indoors = false;
  private map!: SystemMap;
  private charted = false;

  async load(): Promise<void> {
    const { assets, quality, renderer } = this.ctx;
    const [day, mask, mars, mapSky, insideSky, seaSky] = await Promise.all([
      assets.texture('earth_day'), assets.texture('earth_mask'), assets.texture('mars_color'), StarSky.load(assets), StarSky.load(assets), StarSky.load(assets), this.loadSky(),
    ]);
    this.map = new SystemMap(mapSky, { earth: day, mars }, true);
    await breathe();
    this.earth = createEarth(day, mask, quality.atmosphereSteps, quality.level !== 'low');
    // 突入の場面では、地平線の雷が船の光と紛らわしい
    this.earth.lightning.value = 0;
    this.earth.mesh.scale.setScalar(R);
    this.planets = [this.earth];
    await breathe();
    this.ship = createShip();
    this.capsule = createCapsule();
    this.glow = new EntryGlow({ radius: 2.5, tail: 0.9, length: 3.4 }, 40, [4.2, 2.6, 1.7], [1.9, 0.52, 0.16]);
    this.capsule.add(this.glow.group, this.entryLight);
    this.entryLight.position.set(0, 0, 4);
    this.scene.add(this.earth.mesh, this.ship.group, this.capsule);
    await breathe();
    this.scene.environment = environment(renderer, {
      sun: new THREE.Vector3(1, 0.4, 0), planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.3, planetColor: [0.32, 0.44, 0.64], sunPower: 0,
    });
    await breathe();
    this.shadows(66);

    await breathe();
    this.outside = createEarth(day, mask, quality.atmosphereSteps, quality.level !== 'low');
    this.outside.lightning.value = 0;
    this.outside.mesh.scale.setScalar(R);
    insideSky.setOrientation(STAR_TILT);
    insideSky.brightness.value = 0.8;
    this.cupola = await Cupola.create();
    this.cupola.glow.color.set(0x8fb8ff);
    this.inside.add(insideSky.group, this.outside.mesh, this.cupola.group);
    await breathe();
    this.inside.environment = environment(renderer, { sun: new THREE.Vector3(0, 0, 1), sunPower: 0, space: [0.12, 0.115, 0.11], planet: new THREE.Vector3(0, 0, 1), planetEdge: 0.85, planetColor: [0.5, 0.72, 1.1] });

    await breathe();
    this.sea = new EarthSea(quality.level);
    this.seaCapsule = new THREE.Group();
    const c = createCapsule();
    c.rotation.x = Math.PI / 2;
    this.seaCapsule.add(c);
    await breathe();
    // 頭頂のハッチと、そこから身を乗り出す乗員
    this.greeter = createCrew({ suit: 0xd8622c, trim: 0xe8e4da, skin: 0xe0b290, hair: 0x2a1a12, long: true });
    this.greeter.group.children[1]!.visible = false;
    this.hatch = new THREE.Group();
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.02, 32), new THREE.MeshStandardNodeMaterial({ color: 0x0c0d0f, roughness: 0.9 }));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 10, 36), new THREE.MeshStandardNodeMaterial({ color: 0x6d7074, roughness: 0.4, metalness: 0.6 }));
    rim.rotation.x = Math.PI / 2;
    this.lid = new THREE.Group();
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.09, 32), new THREE.MeshStandardNodeMaterial({ color: 0xc9c6be, roughness: 0.5 }));
    lid.position.set(0, 0.04, 0.55);
    lid.castShadow = true;
    this.lid.add(lid);
    this.lid.position.set(0, 0.04, -0.55);
    this.hatch.add(hole, rim, this.lid);
    this.hatch.position.y = 3.31;
    this.seaCapsule.add(this.greeter.group, this.hatch);
    this.gulls = new Gulls([
      { radius: 11, height: 8.6, speed: 6.2, phase: 0.4, x: -6, z: 14, beat: 13.1 },
      { radius: 15, height: 11.2, speed: 7, phase: 2.3, x: 2, z: 20, beat: 12.2 },
      { radius: 9, height: 6.4, speed: -5.6, phase: 4.1, x: -12, z: 10, beat: 14.3 },
      { radius: 20, height: 13.5, speed: 7.6, phase: 5.2, x: -8, z: 34, beat: 11.7 },
      { radius: 24, height: 10, speed: -7.2, phase: 1.2, x: 14, z: 40, beat: 12.9 },
    ]);
    await breathe();
    this.chutes = createParachutes();
    await breathe();
    this.recovery = createRecoveryShip();
    await breathe();
    this.tender = createTender();
    await breathe();
    this.splash = new Particles({
      count: Math.round(1300 * quality.density), seed: 21, color: [0.92, 0.83, 0.8], opacity: 0.4,
      motion: (r: any, time: any) => {
        const t = time.sub(r.x.mul(0.35)).max(0);
        const a = r.y.mul(Math.PI * 2);
        const v = r.z.mul(5.5).add(1.2);
        // 王冠のように立ち上がるしぶき。外へ飛ぶものほど低い
        const up = r.w.mul(r.w).mul(9).add(4.5).mul(r.z.mul(0.45).oneMinus()).add(2);
        return {
          position: vec3(a.cos().mul(t.mul(v).add(2.2)), t.mul(up).sub(t.mul(t).mul(4.4)), a.sin().mul(t.mul(v).add(2.2))),
          size: t.mul(r.x.mul(r.x).mul(0.8).add(0.05)).add(r.x.mul(0.16)).add(0.05),
          alpha: t.smoothstep(0, 0.1).mul(t.smoothstep(2.8, 1.1)),
        };
      },
    });
    this.seaSky = seaSky;
    seaSky.setOrientation(STAR_TILT);
    seaSky.brightness.value = 0.55;
    this.surface.add(seaSky.group);
    const s = this.seaSun;
    s.castShadow = true;
    s.shadow.mapSize.setScalar(1024);
    Object.assign(s.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 200 });
    s.shadow.normalBias = 0.03;
    this.surface.add(this.sea.group, this.seaCapsule, this.chutes.group, this.splash.mesh, this.recovery, this.tender.group, this.gulls.group, s, s.target);
    this.surface.environment = environment(renderer, {
      sun: new THREE.Vector3(-0.5, 0.2, 0.85), sunPower: 0, space: [0.36, 0.42, 0.55], sunColor: [1, 0.6, 0.35], planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.02, planetColor: [0.05, 0.09, 0.12],
    });
  }

  override get views(): THREE.Scene[] {
    return [this.map.scene, this.scene, this.inside, this.surface];
  }

  override get active(): THREE.Scene {
    return this.charted ? this.map.scene : this.atSea ? this.surface : this.indoors ? this.inside : this.scene;
  }

  private readonly camA = track([[MAP, -92, 40, -188], [WINDOW + 2, -62, 30, -164]]);
  private readonly camB = track([[22, 17, 20, 80], [34, 12, 33, 92]]);
  private readonly camC = track([[34, 13, 4, 3], [51, 10, 1.2, 8]]);

  update(t: number, day: number): Shot {
    const s = this.shot;
    s.up.set(0, 1, 0);
    s.pitch = [-1.2, 1.2];
    s.shake = 0;
    s.floor = undefined;
    s.control = 'orbit';
    s.breadth = s.narrow = undefined;
    s.note = undefined;
    s.dolly = 0;
    this.charted = t < MAP;
    if (this.charted) {
      this.atSea = this.indoors = false;
      s.cut = 7;
      s.fade = Math.max(smooth(1.4 - t, 0, 1.4), smooth(t, MAP - 0.8, MAP));
      this.readout = {};
      this.map.update(t, day, s);
      return s;
    }
    this.indoors = t >= WINDOW && t < 22;
    if (this.indoors) {
      s.fade = Math.max(...[WINDOW, 22].map((c) => 1 - Math.min(1, Math.abs(t - c) / 0.8)));
      this.atSea = false;
      return this.window(t, s);
    }
    s.fade = Math.max(...[MAP, WINDOW, 22, 34, STREAK, 51].map((c) => 1 - Math.min(1, Math.abs(t - c) / 0.8)));
    this.atSea = t >= 51;
    if (this.atSea) return this.home(t, s);
    if (t >= STREAK) {
      this.atSea = true;
      return this.streak(t, s);
    }

    const mesh = this.earth.mesh;
    this.earth.time.value = t;
    s.near = 0.5;
    this.sky.setOrientation(t < 22 ? GALAXY : STAR_TILT);
    this.ship.group.visible = t < 34;
    this.ship.setTime(t);
    this.glow.group.visible = false;
    this.entryLight.intensity = 0;
    this.sun.intensity = 3.3;
    this.sun.color.setRGB(1, 0.95, 0.88);
    if (t < 22) {
      const k = ramp(t, MAP - 0.5, WINDOW + 1);
      const d = Math.exp(lerp(Math.log(2.4e9), Math.log(5.5e7), 0.35 * k + 0.65 * ease(k)));
      mesh.position.copy(new THREE.Vector3(0.2, 0.03, 1).normalize().multiplyScalar(d));
      mesh.rotation.set(0.41, 3.4 + t * 0.02, 0);
      this.setSun(new THREE.Vector3(-0.85, 0.3, -0.3));
      this.ship.group.position.set(0, 0, 0);
      this.capsule.position.set(0, 0, NOSE_Z + 3.2);
      this.capsule.rotation.set(0, 0, 0);
      this.scene.environmentIntensity = 0.12;
      this.sky.brightness.value = 1;
      s.cut = 0;
      s.far = 5e9;
      this.camA(t, s.position);
      s.target.set(12, 4, 40);
      s.fov = 38;
      s.exposure = 1.1;
      s.bloom = 0.35;
      this.readout = {};
      return s;
    }
    s.far = 5e7;
    if (t < 34) {
      // カプセルが機首を離れる
      const u = t - 22;
      const gap = 0.35 * u + 0.12 * u * u;
      mesh.position.set(-600_000, -R - 500_000, -4_300_000);
      this.setSun(new THREE.Vector3(0.75, 0.42, 0.42), new THREE.Vector3(0, 0, 30));
      this.ship.group.position.set(0, 0, 0);
      this.capsule.position.set(0, 0, NOSE_Z + 3.2 + gap);
      this.capsule.rotation.set(0, 0, 0.02 * u);
      this.scene.environmentIntensity = 0.6;
      this.sky.brightness.value = 0.4;
      s.cut = 1;
      this.drift = -0.35 + (t - 28) * 0.004;
      this.camB(t, s.position);
      s.target.set(0, 0, NOSE_Z + 2 + gap * 0.75);
      s.fov = 50;
      s.exposure = 1.05;
      s.bloom = 0.3;
      this.readout = { altitudeOf: '地球', altitudeKm: 1900 - u * 60 };
      return s;
    }
    // 夜の側から突入する
    const u = ramp(t, 34, 51);
    const entry = smooth(t, 34.8, 38) * (1 - smooth(t, 48, 51) * 0.7);
    const alt = lerp(122_000, 48_000, ease(u));
    mesh.position.set(0, -R - alt, 0);
    // 日本海の上から本州の街明かりを横に見て、太平洋へ抜ける（向きは beforeRender で決める）。向こうの水平線は夜明け前
    this.drift = u * 0.028;
    const e = lerp(-0.232, -0.2, u);
    this.setSun(new THREE.Vector3(-Math.cos(e), Math.sin(e), 0.22));
    this.sun.intensity = 0;
    this.capsule.position.set(0, 0, 0);
    this.capsule.rotation.set(0.3 + 0.012 * Math.sin(t * 6.3), 0.02 * Math.sin(t * 4.1), t * 0.03);
    this.glow.group.visible = entry > 0.001;
    this.glow.time.value = t;
    this.glow.power.value = entry * (1 + 0.08 * Math.sin(t * 47) + 0.06 * Math.sin(t * 73));
    this.entryLight.intensity = entry * 130 * (1 + 0.12 * Math.sin(t * 59));
    this.scene.environmentIntensity = 0.06;
    this.sky.brightness.value = 0.9;
    s.cut = 2;
    this.camC(t, s.position);
    s.target.set(0, 0.4, -3.2);
    s.fov = 54;
    s.exposure = 1.05;
    s.bloom = 0.35;
    s.shake = 0.035 * entry;
    this.readout = { altitudeOf: '地球', altitudeKm: alt / 1000, speedKmS: lerp(11.6, 2.2, ease(ramp(t, 37, 51))) };
    return s;
  }

  /** 夜明け前の海。迎えの船の上を、帰ってくる光が横切る */
  private streak(t: number, s: Shot): Shot {
    const sea = this.sea, u = ramp(t, STREAK, 51);
    sea.time.value = t;
    sea.night.value = 1;
    sea.day.value = 0;
    sea.sunDir.value.set(-0.42, 0.03, 0.9).normalize();
    sea.foam.value = sea.wake.value = 0;
    this.seaSky.group.visible = true;
    for (const o of [this.seaCapsule, this.chutes.group, this.splash.mesh, this.gulls.group]) o.visible = false;
    // 左の高い空から、右の水平線へ
    const az = lerp(0.62, -0.5, u), el = lerp(0.62, 0.2, u);
    const dir = (a: number, e: number) => new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    const head = dir(az, el);
    const back = dir(az + 0.08, el + 0.028).sub(head);
    back.addScaledVector(head, -back.dot(head)).normalize();
    sea.meteor.value.set(head.x, head.y, head.z, smooth(u, 0.03, 0.16) * (1 - 0.6 * smooth(u, 0.8, 1)) * (1 + 0.08 * Math.sin(t * 31)));
    sea.tail.value.set(back.x, back.y, back.z, lerp(0.2, 0.75, smooth(u, 0.05, 0.6)));
    const boat = this.tender.group;
    boat.visible = true;
    boat.position.set(3.4, waveHeight(3.4, 9, t) - 0.14, 9);
    boat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), waveNormal(3.4, 9, t).lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.5, 0)));
    this.tender.crew[1]!.wave(t, smooth(u, 0.45, 0.6));
    this.recovery.visible = true;
    this.recovery.position.set(-62, 0.5 * Math.sin(t * 0.7), 150);
    this.recovery.rotation.set(0.012 * Math.sin(t * 0.62), -1.15, 0.02 * Math.sin(t * 0.5));
    this.seaSun.target.position.set(0, 0, 9);
    this.seaSun.position.copy(head).multiplyScalar(90).add(this.seaSun.target.position);
    this.seaSun.target.updateMatrixWorld();
    this.seaSun.intensity = 0.35 * sea.meteor.value.w;
    this.seaSun.color.setRGB(1, 0.72, 0.5);
    this.surface.environmentIntensity = 0.07;
    s.cut = 6;
    s.near = 0.3;
    s.far = 60_000;
    s.position.set(0, waveHeight(0, 0, t) * 0.5 + 2.6, 0);
    s.target.set(lerp(1.2, -0.6, ease(u)), s.position.y + lerp(3.7, 3.1, ease(u)), 14);
    s.floor = (x, z) => waveHeight(x, z, t) + 0.6;
    s.fov = 58;
    s.exposure = 1.2;
    s.bloom = 0.4;
    this.readout = { altitudeOf: '地球', altitudeKm: lerp(122, 48, ease(ramp(t, 34, 51))), speedKmS: lerp(11.6, 2.2, ease(ramp(t, 37, 51))) };
    return s;
  }

  private home(t: number, s: Shot): Shot {
    const sea = this.sea;
    sea.night.value = sea.meteor.value.w = 0;
    this.seaSky.group.visible = false;
    this.seaCapsule.visible = true;
    sea.time.value = t;
    const el = lerp(0.085, 0.135, ramp(t, 51, 90));
    const dir = new THREE.Vector3(-0.42, Math.tan(el), 0.9).normalize();
    sea.sunDir.value.copy(dir);
    sea.day.value = lerp(0.12, 0.34, ramp(t, 51, 90));
    const down = t < SPLASH;
    const fall = SPLASH - t;
    const float = waveHeight(0, 0, t) - 0.12;
    const dip = down ? 0 : -1.5 * Math.exp(-(t - SPLASH) * 1.7) * Math.cos((t - SPLASH) * 4.4);
    const y = down ? fall * 9.5 + waveHeight(0, 0, SPLASH) - 0.12 : float + dip;
    const c = this.seaCapsule;
    c.position.set(0, y, 0);
    if (down) c.quaternion.setFromEuler(new THREE.Euler(0.09 * Math.sin(t * 1.1), 0.3 + t * 0.04, 0.07 * Math.sin(t * 0.83)));
    else c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), waveNormal(0, 0, t)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05 * Math.sin(t * 1.6), 0.3 + SPLASH * 0.04 + (t - SPLASH) * 0.01, 0.06 * Math.sin(t * 1.2))));

    // 着水後、パラシュートは風下へ倒れて沈む
    const lost = ramp(t, SPLASH, SPLASH + 5);
    this.chutes.open(Math.max(0.02, smooth(t, 51.6, 55.2)) * (1 - 0.35 * lost), t);
    this.chutes.group.position.set(0, y + 3.2, 0);
    this.chutes.group.rotation.set(0.05 * Math.sin(t * 0.8) + lost * 0.35, 0, 0.06 * Math.sin(t * 0.6) + ease(lost) * 1.3);
    this.chutes.group.visible = t > 51.5 && lost < 0.98;
    this.splash.time.value = Math.max(0, t - SPLASH);
    this.splash.mesh.visible = t > SPLASH && t < SPLASH + 3.4;

    sea.foam.value = down ? 0 : Math.exp(-(t - SPLASH) * 0.16);
    sea.foamRadius.value = 2.5 + 5.5 * (1 - Math.exp(-Math.max(0, t - SPLASH) * 0.7));

    // 迎えの船が沖から近づく
    const k = ramp(t, 60, 90);
    this.recovery.visible = t > 62;
    this.recovery.position.set(lerp(-330, -215, k), 0.6 * Math.sin(t * 0.7), lerp(560, 330, k));
    this.recovery.rotation.set(0.012 * Math.sin(t * 0.62), Math.PI + 0.25, 0.02 * Math.sin(t * 0.5));

    // 小舟が乗員を迎えに来て、カプセルのそばで速さを落とす
    const run = (x: number) => {
      const q = 1 - (1 - ramp(x, 68, 88.5)) ** 2.1;
      return new THREE.Vector3(lerp(-96, -7.4, q) - 9 * Math.sin(q * Math.PI), 0, lerp(158, 3.4, q));
    };
    const at = run(t), ahead = run(t + 0.1).sub(at);
    const speed = ahead.length() / 0.1;
    if (speed < 0.05) ahead.copy(run(88.4)).sub(run(88.3));
    ahead.normalize();
    const boat = this.tender.group;
    // ハッチが開き、乗員が顔を出して手を振る。小舟の上からも振り返す
    const rise = ease(ramp(t, 77, 80));
    this.hatch.visible = t > SPLASH;
    this.hatch.rotation.y = 1.15;
    this.lid.rotation.x = -1.95 * ease(ramp(t, 74.5, 77));
    const g = this.greeter;
    g.group.visible = t > 76.5;
    g.group.position.set(0, lerp(1.2, 2.34, rise), 0);
    g.group.rotation.y = lerp(2.3, 2.75, ramp(t, 79, 84)) - c.rotation.y;
    g.wave(t, smooth(t, 80, 81.2));
    this.tender.crew[1]!.wave(t * 0.93 + 1, smooth(t, 81.5, 82.6));
    this.gulls.group.visible = t > 64;
    this.gulls.setTime(t);
    boat.visible = t > 67;
    boat.position.set(at.x, waveHeight(at.x, at.z, t) - 0.14 + Math.min(0.2, speed * 0.015), at.z);
    boat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), waveNormal(at.x, at.z, t).lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize())
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.min(0.13, speed * 0.011) + 0.02 * Math.sin(t * 2.3), Math.atan2(ahead.x, ahead.z), 0.03 * Math.sin(t * 1.7), 'YXZ')));
    sea.boat.value.set(at.x, at.z, ahead.x, ahead.z);
    sea.wake.value = t > 67 ? Math.min(1, speed / 7) : 0;

    this.seaSun.target.position.copy(c.position);
    this.seaSun.position.copy(c.position).addScaledVector(dir, 90);
    this.seaSun.target.updateMatrixWorld();
    this.seaSun.intensity = 3.4;
    this.seaSun.color.setRGB(1, 0.72, 0.46);
    this.surface.environmentIntensity = 0.75;
    s.near = 0.3;
    s.far = 60_000;
    s.exposure = 1.05;
    s.bloom = 0.35;
    s.floor = (x, z) => waveHeight(x, z, t) + 0.6;
    this.readout = down ? { altitudeOf: '地球', altitudeKm: Math.max(0, y) / 1000 } : {};
    if (t < 62) {
      s.cut = 3;
      const a = lerp(-2.3, -1.85, ramp(t, 51, 62));
      s.position.set(Math.cos(a) * 62, y + lerp(6, -10, ramp(t, 51, 62)), Math.sin(a) * 62);
      s.target.set(0, y + 15, 0);
      s.fov = 50;
    } else {
      s.cut = 4;
      const u = ease(ramp(t, 64, 90));
      // 着水の瞬間に視線が急に止まらないように、水面の近くで追う速さをゆるめる
      const h = down ? fall * 9.5 : 0;
      const follow = (h * h) / (h + 12);
      const near = 1 - 0.56 * ease(ramp(t, 63, 71)) - 0.18 * ease(ramp(t, 74, 88));
      s.position.set(lerp(20, 26, u) * near, 0, lerp(-54, -74, u) * near);
      s.position.y = waveHeight(s.position.x, s.position.z, t) * 0.55 + lerp(2.4, 5.2, u);
      s.target.set(lerp(0, -4, u), 1.6 + follow * 0.62 + 4 * (1 - ramp(t, 63, 69)), 0);
      s.fov = lerp(50, 42, u);
    }
    return s;
  }

  /** 行きに火星を見たのと同じ窓から、地球を見る */
  private window(t: number, s: Shot): Shot {
    const u = ramp(t, WINDOW, 22);
    this.cupola.setTime(t + 40, -1);
    this.cupola.glow.intensity = 2.2;
    this.inside.environmentIntensity = 0.16;
    const mesh = this.outside.mesh;
    mesh.position.set(-0.03, 0.035, 1).normalize().multiplyScalar(lerp(2.15e7, 1.85e7, u));
    mesh.quaternion.copy(groundTrack(128, 22, 0, 0)).premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.1, 0.1, -1).normalize()));
    this.outside.sunDirection.set(-0.72, 0.3, -0.62).normalize();
    this.outside.time.value = t;
    s.cut = 5;
    s.control = 'look';
    s.breadth = 0.5;
    s.near = 0.05;
    s.far = 6e7;
    s.position.set(lerp(0.3, -0.1, u), lerp(0.04, 0.1, u), lerp(-3.8, -3.25, u));
    s.target.set(0, 0, 0);
    s.fov = 50;
    s.exposure = 1.05;
    s.bloom = 0.22;
    this.readout = {};
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.charted) {
      this.map.beforeRender(camera);
      return;
    }
    if (this.indoors) {
      this.outside.update(camera);
      return;
    }
    if (this.shot.cut === 1) {
      // カプセルの下に日本列島が見える向き。上が北。縦長の画面では、見える範囲に合わせて手前へずらす
      const tall = smooth(1.5 - camera.aspect, 0, 0.8);
      this.earth.mesh.quaternion.copy(groundTrack(lerp(144, 141, tall), lerp(51, 52, tall), 180, this.drift));
      this.earth.mesh.updateMatrixWorld();
    } else if (this.shot.cut === 2) {
      const tall = smooth(1.5 - camera.aspect, 0, 0.8);
      this.earth.mesh.quaternion.copy(groundTrack(lerp(135, 135.5, tall), lerp(38, 36.6, tall), 70, this.drift));
      this.earth.mesh.updateMatrixWorld();
    }
    if (this.atSea) this.sea.follow(camera);
    else super.beforeRender(camera);
  }
}
