import * as THREE from 'three/webgpu';
import type { Folk, Ground, Walk } from '../core/walk';
import { breathe, ease, lerp, ramp, smooth, track } from '../core/math';
import { environment } from '../objects/env';
import { createFullShip, type FullShip } from '../objects/fleet';
import { createAstronaut, type Astronaut } from '../objects/base';
import { Berth, PORTHOLE } from '../objects/berth';
import { createCrew, type Crew } from '../objects/crew';
import { createHabitat, FLOOR, SEATS, SPAN, TREADMILL } from '../objects/habitat';
import { Tag } from '../objects/label';
import { RING_RADIUS, RING_SPEED, RING_Z } from '../objects/ship';
import { StarSky } from '../objects/stars';
import { Footing } from '../objects/footing';
import { SystemMap } from '../objects/systemmap';
import { SpaceScene, galaxyTilt } from './space';
import type { SceneContext, Shot } from './types';

/** 角度を ±π に収める */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** 回転居住区の床に立たせる。turn が 0 で進む向き、π/2 で +z の壁を向く */
function stand(g: THREE.Object3D, a: number, z: number, turn: number): void {
  const up = new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0);
  const ahead = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
  const f = ahead.multiplyScalar(Math.cos(turn)).add(new THREE.Vector3(0, 0, Math.sin(turn)));
  g.position.set(Math.cos(a) * FLOOR, Math.sin(a) * FLOOR, z);
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, f), up, f));
}

const GALAXY = galaxyTilt(new THREE.Vector3(0.12, -0.16, -1), new THREE.Vector3(0.55, 1, 0));

/** 「かなた」の外側までのすき間。芯の筒、居住区の輪、行ける範囲の球の、いちばん近いもの */
function hull(x: number, y: number, z: number): number {
  const r = Math.hypot(x, y), end = Math.max(0, z - 80, -72 - z);
  const core = Math.hypot(Math.max(0, r - (z < 12 ? 15 : 6.6)), end) || r - (z < 12 ? 15 : 6.6);
  return Math.min(core, Math.hypot(r - RING_RADIUS, z - RING_Z) - 6.5, 260 - Math.hypot(r, z));
}

/** 地図から、船外の乗員へ切り替える時刻 */
const EVA = 23.5;

/** 場面3: 往路の航行。俯瞰図、居住区の中、星の海を行く船 */
export class CruiseScene extends SpaceScene {
  private map!: SystemMap;
  private ship!: FullShip;
  private readonly inside = new THREE.Scene();
  private insideSky!: StarSky;
  private readonly earthTag = new Tag('地球', 0.03, '#bcd6ff');
  private readonly earthDot: THREE.Mesh;
  /** 夜の個室。窓の外では、星が居住区の回転につれてまわる */
  private readonly night = new THREE.Scene();
  private nightSky!: StarSky;
  private berth!: Berth;
  private readonly nightDot: THREE.Mesh;
  private readonly nightTag = new Tag('地球', 0.034, '#bcd6ff', 'right');
  private walker!: Crew;
  private grower!: Crew;
  private writer!: Crew;
  private readonly diners: Crew[] = [];
  private runner!: Crew;
  private walkerOut!: Astronaut;
  private readonly tether = new THREE.Group();
  private readonly aside = new THREE.Vector3();
  private phase = 0;
  private hab!: THREE.Group;
  private footing: Promise<Ground> | undefined;
  /** 自分で歩くときだけ見せる、通路の両側の続き */
  private readonly beyond: THREE.Object3D[] = [];

