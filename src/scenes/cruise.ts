import * as THREE from 'three/webgpu';
import { rng, breathe, ease, lerp, ramp, smooth, track } from '../core/math';
import { AU_KM } from '../orbit/constants';
import { DAYS, TRANSIT_DAYS, crewPosition, jdAt } from '../orbit/mission';
import { orbitalPeriodDays, planetPosition, type PlanetName } from '../orbit/planets';
import type { V3 } from '../orbit/vec';
import { environment } from '../objects/env';
import { createFullShip, type FullShip } from '../objects/fleet';
import { createAstronaut, type Astronaut } from '../objects/base';
import { Berth, PORTHOLE } from '../objects/berth';
import { createCrew, type Crew } from '../objects/crew';
import { createHabitat, FLOOR, SEATS, TREADMILL } from '../objects/habitat';
import { Tag } from '../objects/label';
import { Ribbon } from '../objects/ribbon';
import { RING_SPEED } from '../objects/ship';
import { StarSky } from '../objects/stars';
import { SpaceScene, galaxyTilt } from './space';
import type { SceneContext, Shot } from './types';

/** 1天文単位を100とする */
const S = 100;
const place = (r: V3, out = new THREE.Vector3()) => out.set((r[0] / AU_KM) * S, (r[2] / AU_KM) * S, (-r[1] / AU_KM) * S);

interface Body {
  name: PlanetName;
  mesh: THREE.Mesh;
  orbit: Ribbon;
  period: number;
  tag: Tag;
}

/** 火星の外側に広がる小惑星帯。広がり方は実際の分布に合わせ、一つずつの位置は乱数で決める */
function asteroidBelt(): THREE.InstancedMesh {
  const n = 5200, r = rng(1801);
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }), n);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    // 太陽から2.1〜3.3天文単位。木星の影響で、2.5と2.82の付近は少ない
    let au = 0;
    do au = 2.7 + (r() + r() - 1) * 0.62; while (Math.abs(au - 2.5) < 0.025 || Math.abs(au - 2.82) < 0.025);
    const a = r() * Math.PI * 2, size = 0.2 + 0.42 * r() ** 6;
    m.makeScale(size, size, size).setPosition(Math.cos(a) * au * S, (r() + r() - 1) * 0.16 * S, Math.sin(a) * au * S);
    mesh.setMatrixAt(i, m);
    const k = 0.05 + 0.2 * r();
    mesh.setColorAt(i, c.setRGB(k, k * 0.74, k * 0.52));
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** 太陽系の俯瞰図。惑星の大きさは強調している */
class SystemMap {
  readonly scene = new THREE.Scene();
  private bodies: Body[] = [];
  private path!: Ribbon;
  private readonly marker: THREE.Mesh;
  private readonly belt = asteroidBelt();
  private readonly shipTag = new Tag('かなた', 0.044, '#ffb58f', 'below');
  private readonly goalTag = new Tag('到着する場所', 0.036, '#ffb58f');
  private readonly beltTag = new Tag('小惑星帯', 0.034, '#bfa98f');
  private readonly goal = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly sunLight = new THREE.PointLight(0xfff1de, 3.2, 0, 0);

