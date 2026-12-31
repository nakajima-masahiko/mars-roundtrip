import * as THREE from 'three/webgpu';
import { ease, lerp, ramp, rng, smooth } from '../core/math';
import { AU_KM } from '../orbit/constants';
import { DAYS, TRANSIT_DAYS, crewPosition, jdAt } from '../orbit/mission';
import { orbitalPeriodDays, planetPosition, type PlanetName } from '../orbit/planets';
import type { V3 } from '../orbit/vec';
import type { Shot } from '../scenes/types';
import { Tag } from './label';
import { Ribbon } from './ribbon';
import type { StarSky } from './stars';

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
export class SystemMap {
  readonly scene = new THREE.Scene();
  private bodies: Body[] = [];
  private path!: Ribbon;
  private readonly marker: THREE.Mesh;
  private readonly belt = asteroidBelt();
  private readonly shipTag: Tag;
  private readonly goalTag = new Tag('到着する場所', 0.036, '#ffb58f');
  private readonly beltTag = new Tag('小惑星帯', 0.034, '#bfa98f');
  private readonly goal = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly start: number;
  private readonly sunLight = new THREE.PointLight(0xfff1de, 3.2, 0, 0);

  /** back が真なら、火星から地球への帰り道を描く */
  constructor(sky: StarSky, maps: { earth: THREE.Texture; mars: THREE.Texture }, private readonly back = false) {
    const { scene } = this;
    const start = back ? DAYS.departMars : DAYS.departEarth, end = start + TRANSIT_DAYS;
    this.start = start;
    this.shipTag = new Tag('かなた', 0.044, '#ffb58f', back ? 'above' : 'below');
    // 黄道が水平。星も実際の向きに合わせる
    sky.setOrientation(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 - 0.4091, 0, 0)));
    sky.brightness.value = 0.7;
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
      const from = start - period, to = end + 5;
      for (let i = 0; i <= n; i++) pts.push(place(planetPosition(name, jdAt(from + ((to - from) * i) / n))));
      const orbit = new Ribbon(pts, color, 2.6, { trail: 0.92, ahead: 0.35 });
      const tag = new Tag(title, 0.04, '#f4efe9', name === 'earth' ? 'left' : name === 'mars' ? 'right' : back ? 'below' : 'above');
      scene.add(mesh, orbit.mesh, tag.sprite);
      this.bodies.push({ name, mesh, orbit, period, tag });
    }
    const route = (from: number) => Array.from({ length: 241 }, (_, i) => place(crewPosition(from + 0.0005 + (i / 240) * (TRANSIT_DAYS - 0.001))));
    this.path = new Ribbon(route(start), [1.7, 0.62, 0.24], 5, { ahead: 0.35 });
    // 帰り道の図には、行きに通った道も薄く残す
    if (back) scene.add(new Ribbon(route(DAYS.departEarth), [0.34, 0.14, 0.07], 3).mesh);
    this.marker = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(6, 3.4, 2) }));
    place(planetPosition(back ? 'earth' : 'mars', jdAt(end)), this.goal);
    scene.add(this.belt, this.path.mesh, this.marker, this.shipTag.sprite, this.goalTag.sprite, this.beltTag.sprite);
  }

  update(t: number, day: number, s: Shot): void {
    const { back } = this;
    const jd = jdAt(day);
    for (const b of this.bodies) {
      place(planetPosition(b.name, jd), b.mesh.position);
      b.mesh.rotation.y = day * 0.9;
      b.orbit.head.value = (day - this.start + b.period) / (TRANSIT_DAYS + 5 + b.period);
      b.tag.sprite.position.copy(b.mesh.position);
      b.tag.opacity = smooth(t, 0.8, 2);
    }
    // 帯の平均の公転周期は、およそ4.6年
    this.belt.rotation.y = (day / 1680) * Math.PI * 2;
    this.path.head.value = (day - this.start) / TRANSIT_DAYS;
    place(crewPosition(Math.min(day, this.start + TRANSIT_DAYS - 0.01)), this.marker.position);
    this.shipTag.sprite.position.copy(this.marker.position);
    this.shipTag.opacity = back ? smooth(t, 2, 2.8) : smooth(t, 3, 4.5);
    // 火星の横を通るときに、火星の名前と重ならないようにする
    if (!back) this.shipTag.drop(smooth(t, 14, 22));
    this.goalTag.sprite.position.copy(this.goal);
    this.goalTag.opacity = back ? smooth(t, 1.6, 2.6) : smooth(t, 7, 9);
    this.beltTag.opacity = back ? 0 : 0.85 * smooth(t, 10, 12);

    const u = back ? ramp(t, 0, 9) : ease(ramp(t, 0, 30));
    const az = back ? lerp(0.2, 0.5, u) : lerp(-0.35, 0.62, u), el = back ? 1 : lerp(1.2, 0.8, u), d = back ? lerp(400, 375, u) : lerp(450, 365, u);
    s.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
    s.target.set(lerp(0, 8, u), 0, lerp(0, 4, u));
    s.fov = 42;
    // 縦長の画面では図が小さくなるので、後半は船のいる側へ寄る
    const near = back ? ease(ramp(t, 1, 7)) * 0.8 : ease(ramp(t, 9, 22));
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
