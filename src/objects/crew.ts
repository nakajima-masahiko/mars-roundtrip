import * as THREE from 'three/webgpu';
import { positionLocal, smoothstep, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export interface CrewLook {
  suit: number;
  trim: number;
  skin: number;
  hair: number;
  /** 結んだ長い髪 */
  long?: boolean;
  /** 与圧服のヘルメット。透明な面はなく、前だけ開けて見せる */
  helmet?: boolean;
}

export interface Crew {
  group: THREE.Group;
  walk(phase: number, amount: number): void;
  /** 腰かけて、手を前の机に置く */
  sit(t: number): void;
  /** 立って、前の棚へ手を伸ばす */
  tend(t: number): void;
  /** 食卓につく。sip が 1 で、右手の器を口へ運ぶ */
  dine(t: number, sip: number): void;
  /** 右手を高く上げて振る。amount が 0 で、手を縁に置く */
  wave(t: number, amount: number): void;
  /** 腰かけて盤をのぞきこむ。move が 1 で、右手を盤へ伸ばす */
  think(t: number, move: number): void;
  /** 立って腕を組み、下を見る */
  watch(t: number): void;
  /** 腰かけて弦楽器を弾く */
  play(t: number): void;
  /** 重さのない所で浮く。reach が 1 で、両手を前へ差し出す */
  float(t: number, reach: number): void;
  /** 足を伸ばして座り、両手に持ったものを読む。ときどき窓へ目を上げる */
  rest(t: number): void;
  /** 走る */
  run(phase: number): void;
  /** 右手。持ち物をここへ付ける */
  hand: THREE.Object3D;
}

/** 色を頂点に持たせ、1つの材質で描けるようにする */
class Part {
  private list: THREE.BufferGeometry[] = [];
  add(color: number, geo: THREE.BufferGeometry, at: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], rot: [number, number, number] = [0, 0, 0]): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    const c = new THREE.Color(color);
    const a = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.list.push(g);
    return this;
  }
  build(mat: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(mergeGeometries(this.list, false)!, mat);
  }
}

const lathe = (pts: [number, number][], seg = 24) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const ball = (r: number) => new THREE.SphereGeometry(r, 24, 18);

let shadow: THREE.NodeMaterial | undefined;
/** 足元のぼんやりした影 */
export function footShade(r = 0.42): THREE.Mesh {
  if (!shadow) {
    shadow = new THREE.NodeMaterial();
    shadow.transparent = true;
    shadow.depthWrite = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    shadow.fragmentNode = vec4(0, 0, 0, (smoothstep(1, 0, (positionLocal as any).xz.length()) as any).pow(1.4).mul(0.62));
  }
  const g = new THREE.CircleGeometry(1, 28);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, shadow);
  m.position.y = 0.022;
  m.scale.setScalar(r);
  return m;
}

let shared: THREE.MeshStandardNodeMaterial | undefined;

