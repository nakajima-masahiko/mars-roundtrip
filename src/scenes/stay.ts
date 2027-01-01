import * as THREE from 'three/webgpu';
import { Fn, float, uv, vec3, vec4 } from 'three/tsl';
import { breathe, clamp, ease, lerp, ramp, smooth, track } from '../core/math';
import type { FolkId, Ground, Walk } from '../core/walk';
import { DISH, GREENHOUSE, type Astronaut } from '../objects/base';
import type { Crew } from '../objects/crew';
import { environment } from '../objects/env';
import { Tag } from '../objects/label';
import { Beam } from '../objects/beam';
import { Dash } from '../objects/dash';
import { Footing } from '../objects/footing';
import { Marks } from '../objects/marks';
import { Lounge } from '../objects/lounge';
import { PAD } from '../objects/terrain';
import { LADDER, LANDER_FOOT } from '../objects/vehicles';
import { marsSite, restHeight, type MarsSite } from './site';
import { TourScene, type Shot } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 外と温室にいる人。描く順に並べる */
const OUTSIDE: readonly FolkId[] = ['patrol', 'ice', 'radio'];
const GARDENERS: readonly FolkId[] = ['plant', 'medic'];

/** 最初の一歩の長さ */
const STEP = 10;
/** 温室の中へ切り替える時刻 */
const GARDEN = 30;
/** 掘り出した氷の近景へ切り替える時刻 */
const CORE = 48.5;
/** 返事を待つあいだの、探査車へ切り替える時刻 */
const DRIVE = 65.5;
/** 砂嵐の途中で、部屋の中へ切り替える時刻 */
const INDOORS = 81.5;

/** 明るい星。芯と、うすいにじみ */
function glint(color: [number, number, number], halo: number): THREE.Sprite {
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const d: any = (uv() as any).sub(0.5).length().mul(2);
  mat.colorNode = Fn(() => {
    const core: any = d.div(0.1).pow(2).negate().exp();
    const soft: any = float(1).sub(d).max(0).pow(4).mul(halo);
    return vec4(vec3(...color).mul(core.add(soft)), 1);
  })();
  const s = new THREE.Sprite(mat);
  s.renderOrder = -2;
  return s;
}

/**
 * 752日目の夕方の空での、地球の方角。軌道計算では太陽の東47度にあり、宵の明星になる。
 * 日没の太陽（方位262度）からの離れ方が合うように、方位298度、高さ25度に置く。
 */
const EARTH_DIR = new THREE.Vector3().setFromSphericalCoords(1, (90 - 25) * THREE.MathUtils.DEG2RAD, (180 - 298) * THREE.MathUtils.DEG2RAD);

/** 場面6: 火星滞在。基地の朝、温室、氷の採掘、合の通信、砂嵐、青い夕焼け */
export class StayScene extends TourScene {
  private site!: MarsSite;
  private lounge!: Lounge;
  private readonly inside = new THREE.Scene();
  private indoors = false;
  private readonly earth = glint([1.5, 2.3, 4.2], 0.06);
  private readonly moon = glint([0.5, 0.5, 0.5], 0);
  private readonly earthTag = new Tag('地球', 0.034, '#bcd6ff', 'right');

  async load(): Promise<void> {
    this.site = await marsSite(this.ctx);
    this.site.evening.add(this.earth, this.moon, this.earthTag.sprite);
    await breathe();
    this.lounge = await Lounge.create();
    await breathe();
    this.inside.add(this.lounge.group);
    this.inside.environment = environment(this.ctx.renderer, { sun: new THREE.Vector3(0, 1, 0), sunPower: 0, space: [0.3, 0.22, 0.15], planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.1, planetColor: [0.2, 0.12, 0.07] });
    this.inside.environmentIntensity = 0.32;
  }

  override get views(): THREE.Scene[] {
    return [this.site.scene, this.inside];
  }

  override get active(): THREE.Scene {
    return this.indoors ? this.inside : this.site.scene;
  }

  private readonly camA = track([[0, 74, 21, 66], [12, 40, 13, 60], [22, 6, 9, 52]]);
  /** 無人ヘリコプターの道のり */
  private readonly flyA = track([[0, 36, 17, 26], [8, 18, 14.5, 31], [15, -8, 13, 28], [23, -40, 15, 10]]);
  private readonly flyC = track([[38, 30, 13, 26], [47, 46, 11.5, 33], [57, 70, 12, 28]]);
  private readonly camB = track([[22, -52, 3.4, 30], [38, -34, 2.6, 25.5]]);
  private readonly camE = track([[74, -34, 3.1, 42], [90, -22, 3.4, 40]]);
  private readonly camF = track([[90, 40, 4, 40], [110, 28, 7, 56]]);

  /** 探査車の道のり。基地の南をゆるく曲がる */
  private drive(site: MarsSite, u: number): void {
    const at = (s: number) => new THREE.Vector3(-20 + s, 0, 62 + 13 * Math.sin(s * 0.035) - s * 0.12);
    this.settle(site, at(u), at(u + 1.5), u);
  }