  constructor(ctx: SceneContext) {
    super(ctx);
    this.earthDot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.6, 2.4, 4.4) }));
    this.nightDot = new THREE.Mesh(this.earthDot.geometry, this.earthDot.material);
  }

  override get views(): THREE.Scene[] {
    return [this.map.scene, this.inside, this.scene, this.night];
  }

  override get active(): THREE.Scene {
    return this.views[this.phase]!;
  }

  async load(): Promise<void> {
    const { assets, renderer } = this.ctx;
    const [earth, mars, mapSky, insideSky, nightSky] = await Promise.all([
      assets.texture('earth_day'), assets.texture('mars_color'), StarSky.load(assets), StarSky.load(assets), StarSky.load(assets), this.loadSky(),
    ]);
    await breathe();
    this.map = new SystemMap(mapSky, { earth, mars });

    this.insideSky = insideSky;
    insideSky.brightness.value = 4;
    await breathe();
    this.walker = createCrew({ suit: 0x24405c, trim: 0xc8552b, skin: 0xc99473, hair: 0x15110f });
    await breathe();
    this.grower = createCrew({ suit: 0x9aa58e, trim: 0x2f5a63, skin: 0xe0b290, hair: 0x2a1a12, long: true });
    await breathe();
    this.writer = createCrew({ suit: 0x24405c, trim: 0xe0b45a, skin: 0x7c4f36, hair: 0x0d0b0a });
    await breathe();
    // 食卓の二人は、それぞれ器を持っている
    const cup = new THREE.LatheGeometry([[0.001, 0], [0.026, 0], [0.035, 0.07], [0.031, 0.07], [0.025, 0.045], [0.001, 0.045]].map(([r, h]) => new THREE.Vector2(r, h)), 18);
    for (const [look, color] of [[{ suit: 0x9aa58e, trim: 0xc8552b, skin: 0x8a5a3c, hair: 0x1a1210, long: true }, 0xd8642c], [{ suit: 0x24405c, trim: 0x9fb8c4, skin: 0xe2b896, hair: 0x6e6a66 }, 0xe8e2d4]] as const) {
      const c = createCrew(look);
      const mug = new THREE.Mesh(cup, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.45 }));
      mug.position.set(0, -0.3, 0.05);
      mug.rotation.x = 1.5;
      c.hand.add(mug);
      this.diners.push(c);
      this.inside.add(c.group);
      await breathe();
    }
    this.runner = createCrew({ suit: 0xb8b2a4, trim: 0xc8552b, skin: 0xb57f58, hair: 0x120e0c });
    this.inside.add(this.runner.group);
    await breathe();
    const hab = await createHabitat();
    this.hab = hab.group;
    this.inside.add(insideSky.group, hab.group, this.walker.group, this.grower.group, this.writer.group);
    await breathe();
    this.inside.environment = environment(renderer, { sun: new THREE.Vector3(-1, 0, 0), sunPower: 0, space: [0.34, 0.33, 0.31], planet: new THREE.Vector3(-1, 0, 0), planetEdge: 0.1, planetColor: [0.9, 0.86, 0.78] });
    this.inside.environmentIntensity = 0.42;
    for (const [a, i] of [[-0.24, 6], [0.02, 7], [0.3, 6]] as const) {
      const l = new THREE.PointLight(0xffe2c0, i * 0.55, 11, 1.2);
      const r = FLOOR - 1.7;
      l.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      this.inside.add(l);
    }

    await breathe();
    this.ship = createFullShip();
    await breathe();
    this.walkerOut = createAstronaut(true);
    this.walkerOut.pose(0.9, 0.55);
    // 命綱。船体の手すりから、ゆるく弧を描いて腰へつながる
    const line = new THREE.CatmullRomCurve3([[-1.9, 3.9, 33.2], [-3.2, 5.6, 33.4], [-4.3, 6.1, 34.8], [-3.6, 6.2, 36.4]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    this.tether.add(new THREE.Mesh(new THREE.TubeGeometry(line, 40, 0.028, 6), new THREE.MeshStandardNodeMaterial({ color: 0xd8642c, roughness: 0.8 })));
    this.scene.add(this.ship.group, this.walkerOut.group, this.tether, this.earthDot, this.earthTag.sprite);
    await breathe();
    this.scene.environment = environment(renderer, { sun: new THREE.Vector3(1, 0.3, 0), sunPower: 0, space: [0.05, 0.055, 0.07] });
    this.scene.environmentIntensity = 0.5;
    await breathe();
    this.shadows(66);
    await breathe();
    this.berth = await Berth.create();
    this.nightSky = nightSky;
    nightSky.brightness.value = 2.2;
    this.night.add(nightSky.group, this.berth.group, this.nightDot, this.nightTag.sprite);
    await breathe();
    this.night.environment = environment(renderer, { sun: new THREE.Vector3(0, 1, 0), sunPower: 0, space: [0.16, 0.18, 0.24], planet: new THREE.Vector3(1, 0, 0.6), planetEdge: 0.3, planetColor: [0.6, 0.4, 0.24] });
    this.night.environmentIntensity = 0.3;
  }

  /** 個室の夜。家族からの便りを読む */
  private bedtime(t: number): Shot {
    const s = this.shot, u = t - 45, v = ramp(t, 45, 57);
    this.phase = 3;
    this.berth.setTime(u);
    const spin = u * RING_SPEED;
    this.nightSky.setOrientation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin).multiply(GALAXY));
    s.cut = 2;
    s.control = 'look';
    s.breadth = 0.57;
    s.near = 0.05;
    s.far = 1e6;
    s.position.set(lerp(-0.62, -0.42, v), lerp(1.3, 1.24, v), lerp(-1.55, -1.12, v));
    s.target.set(lerp(0.12, 0.08, ease(v)), lerp(1.02, 1.1, ease(v)), 0.9);
    s.narrow = this.aside.set(s.target.x + 0.13, s.target.y - 0.06, 0.9);
    s.fov = 48;
    s.exposure = 1.25;
    s.bloom = 0.3;
    // 窓の中で、地球が小さな円を描く
    const a = -1.0 + spin, far = 8000;
    const e = new THREE.Vector3(PORTHOLE.x + Math.cos(a) * 0.14, PORTHOLE.y + Math.sin(a) * 0.14, 1.35).sub(s.position).normalize().multiplyScalar(far).add(s.position);
    this.nightDot.position.copy(e);
    this.nightDot.scale.setScalar(24);
    this.nightTag.sprite.position.copy(e);
    this.nightTag.opacity = smooth(u, 2, 3) * (1 - smooth(u, 6, 7));
    return s;
  }

  /** 居住区の暮らし。v は通路を歩く人の位置、turn はその向き */
  private life(u: number, v: number, turn: number): void {
    this.phase = 1;
    this.insideSky.setOrientation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -u * RING_SPEED).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.9, 0))));
    stand(this.walker.group, v, -0.42, turn);
    this.walker.walk(((v * FLOOR) / 1.35) * Math.PI * 2 * Math.cos(turn), 1);
    stand(this.grower.group, 0.125, -1.72, -Math.PI / 2);
    this.grower.tend(u);
    stand(this.writer.group, 0.226, 1.62, Math.PI / 2);
    this.writer.sit(u);
    this.diners.forEach((c, i) => {
      const seat = SEATS[i]!;
      stand(c.group, seat.a, seat.z, seat.turn);
      c.dine(u + i * 5.7, smooth(Math.sin(u * 0.62 + i * 2.6), 0.45, 0.9));
    });
    stand(this.runner.group, TREADMILL.a, TREADMILL.z, 0);
    this.runner.group.position.multiply(new THREE.Vector3(1 - TREADMILL.up / FLOOR, 1 - TREADMILL.up / FLOOR, 1));
    this.runner.run(u * 8.4);
  }

  /** 自分で歩くときの足場。弧を描く床を、x が通路に沿う平らな地図に直して調べる */
  ground(): Promise<Ground> {
    this.footing ??= this.survey();
    this.footing.catch(() => (this.footing = undefined));
    return this.footing;
  }

  private async survey(): Promise<Ground> {
    const L = 0.5 * FLOOR, map = new Footing({ x0: -L, z0: -3, x1: L, z1: 3 }, 0.1, 0.2);
    await map.trace(this.hab, () => 0, (p) => p.set(Math.atan2(p.y, p.x) * FLOOR, FLOOR - Math.hypot(p.x, p.y), p.z));
    if (!this.beyond.length) for (const s of [-1, 1]) {
      const next = this.hab.clone();
      next.rotation.z = s * 2 * SPAN;
      this.beyond.push(next);
      this.inside.add(next);
    }
    const crew = [[0.125, -1.72], [0.226, 1.62], ...SEATS.map((q) => [q.a, q.z]), [TREADMILL.a, TREADMILL.z]] as [number, number][];
    return { height: () => 0, solid: (x, z, r) => map.solid(x, z, r) || crew.some(([a, b]) => Math.hypot(a * FLOOR - x, b - z) < 0.5) };
  }

  /** 船の外を飛ぶ人の目 */
  private spacewalk(w: Walk): Shot {
    const s = this.update(62, 180), flat = Math.cos(w.pitch);
    w.clear = hull;
    this.ship.setTime(w.clock + 60);
    this.earthTag.opacity = 1;
    // 命綱をつけて点検する乗員。近づくと手を振る
    const c = w.clock, body = this.walkerOut.group, waist = new THREE.Vector3(-3.6, 6.2, 36.4);
    const near = 1 - smooth(Math.hypot(w.x - waist.x, w.y - waist.y, w.z - waist.z), 12, 20);
    this.tether.visible = body.visible = true;
    body.rotation.set(0.16 + 0.05 * Math.sin(c * 0.43), 0.45 + 0.12 * Math.sin(c * 0.2), 0.24 + 0.06 * Math.sin(c * 0.31));
    body.position.copy(waist).sub(new THREE.Vector3(0, 1, -0.1).applyEuler(body.rotation));
    // 話すあいだは、体ごとこちらを向く
    const chat = ease(w.warmth);
    body.updateMatrixWorld();
    if (w.friend) {
      const eye = body.worldToLocal(new THREE.Vector3(w.x, w.y, w.z));
      body.rotateY(Math.atan2(eye.x, eye.z) * chat);
      body.position.copy(waist).sub(new THREE.Vector3(0, 1, -0.1).applyQuaternion(body.quaternion));
      body.updateMatrixWorld();
    }
    const head = body.localToWorld(new THREE.Vector3(0, 1.66, 0));
    w.folk = [{ id: 'outside', x: head.x, z: head.z, reach: 8, face: [head.x, head.y, head.z] }];
    this.walkerOut.pose(0.9 + 0.2 * Math.sin(c * 0.6), 0.5);
    this.walkerOut.wave(c, near * smooth(Math.sin(c * 0.5), -0.5, 0.1) * (1 - chat));
    this.walkerOut.speak(c, chat);
    s.cut = 94;
    s.control = 'look';
    s.position.set(w.x, w.y, w.z);
    s.target.set(-Math.sin(w.yaw) * flat, Math.sin(w.pitch), -Math.cos(w.yaw) * flat).add(s.position);
    s.breadth = 0.3;
    s.fov = 60;
    s.near = 0.4;
    s.pitch = [-1.3, 1.4];
    s.fade = w.dim * w.dim * (3 - 2 * w.dim);
    w.sight = null;
    return s;
  }

  /** 話しかけられた人が、手を止めてこちらを向く */
  private attend(w: Walk): void {
    const c = w.clock, k = ease(w.warmth);
    const toward = (x: number, z: number, from: number) => wrap(Math.atan2(w.z - z, w.x - x) - from);
    if (w.friend === 'sprout') {
      stand(this.grower.group, 0.125, -1.72, -Math.PI / 2 + toward(0.125 * FLOOR, -1.72, -Math.PI / 2) * k);
      this.grower.speak(c, k);
    } else if (w.friend === 'runner') {
      const g = this.runner.group, lift = 1 - TREADMILL.up / FLOOR;
      stand(g, TREADMILL.a, TREADMILL.z, toward(TREADMILL.a * FLOOR, TREADMILL.z, 0) * k);
      g.position.multiply(new THREE.Vector3(lift, lift, 1));
      this.runner.speak(c, k);
    } else if (w.friend === 'writer') this.writer.look(-toward(0.226 * FLOOR, 1.62, Math.PI / 2), k);
    else if (w.friend === 'diners') this.diners.forEach((d, i) => d.look(-toward(SEATS[i]!.a * FLOOR, SEATS[i]!.z, SEATS[i]!.turn), k));
  }

  /** 居住区で話せる人。at は通路を歩く人の位置 */
  private folk(at: number): Folk[] {
    const [p, q] = SEATS as [(typeof SEATS)[number], (typeof SEATS)[number]], x = ((p.a + q.a) / 2) * FLOOR, z = (p.z + q.z) / 2;
    return [
      { id: 'helm', x: at * FLOOR, z: -0.42, reach: 2.2 },
      { id: 'sprout', x: 0.125 * FLOOR, z: -1.72, reach: 2.2 },
      { id: 'writer', x: 0.226 * FLOOR, z: 1.62, reach: 2.2, face: [0.226 * FLOOR, 1.2, 1.62] },
      { id: 'diners', x, z, reach: 2.6, face: [x, 1.2, z] },
      { id: 'runner', x: TREADMILL.a * FLOOR, z: TREADMILL.z, reach: 2.8, face: [TREADMILL.a * FLOOR, 1.62 + TREADMILL.up, TREADMILL.z] },
    ];
  }

  /** 通路を行き来する人が歩いた時間と、最後に描いた時刻 */
  private paced = 0;
  private seen = 0;

  /** 歩く人の目から見た居住区 */
  roam(w: Walk): Shot {
    if (w.site === 'eva') return this.spacewalk(w);
    const s = this.update(37, 300), c = w.clock;
    // 通路の乗員は、端まで行くと引き返す
    const where = () => {
      const lap = (this.paced * 0.026) % 1.6;
      return lap < 0.8 ? ([lap - 0.4, 0] as const) : ([1.2 - lap, Math.PI] as const);
    };
    // こちらが近くにいると、立ち止まって振り向く
    const halt = (v: number) => Math.max(w.friend === 'helm' ? ease(w.warmth) : 0, 1 - smooth(Math.hypot(w.x - v * FLOOR, w.z + 0.42), 1.7, 2.6));
    this.paced += Math.min(0.1, Math.max(0, c - this.seen)) * (1 - halt(where()[0]));
    this.seen = c;
    const [at, heading] = where(), still = halt(at);
    this.life(c, at, heading);
    if (still > 0) {
      stand(this.walker.group, at, -0.42, heading + wrap(Math.atan2(w.z + 0.42, w.x - at * FLOOR) - heading) * still);
      this.walker.speak(w.friend === 'helm' ? c : 0, still);
    }
    this.attend(w);
    w.folk = this.folk(at);
    for (const o of this.beyond) o.visible = true;
    const a = w.x / FLOOR, r = FLOOR - w.eye, up = Math.sin(w.pitch), flat = Math.cos(w.pitch);
    const x = -Math.sin(w.yaw) * flat, z = -Math.cos(w.yaw) * flat;
    s.cut = 92;
    s.position.set(Math.cos(a) * r, Math.sin(a) * r, w.z);
    s.up.set(-Math.cos(a), -Math.sin(a), 0);
    s.target.set(-Math.sin(a) * x - Math.cos(a) * up, Math.cos(a) * x - Math.sin(a) * up, z).add(s.position);
    s.narrow = undefined;
    s.breadth = 0.3;
    s.fov = 58;
    s.pitch = [-1.3, 1.4];
    s.fade = w.dim * w.dim * (3 - 2 * w.dim);
    w.sight = null;
    return s;
  }

  private readonly camOut = track([[57, 62, 34, 152], [70, -46, 58, 176]]);

  update(t: number, day: number): Shot {
    const s = this.shot;
    s.fade = Math.max(smooth(1.4 - t, 0, 1.4), 1 - Math.min(1, Math.abs(t - EVA) / 0.7), smooth(t, 29.2, 30) * (1 - smooth(t, 30, 31)), smooth(t, 44.2, 45) * (1 - smooth(t, 45, 46.2)), 1 - Math.min(1, Math.abs(t - 57) / 0.7), smooth(t, 69, 70));
    s.note = undefined;
    for (const o of this.beyond) o.visible = false;
    s.dolly = 0;
    s.breadth = s.narrow = undefined;
    s.up.set(0, 1, 0);
    s.pitch = [-1.2, 1.2];
    s.control = 'orbit';
    if (t < EVA) {
      this.phase = 0;
      s.cut = 0;
      this.map.update(t, day, s);
      return s;
    }
    if (t >= 30 && t < 45) {
      const u = t - 30;
      this.life(u, u * 0.026 - 0.12, 0);
      // 床に立って、弧を描く通路を歩く
      const a = -0.3 + u * 0.021;
      const eye = FLOOR - 1.62;
      const bob = 0.018 * Math.abs(Math.sin(u * 3.4));
      s.cut = 1;
      s.position.set(Math.cos(a) * (eye - bob), Math.sin(a) * (eye - bob), 0.25);
      const b = a + 0.17;
      const look = FLOOR - 1.5;
      s.target.set(Math.cos(b) * look, Math.sin(b) * look, lerp(0.1, -0.75, ease(ramp(u, 3, 13))));
      s.up.set(-Math.cos(a), -Math.sin(a), 0);
      // 縦長の画面では、画角を狭めて食卓の側へ寄せる
      s.breadth = -0.12;
      s.narrow = this.aside.set(s.target.x, s.target.y, lerp(-0.15, -1.45, ease(ramp(u, 2, 11))));
      s.fov = 62;
      s.near = 0.05;
      s.far = 400;
      s.exposure = 0.95;
      s.bloom = 0.16;
      s.control = 'look';
      return s;
    }
    if (t >= 45 && t < 57) return this.bedtime(t);
    this.phase = 2;
    this.ship.setTime(t);
    // 船外で船体を点検する乗員。大きさの目安になる
    const out = this.walkerOut.group;
    this.tether.visible = out.visible = t < 30;
    out.position.set(-3.45 + 0.1 * Math.sin(t * 0.5), 5.35 + 0.08 * Math.sin(t * 0.37 + 1), 36.6);
    out.rotation.set(0.5 + 0.05 * Math.sin(t * 0.43), 2.5 + 0.07 * Math.sin(t * 0.31), 0.35);
    if (t < 30) {
      // 命綱1本で漂う乗員に寄る。金色の面に船が映る
      const u = ramp(t, EVA, 30);
      const waist = new THREE.Vector3(-3.6, 6.2, 36.4);
      out.rotation.set(0.16 + 0.05 * Math.sin(t * 0.43), 0.62 + 0.1 * u, 0.24 + 0.06 * Math.sin(t * 0.31));
      out.position.copy(waist).sub(new THREE.Vector3(0, 1, -0.1).applyEuler(out.rotation));
      this.walkerOut.pose(0.9 + 0.2 * Math.sin(t * 0.6), 0.5);
      this.walkerOut.point(0.55 + 0.1 * Math.sin(t * 0.7));
      s.cut = 4;
      s.position.copy(waist).add(new THREE.Vector3(lerp(1.0, 2.0, u), lerp(0.5, 0.9, u), lerp(3.1, 2.7, u)));
      s.target.copy(waist).add(new THREE.Vector3(-0.35, 0.35, 0));
      s.fov = 50;
      s.breadth = 0.2;
      s.near = 0.1;
    } else {
      s.cut = 3;
      this.camOut(t, s.position);
      s.target.set(6, 4, 0);
      s.fov = 40;
    }
    s.near = t < 30 ? 0.1 : 1;
    s.far = 1e6;
    s.exposure = 1.25;
    s.bloom = 0.35;
    this.setSun(new THREE.Vector3(0.75, 0.42, 0.5));
    this.sun.intensity = 2.4;
    this.disc.radius.value = 0.0035;
    this.sky.setOrientation(GALAXY);
    this.sky.brightness.value = 1.5;
    const e = new THREE.Vector3(...(t < 30 ? [0.2, 0.05, -1] : [0.14, -0.1, -1]) as [number, number, number]).normalize().multiplyScalar(50_000);
    this.earthDot.position.copy(e);
    this.earthDot.scale.setScalar(55);
    this.earthTag.sprite.position.copy(e);
    this.earthTag.opacity = smooth(t, 58.5, 60);
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.phase === 0) this.map.beforeRender(camera);
    else if (this.phase === 2) this.earthTag.update(camera);
    else if (this.phase === 3) this.nightTag.update(camera);
  }
}