/** 船内服の乗員。身長約1.72 m、正面は +z、足元が原点 */
export function createCrew(look: CrewLook): Crew {
  const mat = shared ??= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86 });
  const { suit, trim, skin, hair } = look;
  const group = new THREE.Group();
  const hips = new THREE.Group();
  group.add(hips, footShade());
  const SHOE = 0xd8d4ca;

  const torso = new Part();
  torso.add(suit, lathe([[0.001, 0.84], [0.13, 0.85], [0.158, 0.92], [0.142, 1.03], [0.15, 1.14], [0.176, 1.27], [0.17, 1.36], [0.115, 1.425], [0.062, 1.45], [0.001, 1.455]]), [0, 0, 0], [1.06, 1, 0.7]);
  torso.add(trim, lathe([[0.15, 1.012], [0.151, 1.016], [0.151, 1.048], [0.15, 1.052]]), [0, 0, 0], [1.07, 1, 0.73]);
  torso.add(trim, lathe([[0.06, 1.425], [0.072, 1.43], [0.066, 1.468], [0.055, 1.47]]), [0, 0, 0], [1, 1, 0.95]);
  // 背中の切り替え
  torso.add(trim, new RoundedBoxGeometry(0.24, 0.035, 0.02, 2, 0.008), [0, 1.33, -0.118]);
  torso.add(skin, lathe([[0.05, 1.42], [0.047, 1.5], [0.055, 1.56], [0.001, 1.57]]), [0, 0, -0.004]);
  hips.add(torso.build(mat));

  const head = new Part();
  head.add(skin, ball(0.1), [0, 0.1, 0.008], [0.8, 1.13, 0.95]);
  head.add(skin, ball(0.062), [0, 0.035, 0.028], [0.86, 0.8, 0.9]);
  head.add(skin, ball(0.017), [0, 0.092, 0.104], [0.7, 1.1, 0.9]);
  // 目、眉、口。遠目に表情がわかる程度の、小さなしるし
  for (const s of [-1, 1]) {
    head.add(0xf2ece4, ball(0.0125), [s * 0.031, 0.108, 0.0875], [1.15, 0.75, 0.5]);
    head.add(0x1a1210, ball(0.0078), [s * 0.0305, 0.108, 0.0925], [0.9, 1, 0.5]);
    head.add(hair, new RoundedBoxGeometry(0.03, 0.0055, 0.008, 1, 0.0025), [s * 0.032, 0.13, 0.0935], [1, 1, 1], [0, s * 0.3, -s * 0.08]);
  }
  head.add(new THREE.Color(skin).multiplyScalar(0.55).getHex(), new RoundedBoxGeometry(0.034, 0.005, 0.008, 1, 0.002), [0, 0.04, 0.0895]);
  for (const s of [-1, 1]) head.add(skin, ball(0.026), [s * 0.08, 0.09, -0.002], [0.4, 1, 0.7]);
  head.add(hair, new THREE.SphereGeometry(0.111, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.56), [0, 0.112, -0.013], [0.84, 1.12, 0.98], [-0.42, 0, 0]);
  if (look.long) {
    head.add(hair, ball(0.05), [0, 0.13, -0.125], [0.9, 1, 0.8]);
    head.add(hair, lathe([[0.001, -0.2], [0.02, -0.17], [0.036, -0.06], [0.03, 0.03], [0.001, 0.05]], 16), [0, 0.1, -0.142], [1, 1, 0.7], [0.12, 0, 0]);
  }
  if (look.helmet) {
    head.add(0xe9e6de, new THREE.SphereGeometry(0.158, 32, 22, Math.PI * 0.88, Math.PI * 1.24, 0, Math.PI * 0.82), [0, 0.1, -0.012], [0.93, 1.06, 1]);
    head.add(trim, lathe([[0.118, 0], [0.13, 0.006], [0.13, 0.036], [0.118, 0.042]], 32), [0, -0.045, -0.012]);
    head.add(trim, new RoundedBoxGeometry(0.03, 0.2, 0.014, 2, 0.006), [0, 0.15, -0.164], [1, 1, 1], [-0.22, 0, 0]);
  }
  const neck = new THREE.Group();
  neck.position.y = 1.52;
  neck.add(head.build(mat));
  hips.add(neck);

  const limb = (x: number, y: number, len: number, upper: Part, lower: Part): [THREE.Group, THREE.Group] => {
    const a = new THREE.Group(), b = new THREE.Group();
    a.position.set(x, y, 0);
    b.position.y = -len;
    a.add(upper.build(mat), b);
    b.add(lower.build(mat));
    hips.add(a);
    return [a, b];
  };
  const legs = [-1, 1].map((s) => limb(s * 0.082, 0.89, 0.42,
    new Part().add(suit, lathe([[0.001, -0.45], [0.055, -0.44], [0.062, -0.36], [0.082, -0.14], [0.088, -0.02], [0.084, 0.03], [0.062, 0.07], [0.035, 0.086], [0.001, 0.09]])).add(suit, ball(0.096), [s * -0.006, 0.01, -0.012], [0.92, 0.95, 0.95]),
    new Part()
      .add(suit, lathe([[0.001, -0.385], [0.05, -0.38], [0.052, -0.3], [0.064, -0.14], [0.06, -0.01], [0.045, 0.045], [0.001, 0.06]]))
      .add(SHOE, new RoundedBoxGeometry(0.092, 0.075, 0.25, 3, 0.034), [0, -0.43, 0.04])
      .add(trim, new RoundedBoxGeometry(0.098, 0.022, 0.258, 2, 0.01), [0, -0.46, 0.04])));
  const arms = [-1, 1].map((s) => limb(s * 0.19, 1.36, 0.27,
    new Part().add(suit, lathe([[0.001, -0.29], [0.042, -0.28], [0.048, -0.16], [0.058, -0.02], [0.044, 0.045], [0.001, 0.06]])).add(trim, lathe([[0.052, -0.14], [0.0535, -0.135], [0.055, -0.1], [0.054, -0.095]])),
    new Part()
      .add(suit, lathe([[0.001, -0.225], [0.034, -0.22], [0.042, -0.1], [0.044, 0], [0.034, 0.035], [0.001, 0.045]]))
      .add(skin, ball(0.04), [0, -0.275, 0.006], [0.55, 1.35, 0.95])
      .add(skin, ball(0.014), [-s * 0.018, -0.262, 0.036], [0.9, 2, 0.9], [-0.4, 0, 0])));

  const set = (i: number, hip: number, knee: number, shoulder: number, elbow: number, out = 0.09) => {
    legs[i]![0].rotation.set(hip, 0, 0);
    legs[i]![1].rotation.set(knee, 0, 0);
    arms[i]![0].rotation.set(shoulder, 0, (i ? 1 : -1) * out);
    arms[i]![1].rotation.set(elbow, 0, 0);
  };
  return {
    group,
    hand: arms[1]![1],
    dine(t, sip) {
      hips.position.set(0, -0.37, 0);
      hips.rotation.set(0.06, 0, 0);
      const talk = (1 - sip) * Math.max(0, Math.sin(t * 0.55));
      set(0, -1.55, 1.42, -0.5 - 0.22 * talk + 0.05 * Math.sin(t * 3.1) * talk, -1.1 - 0.5 * talk + 0.08 * Math.sin(t * 2.3) * talk, 0.1);
      set(1, -1.55, 1.36, -0.55 - 0.45 * sip, -1.05 - 1.02 * sip, 0.06 - 0.16 * sip);
      neck.rotation.set(0.05 - 0.14 * sip + 0.04 * Math.sin(t * 1.3) * talk, 0.08 * Math.sin(t * 0.37), 0);
    },
    wave(t, k) {
      hips.position.set(0, 0, 0);
      hips.rotation.set(0.04, 0.05 * Math.sin(t * 0.9), 0.03 * Math.sin(t * 4.2) * k);
      set(0, 0, 0.04, -0.5, -0.9, 0.35);
      set(1, 0, 0.04, -0.5 - 2.35 * k, -0.9 + 0.65 * k, 0.35);
      arms[1]![0].rotation.z = 0.35 + k * (0.1 + 0.32 * Math.sin(t * 4.2));
      neck.rotation.set(-0.06 * k, 0.1 * Math.sin(t * 0.6), 0);
    },
    think(t, k) {
      hips.position.set(0, -0.37, 0);
      hips.rotation.set(0.2 + 0.1 * k + 0.01 * Math.sin(t * 1.1), 0, 0);
      set(0, -1.62, 1.45, -0.62, -0.95, 0.12);
      // 右手はあごの近く。指すときに盤へ伸びる
      set(1, -1.62, 1.45, -0.75 - 0.45 * k, -1.95 + 1.35 * k, 0.05 - 0.2 * (1 - k));
      neck.rotation.set(0.24 + 0.03 * Math.sin(t * 0.8), 0.05 * Math.sin(t * 0.5), 0.05 * (1 - k));
    },
    watch(t) {
      hips.position.set(0, 0.004 * Math.sin(t * 1.4), 0);
      hips.rotation.set(0.05, 0.05 * Math.sin(t * 0.4), 0);
      set(0, 0.02, 0.05, -0.55, -1.5, 0.02);
      set(1, -0.06, 0.05, -0.6, -1.45, 0.02);
      arms[0]![1].rotation.set(-1.5, 0, 0.75);
      arms[1]![1].rotation.set(-1.45, 0, -0.75);
      neck.rotation.set(0.32, 0.1 * Math.sin(t * 0.45), 0);
    },
    play(t) {
      hips.position.set(0, -0.37, 0);
      hips.rotation.set(0.1, 0.05 * Math.sin(t * 0.8), 0.02 * Math.sin(t * 1.6));
      set(0, -1.5, 1.4, -0.3 + 0.05 * Math.sin(t * 6.4), -1.5 + 0.1 * Math.sin(t * 6.4), 0.1);
      set(1, -1.62, 1.5, -0.75, -1.2 + 0.05 * Math.sin(t * 1.9), 0.3);
      arms[0]![1].rotation.z = 0.7;
      neck.rotation.set(0.2 + 0.04 * Math.sin(t * 1.6), 0.2, 0.06 * Math.sin(t * 0.8));
    },
    float(t, k) {
      hips.position.set(0, 0, 0);
      hips.rotation.set(0.12, 0, 0);
      const s = 0.06 * Math.sin(t * 0.7);
      set(0, -0.62 + s, 0.95, -0.55 - 0.75 * k + s, -0.75 + 0.1 * k, 0.42 - 0.3 * k);
      set(1, -0.34 - s, 0.7, -0.45 - 0.6 * k - s, -0.85 + 0.2 * k, 0.5 - 0.3 * k);
      neck.rotation.set(0.02 + 0.03 * Math.sin(t * 0.9), 0.1 * Math.sin(t * 0.45), 0);
    },
    rest(t) {
      hips.position.set(0, 0, 0);
      hips.rotation.set(-0.12 + 0.008 * Math.sin(t * 1.2), 0, 0);
      set(0, -1.38, 0.04, -0.72, -1.25, 0.02);
      set(1, -2.02, 1.32, -0.78, -1.2, 0.02);
      arms[0]![1].rotation.z = 0.32;
      arms[1]![1].rotation.z = -0.32;
      const up = Math.max(0, Math.min(1, (Math.sin(t * 0.62 - 1.2) - 0.2) * 2.2));
      neck.rotation.set(0.36 - 0.34 * up, 0.62 * up, 0.04);
    },
    run(p) {
      for (const i of [0, 1]) {
        const s = Math.sin(p + i * Math.PI);
        set(i, -0.28 - s * 0.66, 0.35 + Math.max(0, Math.sin(p + i * Math.PI - 1.7)) * 1.35, s * 0.62, -1.45);
      }
      hips.position.set(0, 0.035 * Math.abs(Math.cos(p)) - 0.045, 0);
      hips.rotation.set(0.12, Math.sin(p) * 0.09, 0);
      neck.rotation.set(-0.06, -Math.sin(p) * 0.09, 0);
    },
    walk(p, m) {
      for (const i of [0, 1]) {
        const s = Math.sin(p + i * Math.PI);
        set(i, -s * 0.44 * m, Math.max(0, Math.sin(p + i * Math.PI - 1.2)) * 0.8 * m + 0.04, s * 0.36 * m, -0.22 - 0.2 * m);
      }
      hips.position.set(0, -0.02 * m * (1 - Math.cos(p * 2)) * 0.5, 0);
      hips.rotation.set(0.03 * m, Math.sin(p) * 0.06 * m, 0);
      neck.rotation.set(0, -Math.sin(p) * 0.06 * m, 0);
    },
    sit(t) {
      hips.position.set(0, -0.37, 0);
      hips.rotation.set(0.1, 0, 0);
      for (const i of [0, 1]) set(i, -1.55, 1.4, -0.62 + 0.02 * Math.sin(t * 5 + i * 2), -1.02 + 0.03 * Math.sin(t * 7.3 + i * 1.7), 0.06);
      neck.rotation.set(0.08 + 0.03 * Math.sin(t * 0.7), 0.1 * Math.sin(t * 0.43), 0);
    },
    tend(t) {
      hips.position.set(0, -0.01, 0);
      hips.rotation.set(0.14 + 0.02 * Math.sin(t * 0.8), 0.06 * Math.sin(t * 0.5), 0);
      set(0, -0.02, 0.06, -0.78 + 0.1 * Math.sin(t * 1.1), -0.62 + 0.12 * Math.sin(t * 1.7), 0.05);
      set(1, -0.1, 0.05, -0.62 + 0.08 * Math.sin(t * 0.9 + 1), -0.85 + 0.1 * Math.sin(t * 1.4 + 2), 0.05);
      neck.rotation.set(0.3, 0.12 * Math.sin(t * 0.5), 0);
    },
  };
}