  /** 探査車を p に置いて q へ向け、地面の傾きに合わせる。roll は走った道のり */
  private settle(site: MarsSite, p: THREE.Vector3, q: THREE.Vector3, roll: number, steer = 0): void {
    const g = site.rover.group;
    p.y = site.field.at(p.x, p.z);
    q.y = site.field.at(q.x, q.z);
    const n = site.field.normal(p.x, p.z, 1.4);
    const f = q.sub(p).normalize();
    const side = new THREE.Vector3().crossVectors(n, f).normalize();
    g.position.copy(p);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, n, new THREE.Vector3().crossVectors(side, n)));
    // 車輪は、左右それぞれ後ろ、中、前の順
    site.rover.wheels.forEach((w, i) => w.rotation.set(roll / 0.65, (i % 3 - 1) * -steer, 0, 'YXZ'));
  }

  /** いまの狙いを、太陽の方角へ k だけ寄せた点。縦長の画面で太陽を切らないために使う */
  private toward(site: MarsSite, k: number): THREE.Vector3 {
    const { position, target } = this.shot;
    const d = position.distanceTo(target);
    const sun = (site.air.sunDir.value as THREE.Vector3).clone().setY((target.y - position.y) / d).multiplyScalar(d).add(position);
    return target.clone().lerp(sun, k);
  }

  /** 塵旋風を置く。遠くの平原は手前の稜線に隠れるので、根元が見える高さへ上げる */
  private devil(site: MarsSite, i: number, t: number, x: number, z: number, gain: number): void {
    const d = site.devils[i]!;
    d.mesh.visible = true;
    d.time.value = t;
    d.gain.value = gain;
    d.foot.value.set(x, site.field.at(x, z) + 26, z);
  }

  private stand(site: MarsSite, i: number, x: number, z: number, yaw: number, phase = 0, amount = 0): void {
    const c = site.crew[i]!;
    c.group.visible = true;
    c.group.position.set(x, site.field.at(x, z) + 0.02 + Math.abs(Math.cos(phase)) * 0.05 * amount, z);
    c.group.rotation.set(0, yaw, 0);
    c.pose(phase, amount);
  }

  /** はしごを降りきり、火星の地面に立つ */
  private firstStep(site: MarsSite, t: number, s: Shot): void {
    site.air.set(lerp(13, 15, t / STEP), 112, 0, new THREE.Vector3(PAD.x, 0, PAD.z));
    const body = site.lander.body;
    body.updateMatrixWorld();
    const at = (x: number, h: number, z: number) => body.localToWorld(new THREE.Vector3(x, LANDER_FOOT + h, z)).setY(site.padY + h);
    const [first, second] = site.crew as [Astronaut, Astronaut];
    first.group.visible = second.group.visible = true;
    // 1段ごとに少し止まりながら降りる
    const n = ramp(t, 0, 4.4) * 5, step = Math.floor(n) + ease(n % 1);
    const h = Math.max(0, 1.5 - step * 0.3);
    const turn = ease(ramp(t, 5.3, 6.7)), go = ramp(t, 6.3, STEP);
    const x = LADDER.foot - h * LADDER.slope + 0.47 + ease(go) * 1.15;
    first.group.position.copy(at(x, h + 0.02, ease(go) * 0.35));
    first.group.rotation.set(-0.17 * smooth(h, 0, 0.5) * -1, body.rotation.y - Math.PI / 2 + turn * (Math.PI - 0.3), 0, 'YXZ');
    if (h > 0.001) first.climb(step * Math.PI + Math.PI / 2);
    else if (t < 6.3) first.pose(turn * Math.PI * 2, 0.3 * Math.sin(turn * Math.PI));
    else first.pose(ease(go) * 1.15 * 4.2, 0.7 * (1 - smooth(go, 0.75, 1)));
    second.group.position.copy(at(5.05, LADDER.deck - LANDER_FOOT + 0.03, 0.1));
    second.group.rotation.set(0, body.rotation.y + Math.PI / 2, 0);
    second.pose(0.4, 0.1);
    s.cut = 6;
    const u = t / STEP, back = ease(ramp(t, 4.6, STEP));
    s.position.copy(at(lerp(9.6, 11.2, u), lerp(0.95, 1.15, u), lerp(2.7, 3.7, u)));
    s.target.copy(at(lerp(7.1, 7.5, back), lerp(1.15, 1.5, back), 0.1 * back));
    s.floor = () => site.padY + 0.5;
    s.breadth = 0.25;
    s.fov = 42;
    s.exposure = 1;
  }

  /** 温室の通路。摘んだトマトの匂いをかぐ */
  private garden(site: MarsSite, t: number, s: Shot): void {
    const v = ramp(t, GARDEN, 38), y = site.field.at(GREENHOUSE.x, GREENHOUSE.z) + 0.28, x = GREENHOUSE.x - 3;
    const [a, b] = site.gardeners as [Crew, Crew];
    site.crew[0]!.group.visible = false;
    a.group.visible = b.group.visible = true;
    site.harvest.tomato.visible = site.harvest.basket.visible = true;
    a.group.position.set(x, y, GREENHOUSE.z + 0.06);
    a.group.rotation.set(0, Math.PI - 0.7 - 0.5 * smooth(v, 0.18, 0.45), 0);
    a.smell(t, smooth(v, 0.2, 0.45));
    b.group.position.set(x - 3.1, y, GREENHOUSE.z + 0.05);
    b.group.rotation.set(0, Math.PI, 0);
    b.tend(t);
    s.cut = 9;
    s.control = 'look';
    s.floor = undefined;
    s.near = 0.05;
    s.position.set(x + lerp(2.15, 1.7, ease(v)), y + 1.56, GREENHOUSE.z + lerp(0.2, 0.14, v));
    s.target.set(x, y + 1.38, GREENHOUSE.z - 0.02);
    s.breadth = 0.3;
    s.fov = 50;
    s.exposure = 0.8;
    s.bloom = 0.16;
  }

  /** 青い夕日を背に、丘を越えて帰ってくる探査車 */
  private homeward(site: MarsSite, t: number, s: Shot): void {
    const v = ramp(t, DRIVE, 74), f = site.field;
    const x = lerp(-154, -127, v), at = (q: number) => 64 + 5 * Math.sin((q + 156) * 0.07);
    site.air.set(lerp(6.5, 5, v), 268, 0, new THREE.Vector3(x, 0, at(x)));
    const p = new THREE.Vector3(x, f.at(x, at(x)), at(x)), n = f.normal(p.x, p.z, 1.4);
    const fwd = new THREE.Vector3(x + 1.5, f.at(x + 1.5, at(x + 1.5)), at(x + 1.5)).sub(p).normalize();
    const side = new THREE.Vector3().crossVectors(n, fwd).normalize();
    const g = site.rover.group;
    g.position.copy(p);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, n, new THREE.Vector3().crossVectors(side, n)));
    for (const w of site.rover.wheels) w.rotation.x = x / 0.65;
    this.crewOf(site, t);
    site.trail.mesh.visible = true;
    site.trail.gain.value = 1;
    site.crew[0]!.group.visible = false;
    s.cut = 10;
    s.position.set(-117.5, 0, 73);
    s.position.y = f.at(-117.5, 73) + lerp(1.3, 1.6, v);
    s.target.set(x + 1, p.y + 2.3, p.z);
    s.narrow = this.toward(site, 0.1);
    s.breadth = 0.2;
    s.fov = lerp(28, 35, ease(v));
    s.exposure = 1.25;
  }

  /** 運転席の二人。alone なら、運転する人の席は空けておく */
  private crewOf(site: MarsSite, t: number, alone = false): void {
    const g = site.rover.group;
    g.updateMatrixWorld();
    site.gardeners.forEach((c, i) => {
      c.group.visible = !(alone && i === 0);
      c.group.position.copy(g.localToWorld(new THREE.Vector3(i ? -0.5 : 0.5, 1.17, 1.62)));
      c.group.quaternion.copy(g.quaternion);
      c.sit(t + i * 3);
    });
    site.harvest.tomato.visible = site.harvest.basket.visible = false;
  }

  /** 運転できる探査車を、いまの位置に置く */
  private motor(site: MarsSite, w: Walk): void {
    const r = w.rover, ahead = 1.5;
    if (!Number.isFinite(r.x)) r.park(0, 68, -Math.PI / 2 + 0.2);
    this.settle(site, new THREE.Vector3(r.x, 0, r.z), new THREE.Vector3(r.x - Math.sin(r.yaw) * ahead, 0, r.z - Math.cos(r.yaw) * ahead), r.roll, r.steer);
    this.dash.mesh.visible = w.seat !== null && w.craft === 'rover';
    this.dash.show(r.speed, r.yaw, Math.hypot(r.x - 2, r.z - 3));
    const pace = smooth(r.speed, 1, 7);
    site.trail.mesh.visible = pace > 0;
    // 砂ぼこりは自分で光らないので、暗い時間は薄くする
    site.trail.gain.value = pace * { morning: 1, evening: 0.45, night: 0.1 }[w.hour];
    site.trail.time.value = w.clock;
  }

  /** 筒形の氷を、日の光にかざす */
  private iceCore(site: MarsSite, t: number, s: Shot): void {
    const v = ramp(t, CORE, 56), k = 0.5 * smooth(v, 0.12, 0.5);
    const x = 61.6, z = 58.2;
    this.stand(site, 0, x, z, 0.15);
    const [h, d] = site.crew[0]!.carry(k);
    site.core.visible = true;
    site.core.position.set(0, h, d);
    site.core.rotation.set(t * 0.12, 0, 0.05 * Math.sin(t * 0.9));
    this.stand(site, 1, x + 0.92, z - 0.05, -0.95, Math.sin(t * 0.8), 0.12);
    site.crew[1]!.point(0.62 * smooth(v, 0.35, 0.55));
    const y = site.field.at(x, z);
    s.cut = 8;
    s.position.set(x + lerp(2.0, 1.5, ease(v)), y + lerp(1.5, 1.4, v), z + lerp(2.7, 2.2, ease(v)));
    s.target.set(x + 0.32, y + 1.5, z + 0.1);
    s.narrow = new THREE.Vector3(x + 0.33, y + 1.45, z + 0.1);
    s.breadth = 0.6;
    s.fov = 40;
    s.exposure = 0.86;
  }

  /** 見回りの人が歩いた時間と、最後に描いた時刻 */
  private patrol = 0;
  private seen = 0;
  private readonly dash = new Dash();
  private readonly beam = new Beam();
  private readonly marks = new Marks();
  private floor: Promise<Ground> | undefined;
  private footing: Promise<Ground> | undefined;

  /** 自分で歩くときの足場を用意する。建物の形から、通れない場所を調べる */
  ground(): Promise<Ground> {
    this.footing ??= this.survey();
    this.footing.catch(() => (this.footing = undefined));
    return this.footing;
  }

  /** 談話室の中の足場 */
  parlour(): Promise<Ground> {
    this.floor ??= this.lounge.ground();
    this.floor.catch(() => (this.floor = undefined));
    return this.floor;
  }

  private async survey(): Promise<Ground> {
    const { site } = this, f = site.field;
    this.update(16);
    const map = new Footing({ x0: -170, z0: -140, x1: 210, z1: 170 });
    const at = (x: number, z: number) => f.at(x, z);
    for (const o of [site.base.group, site.lander.body]) await map.trace(o, at);
    map.rocks(site.rocks);
    site.rover.group.add(this.dash.mesh);
    site.scene.add(this.beam.mesh, this.marks.mesh);
    const aisle = f.at(GREENHOUSE.x, GREENHOUSE.z) + 0.28;
    const inside = (z: number) => Math.abs(z - GREENHOUSE.z) < 4;
    const within = (x: number, z: number) => Math.abs(x - GREENHOUSE.x + 4) < GREENHOUSE.length / 2 && inside(z);
    return {
      height: (x, z) => within(x, z) ? aisle : Math.hypot(x - PAD.x, z - PAD.z) < PAD.r + 0.4 ? Math.max(site.padY, f.at(x, z)) : f.at(x, z),
      // 温室の中では、通路だけを歩ける
      solid: (x, z, r) => r === undefined && within(x, z) ? Math.abs(z - GREENHOUSE.z) > 0.24 || Math.abs(x - GREENHOUSE.x + 4) > GREENHOUSE.length / 2 - 1.6 : map.solid(x, z, r),
      tall: (x, z, r) => map.tall(x, z, r),
    };
  }

  /** 歩く人の目から見た基地。旅の時刻とは別に、暮らしの様子が続く */
  roam(w: Walk): Shot {
    // いったん朝の基地に戻してから、必要なところを変える
    const s = this.update(16), { site } = this, f = site.field, c = w.clock;
    const eye = s.position.set(w.x, w.eye, w.z);
    if (w.room) return this.visit(w, s);
    const [el, az] = { morning: [27, 112], evening: [3.6, 262], night: [-8, 262] }[w.hour] as [number, number];
    // 影の範囲を歩く人に合わせる。細かく動かすと影のふちがちらつくので、4 m ごとに移す
    site.air.set(el, az, 0, new THREE.Vector3(Math.round(w.x / 4) * 4, 0, Math.round(w.z / 4) * 4));
    // 夜は、目が慣れたときのように、足もとをほのかに見せる
    if (w.hour === 'night') site.air.fill.intensity *= 5;
    this.motor(site, w);
    site.base.setDrill(c);
    // 見回りの一人は、歩く人が近くに来ると立ち止まる
    const post = (a: number) => [13 + Math.cos(a) * 7, 32 + Math.sin(a) * 7] as const;
    const close = (x: number, z: number, r: number) => w.indoors ? 0 : 1 - smooth(Math.hypot(w.x - x, w.z - z), r * 0.75, r);
    this.patrol += Math.min(0.1, Math.max(0, c - this.seen)) * (1 - close(...post(this.patrol * 0.14), w.seat ? 13 : 6.5));
    this.seen = c;
    const a = this.patrol * 0.14, halt = close(...post(a), w.seat ? 13 : 6.5);
    this.stand(site, 0, ...post(a), -a, this.patrol * 2.7, 0.7 * (1 - halt));
    this.stand(site, 1, 57.5, 57.4, 2.6, Math.sin(c * 1.4), 0.35);
    this.stand(site, 2, -39.5, -20.5, -1.6, Math.sin(c * 0.3) * 0.4, 0.15);
    // こちらを向いて、手を振る
    for (const i of [0, 1, 2]) {
      const { group } = site.crew[i]!, p = group.position, k = i ? close(p.x, p.z, w.seat ? 20 : 9) : halt;
      if (k <= 0) continue;
      const to = Math.atan2(w.x - p.x, w.z - p.z) - group.rotation.y;
      group.rotation.y += Math.atan2(Math.sin(to), Math.cos(to)) * k;
      const chat = w.friend === OUTSIDE[i] ? ease(w.warmth) : 0;
      site.crew[i]!.wave(c, k * smooth(Math.sin(c * 0.5), -0.5, 0.1) * (1 - chat));
      if (chat) site.crew[i]!.speak(c, chat);
    }
    w.people = site.crew.slice(0, 3).map((m) => [m.group.position.x, m.group.position.z] as const);
    const [g0, g1] = site.gardeners as [Crew, Crew], gy = f.at(GREENHOUSE.x, GREENHOUSE.z) + 0.28;
    g0.group.visible = g1.group.visible = site.harvest.tomato.visible = site.harvest.basket.visible = true;
    g0.group.position.set(GREENHOUSE.x - 5, gy, GREENHOUSE.z + 0.06);
    g0.group.rotation.set(0, Math.PI - 0.7, 0);
    g0.smell(c, smooth(Math.sin(c * 0.35), 0.1, 0.6));
    g1.group.position.set(GREENHOUSE.x - 11, gy, GREENHOUSE.z + 0.05);
    g1.group.rotation.set(0, Math.PI, 0);
    g1.tend(c);
    // 話しかけられた人は、手を止めてこちらを向く
    [g0, g1].forEach((g, i) => {
      if (w.friend !== GARDENERS[i]) return;
      const k = ease(w.warmth), to = Math.atan2(w.x - g.group.position.x, w.z - g.group.position.z) - g.group.rotation.y;
      g.group.rotation.y += Math.atan2(Math.sin(to), Math.cos(to)) * k;
      g.speak(c, k);
    });
    w.folk = w.seat ? [] : w.indoors
      ? [g0, g1].map((g, i) => ({ id: GARDENERS[i]!, x: g.group.position.x, z: g.group.position.z, reach: 2.6 }))
      : w.people.map(([x, z], i) => ({ id: OUTSIDE[i]!, x, z, reach: 4 }));
    const rides = w.seat && w.craft === 'rover', d = w.drone;
    if (rides) this.crewOf(site, c, w.seat === 'cab');
    this.devil(site, 0, c, -1080 + ((c * 6) % 900), -470, w.hour === 'morning' ? 1 : 0);
    this.devil(site, 1, c, -1500 + ((c * 5) % 1200), -1250, w.hour === 'morning' ? 0.8 : 0);
    if (w.seat && !rides) site.drone.hover(d.x, f.at(d.x, d.z) + d.up, d.z, d.yaw, clamp(d.speed * 0.017, -0.12, 0.3), clamp(d.turn * 0.16 + d.slip * 0.02, -0.3, 0.3), c);
    else site.drone.fly((t, out) => void out.set(4 + 44 * Math.cos(t * 0.11), 15 + 1.5 * Math.sin(t * 0.23), 18 + 34 * Math.sin(t * 0.11)), c);
    const night = w.hour === 'night' ? 1 : 0, dusk = w.hour === 'evening' ? 1 : 0;
    const lamp = night ? 12 : dusk ? 1.8 : 0, high = (x: number, z: number) => f.at(x, z);
    if (rides) this.beam.aim(w.x - Math.sin(w.rover.yaw) * 3, w.z - Math.cos(w.rover.yaw) * 3, w.rover.yaw, lamp, 46, 1.3, 16, high);
    else if (!w.indoors && !w.seat) this.beam.aim(w.x, w.z, w.yaw + w.lean, lamp * 0.45, 15, 0.6, 5, high);
    // 砂の上を進んだ跡。舗装した発着場には残らない
    const paved = Math.hypot(w.x - PAD.x, w.z - PAD.z) < PAD.r + 2;
    this.marks.mesh.visible = true;
    if (w.seat) {
      if (!paved && rides) this.marks.drive(w.x, w.z, high);
    } else if (!paved && !w.indoors && w.lift === 0) this.marks.walk(w.x, w.z, high);
    site.sky.brightness.value = night;
    site.scene.environmentIntensity = night ? 0.09 : dusk ? 0.24 : 0.4;
    site.evening.visible = night > 0;
    if (night) {
      this.earth.position.copy(eye).addScaledVector(EARTH_DIR, 40_000);
      this.earth.scale.setScalar(1500);
      this.moon.position.copy(this.earth.position).add(new THREE.Vector3(0, -60, -120));
      this.moon.scale.setScalar(420);
      this.earthTag.sprite.position.copy(this.earth.position);
      this.earthTag.opacity = 1;
    }
    s.cut = 90;
    s.control = 'look';
    s.floor = s.narrow = undefined;
    s.breadth = 0.3;
    s.near = 0.08;
    s.pitch = [-1.3, 1.4];
    s.fov = 58;
    s.fade = w.dim * w.dim * (3 - 2 * w.dim);
    s.exposure = w.indoors ? (night ? 1.1 : 0.85) : night ? 2 : dusk ? 1.3 : 0.95;
    s.bloom = 0.3;
    const facing = (yaw: number, pitch: number) => s.target.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    if (w.seat && !rides) {
      if (night) s.exposure *= 1.6;
      const y = f.at(d.x, d.z) + d.up;
      if (w.seat === 'cab') {
        facing(w.yaw, clamp(w.pitch - 0.32, -1.5, 0.5));
        eye.set(d.x, y - 0.75, d.z);
        s.target.add(eye);
        site.drone.group.visible = false;
        s.fov = 66;
      } else {
        const hub = new THREE.Vector3(d.x, y + 0.6, d.z);
        facing(d.trail + w.look, clamp(w.pitch - 0.34, -1.3, 0.05));
        eye.copy(hub).addScaledVector(s.target, -10);
        eye.y = Math.max(eye.y, f.at(eye.x, eye.z) + 1);
        s.target.copy(hub);
        s.fov = 56;
      }
    } else if (w.seat === 'cab') {
      // 車体の傾きも一緒に感じるように、車の向きを基準に見る
      const g = site.rover.group;
      eye.copy(g.localToWorld(new THREE.Vector3(0.5, 2.42, 1.6)));
      s.target.set(Math.sin(w.look) * Math.cos(w.pitch - 0.1), Math.sin(w.pitch - 0.1), Math.cos(w.look) * Math.cos(w.pitch - 0.1)).applyQuaternion(g.quaternion).add(eye);
      s.fov = 62;
    } else if (w.seat) {
      const r = w.rover, back = clamp(w.pitch - 0.24, -1.2, 0.05);
      const hub = new THREE.Vector3(r.x, f.at(r.x, r.z) + 2.6, r.z);
      facing(r.trail + w.look, back);
      eye.copy(hub).addScaledVector(s.target, -11);
      eye.y = Math.max(eye.y, f.at(eye.x, eye.z) + 1);
      s.target.copy(hub);
      s.fov = 50;
    } else facing(w.yaw, w.pitch).add(eye);
    const gaze = s.target.clone().sub(eye).normalize();
    w.sight = w.indoors || w.seat === 'chase' ? null : night && gaze.dot(EARTH_DIR) > 0.95 ? 'earth' : dusk && gaze.dot(site.air.sunDir.value as THREE.Vector3) > 0.95 ? 'sun' : null;
    return s;
  }

  /** 談話室の中を歩く */
  private visit(w: Walk, s: Shot): Shot {
    this.indoors = true;
    this.lounge.setTime(w.clock, { morning: [0.62, 0.45, 0.3], evening: [0.2, 0.23, 0.29], night: [0.006, 0.006, 0.009] }[w.hour] as [number, number, number]);
    w.folk = this.lounge.folk;
    if (w.friend) this.lounge.attend(w.friend, w.clock, w.x, w.z, w.warmth);
    s.cut = 91;
    s.control = 'look';
    s.floor = s.narrow = undefined;
    s.breadth = 0.3;
    s.near = 0.05;
    s.far = 60;
    s.pitch = [-1.3, 1.4];
    s.fov = 58;
    s.fade = w.dim * w.dim * (3 - 2 * w.dim);
    s.exposure = 1.05;
    s.bloom = 0.25;
    w.sight = null;
    s.target.set(-Math.sin(w.yaw) * Math.cos(w.pitch), Math.sin(w.pitch), -Math.cos(w.yaw) * Math.cos(w.pitch)).add(s.position);
    return s;
  }

  update(t: number): Shot {
    const { site } = this;
    const s = this.shot;
    const f = site.field;
    const floor = (x: number, z: number) => f.at(x, z) + 0.7;
    s.floor = floor;
    s.near = 0.3;
    s.far = 100_000;
    s.bloom = 0.3;
    s.shake = 0;
    s.control = 'orbit';
    s.pitch = [-0.25, 1.3];
    s.up.set(0, 1, 0);
    site.evening.visible = false;
    s.narrow = s.breadth = undefined;
    for (const d of site.devils) d.mesh.visible = false;
    site.drone.group.visible = false;
    site.core.visible = false;
    this.dash.mesh.visible = this.beam.mesh.visible = this.marks.mesh.visible = false;
    this.indoors = t >= INDOORS && t < 90;
    let fade = 0;
    for (const c of [0, STEP, 22, GARDEN, 38, CORE, 56, DRIVE, 74, INDOORS, 90, 110]) fade = Math.max(fade, 1 - Math.min(1, Math.abs(t - c) / 0.8));
    s.fade = ease(fade);

    site.lander.body.visible = true;
    site.lander.body.position.set(PAD.x, restHeight(site), PAD.z);
    site.lander.body.rotation.set(0, 0.6, 0);
    site.lander.setLegs(1);
    site.lander.ladder.visible = true;
    site.lander.plumes.group.visible = false;
    site.blast.mesh.visible = false;
    site.storm.mesh.visible = false;
    site.trail.mesh.visible = false;
    site.trail.time.value = site.storm.time.value = t;
    site.crew.forEach((c) => (c.group.visible = false));
    site.gardeners.forEach((c) => (c.group.visible = false));
    site.sky.brightness.value = 0;
    site.scene.environmentIntensity = 0.4;
    site.base.setGrow(1);
    site.base.dish.rotation.set(-0.7, 2.2, 0);
    this.drive(site, 20);

    const focus = new THREE.Vector3(-8, 0, 8);
    if (t < STEP) this.firstStep(site, t, s);
    else if (t < 22) {
      // 朝の基地
      site.air.set(lerp(19, 33, t / 22), 112, 0, focus);
      this.drive(site, lerp(4, 62, t / 22));
      site.trail.mesh.visible = true;
      this.stand(site, 0, 15.5 - t * 0.32, 9.5 + t * 0.1, -1.3, t * 4.6, 1);
      this.stand(site, 1, 17.4 - t * 0.31, 10.8 + t * 0.1, -1.3, t * 4.4 + 1, 1);
      s.cut = 0;
      this.devil(site, 0, t, -1080 + t * 6, -470 - t * 8, 1);
      this.devil(site, 1, t, -1500 + t * 5, -1250, 0.8);
      site.drone.fly(this.flyA, t);
      this.camA(lerp(4, 22, ramp(t, STEP, 22)), s.position);
      s.target.set(lerp(-4, -16, t / 22), 3, lerp(4, 6, t / 22));
      s.fov = 44;
      s.exposure = 0.95;
    } else if (t < 38) {
      // 温室のそば
      site.air.set(30, 215, 0, focus);
      s.cut = 1;
      this.camB(t, s.position);
      s.position.y += f.at(s.position.x, s.position.z);
      s.target.set(GREENHOUSE.x - 4 + (t - 22) * 0.25, 2.1 + f.at(GREENHOUSE.x, GREENHOUSE.z), GREENHOUSE.z);
      s.fov = 46;
      s.exposure = 0.95;
      this.stand(site, 0, -31 + (t - 22) * 0.16, 25.2, -1.2 + 0.0, t * 3.6, 0.7);
      if (t >= GARDEN) this.garden(site, t, s);
    } else if (t < 56) {
      // 氷の採掘と探査車
      const u = t - 38;
      site.air.set(24, 250, 0.03, new THREE.Vector3(56, 0, 56));
      site.base.setDrill(t);
      const g = site.rover.group;
      const x = lerp(16, 50, ease(ramp(u, 0, 13))), z = 66;
      g.position.set(x, f.at(x, z), z);
      const n = f.normal(x, z, 1.4), fwd = new THREE.Vector3(1, 0, 0);
      const side = new THREE.Vector3().crossVectors(n, fwd).normalize();
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, n, new THREE.Vector3().crossVectors(side, n)));
      for (const w of site.rover.wheels) w.rotation.x = x / 0.65;
      site.trail.mesh.visible = u < 13;
      site.trail.gain.value = smooth(u, 0, 1) * (1 - smooth(u, 10, 13));
      this.stand(site, 0, 61.5, 56.5, -2.3, 0.3, 0.15);
      this.stand(site, 1, 57.5, 57.4, 2.6, Math.sin(t * 1.4), 0.35);
      s.cut = 2;
      this.devil(site, 0, t, -440 + u * 7, -1010 + u * 2, 1);
      site.drone.fly(this.flyC, t);
      s.position.set(lerp(72, 67.5, ease(u / 18)), 0, lerp(78, 65.5, ease(u / 18)));
      s.position.y = f.at(s.position.x, s.position.z) + 2.1;
      s.target.set(lerp(50, 59.5, ease(u / 18)), f.at(57, 54) + lerp(2.6, 3.1, ease(u / 18)), lerp(56, 53, ease(u / 18)));
      s.narrow = new THREE.Vector3(58.5, s.target.y, 53.5);
      s.fov = 48;
      s.exposure = 0.95;
      if (t >= CORE) this.iceCore(site, t, s);
    } else if (t < 74) {
      // 443日目。太陽の向こうの地球へ、日没のアンテナが向く
      const u = (t - 56) / (DRIVE - 56);
      const el = lerp(9, 3, u);
      site.air.set(el, 268, 0, new THREE.Vector3(DISH.x, 0, DISH.z));
      site.base.dish.rotation.set(-(el + 1.2) * THREE.MathUtils.DEG2RAD, (-92 + 180 + 180) * THREE.MathUtils.DEG2RAD, 0);
      this.stand(site, 0, -39.5, -20.5, -1.6, 0, 0);
      s.cut = 3;
      site.scene.environmentIntensity = 0.26;
      s.position.set(lerp(-22, -25, u), 0, lerp(-17, -20, u));
      s.position.y = f.at(s.position.x, s.position.z) + 1.9;
      s.target.set(DISH.x, f.at(DISH.x, DISH.z) + 5.2, DISH.z + lerp(1, 0, u));
      s.narrow = this.toward(site, 0.42);
      s.fov = 46;
      s.exposure = 1.25;
      if (t >= DRIVE) this.homeward(site, t, s);
    } else if (t < 90) {
      // 砂嵐
      const k = smooth(t, 74, 82);
      site.air.set(38, 200, lerp(0.5, 0.97, k), focus);
      site.air.time.value = t;
      site.storm.mesh.visible = true;
      site.storm.gain.value = lerp(0.6, 1.5, k);
      site.base.setGrow(0.55);
      s.cut = 4;
      this.camE(t, s.position);
      s.position.y += f.at(s.position.x, s.position.z) - 0.6;
      s.target.set(-14, 3.2 + f.at(-14, 10), 10);
      s.fov = 46;
      s.exposure = lerp(1.15, 1.35, k);
      s.bloom = 0.6;
      s.shake = 0.012;
      if (this.indoors) {
        const v = ramp(t, INDOORS, 90);
        this.lounge.setTime(t);
        s.cut = 7;
        s.control = 'look';
        s.floor = undefined;
        s.breadth = 0.5;
        s.narrow = new THREE.Vector3(0.42, 1.05, 0.8);
        s.near = 0.05;
        s.far = 60;
        s.position.set(lerp(-0.75, -0.35, v), lerp(1.52, 1.42, v), lerp(-3.0, -2.5, v));
        s.target.set(lerp(0.1, 0.15, v), 1.12, 0.8);
        s.fov = 48;
        s.exposure = 1.05;
        s.bloom = 0.25;
        s.shake = 0;
      }
    } else {
      // 最後の夕暮れ
      const u = (t - 90) / 20;
      // 前半は青い夕日、後半は星が出るまで空を見上げる
      site.air.set(lerp(lerp(5.5, -1.6, ramp(u, 0, 0.55)), -8, ease(ramp(u, 0.5, 1))), 262, 0, new THREE.Vector3(24, 0, 40));
      const night = smooth(u, 0.5, 0.9);
      site.scene.environmentIntensity = lerp(0.2, 0.07, night);
      site.sky.brightness.value = night;
      site.base.setGrow(1);
      const x = 21, z = 44;
      this.stand(site, 0, x, z, -1.72, 0.9, 0.12);
      this.stand(site, 1, x - 1.5, z + 1.75, -1.4, 2.6, 0.1);
      this.stand(site, 2, x + 0.35, z - 0.95, -1.35, 4.2, 0.14);
      // 一人が、沈む太陽のほうを指さす
      site.crew[1]!.point(smooth(u, 0.18, 0.3) * (1 - smooth(u, 0.55, 0.68)));
      s.cut = 5;
      this.camF(t, s.position);
      s.position.set(lerp(27.5, 31, u), 0, lerp(45.2, 47, u));
      s.position.y = f.at(s.position.x, s.position.z) + lerp(1.35, 2.3, u);
      s.target.set(lerp(12, 4, u), f.at(x, z) + 2.1, lerp(42.8, 41, u));
      const up = ease(ramp(u, 0.42, 0.9));
      const look = new THREE.Vector3().setFromSphericalCoords(24, (90 - 13) * THREE.MathUtils.DEG2RAD, (180 - 291) * THREE.MathUtils.DEG2RAD).add(s.position);
      s.target.lerp(look, up);
      s.breadth = 0.55;
      if (up < 1) s.narrow = this.toward(site, 0.16 * (1 - up));
      s.fov = 42;
      s.exposure = lerp(1.35, 2.1, u);
      const seen = smooth(u, 0.55, 0.75);
      const from = s.position;
      site.evening.visible = seen > 0.01;
      this.earth.position.copy(from).addScaledVector(EARTH_DIR, 40_000);
      this.earth.scale.setScalar(1500 * seen);
      // 月は地球のすぐ横に、小さな点で見える
      this.moon.position.copy(from).addScaledVector(EARTH_DIR, 40_000).add(new THREE.Vector3(0, -60, -120));
      this.moon.scale.setScalar(420 * seen);
      this.earthTag.sprite.position.copy(this.earth.position);
      this.earthTag.opacity = smooth(u, 0.72, 0.82);
      s.bloom = 0.4;
    }
    if (t >= 38 || t < 22) site.trail.gain.value ||= 1;
    return s;
  }

  override beforeRender(camera: THREE.PerspectiveCamera): void {
    if (this.indoors) return;
    this.site.prepare(camera);
    if (this.site.evening.visible) this.earthTag.update(camera);
  }
}