  constructor(ctx: SceneContext, sky: StarSky, maps: { earth: THREE.Texture; mars: THREE.Texture }) {
    const { scene } = this;
    // 惑星の夜の側も、図として見分けられる明るさにする
    scene.add(sky.group, this.sunLight, new THREE.AmbientLight(0xffffff, 1.1));
    const sunMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(9, 6.6, 3.9) });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(7, 48, 24), sunMat));

    const spec: [PlanetName, string, number, THREE.MeshStandardMaterialParameters, [number, number, number]][] = [
      ['mercury', '水星', 2.6, { color: 0x8c7f74 }, [0.12, 0.11, 0.1]],
      ['venus', '金星', 4.6, { color: 0xd9b27a }, [0.2, 0.16, 0.1]],
      ['earth', '地球', 5.4, { map: maps.earth }, [0.12, 0.27, 0.6]],
      ['mars', '火星', 4.4, { map: maps.mars }, [0.6, 0.23, 0.1]],
    ];
    for (const [name, title, r, mat, color] of spec) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 24), new THREE.MeshStandardNodeMaterial({ ...mat, roughness: 1 }));
      const period = orbitalPeriodDays(name);
      const pts: THREE.Vector3[] = [];
      const n = 360;
      // 旅の終わりまで使えるように、出発の一周前から到着までの線を引く
      const from = -period, to = TRANSIT_DAYS + 5;
      for (let i = 0; i <= n; i++) pts.push(place(planetPosition(name, jdAt(from + ((to - from) * i) / n))));
      const orbit = new Ribbon(pts, color, 2.6, { trail: 0.92, ahead: 0.35 });
      const tag = new Tag(title, 0.04, '#f4efe9', name === 'earth' ? 'left' : name === 'mars' ? 'right' : 'above');
      scene.add(mesh, orbit.mesh, tag.sprite);
      this.bodies.push({ name, mesh, orbit, period, tag });
    }
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 240; i++) pts.push(place(crewPosition((i / 240) * (DAYS.arriveMars - 0.001))));
    this.path = new Ribbon(pts, [1.7, 0.62, 0.24], 5, { ahead: 0.35 });
    this.marker = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(6, 3.4, 2) }));
    place(planetPosition('mars', jdAt(DAYS.arriveMars)), this.goal);
    scene.add(this.belt, this.path.mesh, this.marker, this.shipTag.sprite, this.goalTag.sprite, this.beltTag.sprite);
    void ctx;
  }

  update(t: number, day: number, s: Shot): void {
    const jd = jdAt(day);
    for (const b of this.bodies) {
      place(planetPosition(b.name, jd), b.mesh.position);
      b.mesh.rotation.y = day * 0.9;
      b.orbit.head.value = (day + b.period) / (TRANSIT_DAYS + 5 + b.period);
      b.tag.sprite.position.copy(b.mesh.position);
      b.tag.opacity = smooth(t, 0.8, 2);
    }
    // 帯の平均の公転周期は、およそ4.6年
    this.belt.rotation.y = (day / 1680) * Math.PI * 2;
    this.path.head.value = day / DAYS.arriveMars;
    place(crewPosition(Math.min(day, DAYS.arriveMars - 0.01)), this.marker.position);
    this.shipTag.sprite.position.copy(this.marker.position);
    this.shipTag.opacity = smooth(t, 3, 4.5);
    // 火星の横を通るときに、火星の名前と重ならないようにする
    this.shipTag.drop(smooth(t, 14, 22));
    this.goalTag.sprite.position.copy(this.goal);
    this.goalTag.opacity = smooth(t, 7, 9);
    this.beltTag.opacity = 0.85 * smooth(t, 10, 12);

    const u = ease(ramp(t, 0, 30));
    const az = lerp(-0.35, 0.62, u), el = lerp(1.2, 0.8, u), d = lerp(450, 365, u);
    s.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
    s.target.set(lerp(0, 8, u), 0, lerp(0, 4, u));
    s.fov = 42;
    // 縦長の画面では図が小さくなるので、後半は船のいる側へ寄る
    const near = ease(ramp(t, 9, 22));
    s.dolly = lerp(lerp(0.76, 0.94, u), 0.6, near);
    s.narrow = this.side.copy(this.marker.position).multiplyScalar(0.62 * near).lerp(s.target, 1 - near);
    s.near = 1;
    s.far = 9000;
    s.exposure = 1;
    s.bloom = 0.4;
    s.pitch = [-1.4, 1.5];
    s.note = '惑星の大きさは強調表示';
  }

  beforeRender(camera: THREE.PerspectiveCamera): void {
    // 縦長の画面では図が小さくなるので、文字も小さくして重なりを防ぐ
    const tall = camera.aspect < 1, size = tall ? 0.7 : 1;
    this.beltTag.sprite.position.set((tall ? -0.4 : -2.15) * S, 0, (tall ? -2.6 : -1.25) * S);
    for (const b of this.bodies) b.tag.update(camera, size);
    for (const tag of [this.shipTag, this.goalTag, this.beltTag]) tag.update(camera, size);
  }
}

/** 回転居住区の床に立たせる。turn が 0 で進む向き、π/2 で +z の壁を向く */
function stand(g: THREE.Object3D, a: number, z: number, turn: number): void {
  const up = new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0);
  const ahead = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
  const f = ahead.multiplyScalar(Math.cos(turn)).add(new THREE.Vector3(0, 0, Math.sin(turn)));
  g.position.set(Math.cos(a) * FLOOR, Math.sin(a) * FLOOR, z);
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, f), up, f));
}

const GALAXY = galaxyTilt(new THREE.Vector3(0.12, -0.16, -1), new THREE.Vector3(0.55, 1, 0));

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
    // 俯瞰図は黄道が水平。星も実際の向きに合わせる
    mapSky.setOrientation(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 - 0.4091, 0, 0)));
    mapSky.brightness.value = 0.7;
    await breathe();
    this.map = new SystemMap(this.ctx, mapSky, { earth, mars });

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

  private readonly camOut = track([[57, 62, 34, 152], [70, -46, 58, 176]]);

  update(t: number, day: number): Shot {
    const s = this.shot;
    s.fade = Math.max(smooth(1.4 - t, 0, 1.4), 1 - Math.min(1, Math.abs(t - EVA) / 0.7), smooth(t, 29.2, 30) * (1 - smooth(t, 30, 31)), smooth(t, 44.2, 45) * (1 - smooth(t, 45, 46.2)), 1 - Math.min(1, Math.abs(t - 57) / 0.7), smooth(t, 69, 70));
    s.note = undefined;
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
      this.phase = 1;
      const u = t - 30;
      this.insideSky.setOrientation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -u * RING_SPEED).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.9, 0))));
      const v = u * 0.026 - 0.12;
      stand(this.walker.group, v, -0.42, 0);
      this.walker.walk(((v * FLOOR) / 1.35) * Math.PI * 2, 1);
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
