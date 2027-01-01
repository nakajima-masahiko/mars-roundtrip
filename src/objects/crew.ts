import * as THREE from 'three/webgpu';
import { Fn, attribute, mx_noise_float, normalLocal, positionLocal, smoothstep, transformNormalToView, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth } from '../core/math';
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
  /** 立って、右手に摘んだものを顔へ寄せる。k が 0 で、前の茎へ手を伸ばす */
  smell(t: number, k: number): void;
  /** 立って、身ぶりをまじえて話す。k が 1 で、直前の姿勢から完全に移る */
  speak(t: number, k: number): void;
  /** 顔だけを、体の正面から yaw の向きへ */
  look(yaw: number, k: number): void;
  /** 走る */
  run(phase: number): void;
  /** 右手。持ち物をここへ付ける */
  hand: THREE.Object3D;
}

const weave = (g: THREE.BufferGeometry, v: number) => g.setAttribute('weave', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(v), 1));

/** 色を頂点に持たせ、1つの材質で描けるようにする */
class Part {
  private list: THREE.BufferGeometry[] = [];
  /** cloth は布の色。その色の面だけに、しわを寄せる */
  constructor(private readonly cloth = -1) {}
  add(color: number, geo: THREE.BufferGeometry, at: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], rot: [number, number, number] = [0, 0, 0]): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    const c = new THREE.Color(color);
    const a = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    weave(g, color === this.cloth ? 1 : 0);
    this.list.push(g);
    return this;
  }
  /** 色のついた形を、そのまま加える */
  raw(g: THREE.BufferGeometry): this {
    if (!g.hasAttribute('weave')) weave(g, 0);
    this.list.push(g);
    return this;
  }
  merge(): THREE.BufferGeometry {
    return mergeGeometries(this.list, false)!;
  }
  build(mat: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(this.merge(), mat);
  }
}

const lathe = (pts: [number, number][], seg = 24) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const ball = (r: number) => new THREE.SphereGeometry(r, 24, 18);

const bell = (x: number, w: number) => Math.exp(-((x / w) ** 2));

/** 口もとの、かすかなほほえみ。口の端を持ち上げる */
const smile = (x: number) => Math.min(0.0065, 17 * x * x);

/** 頭の表面。d は中心からの向き、lift は表面からの高さ。首のつけ根が原点 */
function headPoint(d: THREE.Vector3, lift = 0): THREE.Vector3 {
  const { x, y, z } = d;
  const low = smooth(-y, 0.05, 0.95), front = Math.max(0, z);
  // 額から頭頂は丸く、あごへ向かって細くなる
  let px = x * 0.0775 * (1 - 0.3 * low * (0.4 + 0.6 * front)) * (1 - 0.05 * bell(y - 0.35, 0.3) * front);
  let py = 0.1 + y * (y > 0 ? 0.116 : 0.102);
  let pz = z * (z > 0 ? 0.086 : 0.1) + 0.002 + low * front * 0.006;
  if (z > 0) {
    const side = Math.abs(px), h = py, m = h - smile(px);
    // 鼻すじ、鼻先、目のくぼみ、ほお、くちびる、あご先
    pz += 0.0155 * bell(side, 0.0095) * smooth(h, 0.066, 0.078) * (1 - smooth(h, 0.078, 0.122));
    pz += 0.004 * bell(side, 0.017) * bell(h - 0.075, 0.009);
    pz -= 0.0062 * bell(side - 0.031, 0.017) * bell(h - 0.108, 0.013);
    pz += 0.003 * bell(side - 0.036, 0.018) * bell(h - 0.079, 0.018);
    pz += 0.0034 * bell(px, 0.018) * (bell(m - 0.0525, 0.0045) + bell(m - 0.0425, 0.0052));
    pz -= 0.0022 * bell(px, 0.022) * bell(m - 0.0475, 0.0022);
    pz += 0.0045 * bell(px, 0.022) * bell(h - 0.018, 0.012);
  }
  const p = new THREE.Vector3(px, py, pz);
  if (lift) p.addScaledVector(new THREE.Vector3(x / 0.08, y / 0.11, z / 0.092).normalize(), lift);
  return p;
}

/** 球の頂点を動かして作る形。at が位置を、paint が色を決める */
function sculpt(w: number, h: number, at: (d: THREE.Vector3) => THREE.Vector3, paint: (p: THREE.Vector3, d: THREE.Vector3) => THREE.Color): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3), d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i);
    const p = at(d), c = paint(p, d);
    pos.setXYZ(i, p.x, p.y, p.z);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // 継ぎ目の両側で、法線をそろえる
  const n = g.getAttribute('normal') as THREE.BufferAttribute, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let r = 0; r <= h; r++) {
    const i = r * (w + 1), j = i + w;
    a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, j)).normalize();
    n.setXYZ(i, a.x, a.y, a.z);
    n.setXYZ(j, a.x, a.y, a.z);
  }
  return g.toNonIndexed();
}

/** 顔と頭。くちびるとほおに、わずかに赤みをさす */
function skull(skin: number): THREE.BufferGeometry {
  const base = new THREE.Color(skin), lip = base.clone().multiply(new THREE.Color(0.86, 0.56, 0.54)), flush = base.clone().multiply(new THREE.Color(1.02, 0.84, 0.8)), c = new THREE.Color();
  return sculpt(60, 48, (d) => headPoint(d), (p) => {
    c.copy(base);
    if (p.z > 0.04) {
      const side = Math.abs(p.x), m = p.y - smile(p.x);
      c.lerp(flush, 0.55 * (bell(side - 0.04, 0.018) * bell(p.y - 0.075, 0.018) + bell(side, 0.012) * bell(p.y - 0.075, 0.01)));
      c.lerp(lip, 0.85 * bell(p.x, 0.0195) ** 1.5 * Math.max(bell(m - 0.0525, 0.005), bell(m - 0.0425, 0.0055)));
      c.multiplyScalar(1 - 0.4 * bell(p.x, 0.023) * bell(m - 0.0475, 0.0018));
    }
    return c;
  });
}

/** 髪。頭の表面から少し浮かせ、生えぎわでは皮膚の下へもぐらせる */
function hairCap(color: number, long: boolean): THREE.BufferGeometry {
  const base = new THREE.Color(color), c = new THREE.Color();
  // 正面からの角度ごとの、生えぎわの高さ
  const line = long ? [[0, 0.5], [0.45, 0.44], [0.95, 0.24], [1.3, -0.02], [1.75, -0.02], [2.1, -0.34], [3.15, -0.5]] : [[0, 0.52], [0.5, 0.54], [0.95, 0.36], [1.22, -0.12], [1.42, -0.1], [1.62, 0.1], [1.95, -0.22], [3.15, -0.56]];
  const edge = (a: number) => {
    let i = 1;
    while (i < line.length - 1 && line[i]![0]! < a) i++;
    const [a0, y0] = line[i - 1]!, [a1, y1] = line[i]!;
    return y0! + (y1! - y0!) * smooth(a, a0!, a1!);
  };
  const strand = (d: THREE.Vector3) => {
    // 後ろで結ぶ髪は結び目へ、短い髪はつむじから流れる
    const k = long ? Math.atan2(d.x, d.y - 0.42) : Math.atan2(d.x - 0.12, d.z + 0.35);
    return Math.sin(k * 34 + Math.sin(d.y * 9) * 0.8) * 0.5 + Math.sin(k * 79 + d.y * 5) * 0.5;
  };
  return sculpt(60, 40, (d) => {
    const m = smooth(d.y - edge(Math.abs(Math.atan2(d.x, d.z))), -0.05, 0.13);
    const thick = long ? 0.0095 : 0.011 + 0.006 * smooth(d.y, 0.3, 1);
    return headPoint(d, -0.006 + m * (0.006 + thick + strand(d) * 0.0011));
  }, (_, d) => c.copy(base).multiplyScalar(1.05 + 0.32 * strand(d)));
}

/** 軽く曲げた手。前腕は -y へ伸び、手のひらは体の側を向く。s は左右 */
function hand(skin: number, s: number): THREE.BufferGeometry {
  const part = new Part();
  part.add(skin, lathe([[0.001, -0.04], [0.021, -0.035], [0.022, 0.02], [0.001, 0.03]], 14), [0, -0.225, 0], [0.8, 1, 1.1]);
  part.add(skin, new RoundedBoxGeometry(0.027, 0.078, 0.076, 3, 0.012), [0, -0.268, 0.002], [1, 1, 1], [0, 0, s * 0.08]);
  const finger = (r: number, x: number, y: number, z: number, len: number, bend: number, lean: number) => {
    let px = x, py = y, a = bend * 0.45;
    for (const l of [len * 0.58, len * 0.46]) {
      const dx = -s * Math.sin(a) * l, dy = -Math.cos(a) * l;
      part.add(skin, new THREE.CapsuleGeometry(r, l, 3, 8), [px + dx / 2, py + dy / 2, z], [1, 1, 1], [lean, 0, -s * a]);
      px += dx;
      py += dy;
      a += bend;
    }
  };
  [[0.0285, 0.062], [0.0105, 0.07], [-0.0075, 0.066], [-0.025, 0.052]].forEach(([z, l], i) => finger(0.0088 - i * 0.0004, -s * 0.002, -0.3, z!, l!, 0.42 + i * 0.07, 0));
  part.add(skin, new THREE.CapsuleGeometry(0.0098, 0.034, 3, 8), [-s * 0.008, -0.262, 0.045], [1, 1, 1], [-0.62, 0, -s * 0.2]);
  part.add(skin, new THREE.CapsuleGeometry(0.0088, 0.026, 3, 8), [-s * 0.014, -0.29, 0.058], [1, 1, 1], [-0.2, 0, -s * 0.35]);
  return part.merge();
}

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

/* eslint-disable @typescript-eslint/no-explicit-any */
/** 肌と布。布の面だけ、法線をゆらして服のしわに見せる */
function clothAndSkin(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86 });
  m.normalNode = Fn(() => {
    const p: any = positionLocal, n: any = normalLocal;
    const fold = (q: any): any => mx_noise_float(q.mul(vec3(9, 21, 9))).mul(0.85).add(mx_noise_float(q.mul(vec3(26, 40, 26))).mul(0.15));
    const e = 0.004, h: any = fold(p);
    const slope: any = vec3(fold(p.add(vec3(e, 0, 0))).sub(h), fold(p.add(vec3(0, e, 0))).sub(h), fold(p.add(vec3(0, 0, e))).sub(h)).div(e);
    const along: any = slope.sub(n.mul(slope.dot(n)));
    return transformNormalToView(n.sub(along.mul(0.0085).mul(attribute('weave', 'float') as any)).normalize()).normalize();
  })();
  return m;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** 船内服の乗員。身長約1.72 m、正面は +z、足元が原点 */
export function createCrew(look: CrewLook): Crew {
  const mat = shared ??= clothAndSkin();
  const { suit, trim, skin, hair } = look;
  const group = new THREE.Group();
  const hips = new THREE.Group();
  group.add(hips, footShade());
  const SHOE = 0xd8d4ca;

  const torso = new Part(suit);
  torso.add(suit, lathe([[0.001, 0.84], [0.13, 0.85], [0.158, 0.92], [0.142, 1.03], [0.15, 1.14], [0.176, 1.27], [0.17, 1.36], [0.115, 1.425], [0.062, 1.45], [0.001, 1.455]]), [0, 0, 0], [1.06, 1, 0.7]);
  torso.add(trim, lathe([[0.15, 1.012], [0.151, 1.016], [0.151, 1.048], [0.15, 1.052]]), [0, 0, 0], [1.07, 1, 0.73]);
  torso.add(trim, lathe([[0.06, 1.425], [0.072, 1.43], [0.066, 1.468], [0.055, 1.47]]), [0, 0, 0], [1, 1, 0.95]);
  // 背中の切り替え
  torso.add(trim, new RoundedBoxGeometry(0.12, 0.03, 0.014, 2, 0.006), [0, 1.33, -0.1155], [1, 1, 1], [0.1, 0, 0]);
  torso.add(skin, lathe([[0.05, 1.42], [0.047, 1.5], [0.055, 1.56], [0.001, 1.57]]), [0, 0, -0.004]);
  hips.add(torso.build(mat));

  const head = new Part();
  head.raw(skull(skin)).raw(hairCap(hair, !!look.long));
  // 目、眉。遠目に表情がわかる程度の、小さなしるし
  for (const s of [-1, 1]) {
    head.add(0xeee8e0, ball(0.0125), [s * 0.0305, 0.1075, 0.0815], [1.12, 0.62, 0.5], [0, s * 0.22, 0]);
    head.add(0x2a1a12, ball(0.0062), [s * 0.0302, 0.1075, 0.0868], [1, 1.05, 0.4], [0, s * 0.18, 0]);
    head.add(0x120c0a, new RoundedBoxGeometry(0.0275, 0.0034, 0.006, 1, 0.0015), [s * 0.0302, 0.1152, 0.0818], [0.92, 1, 1], [0, s * 0.36, -s * 0.1]);
    head.add(new THREE.Color(hair).lerp(new THREE.Color(skin), 0.15).getHex(), new RoundedBoxGeometry(0.031, 0.0056, 0.007, 1, 0.0025), [s * 0.032, 0.131, 0.0818], [0.95, 1, 0.9], [-0.15, s * 0.42, s * 0.03]);
    // 耳
    head.add(skin, ball(0.021), [s * 0.0765, 0.094, -0.008], [0.36, 1.12, 0.72], [0, s * 0.35, 0]);
    head.add(new THREE.Color(skin).multiplyScalar(0.72).getHex(), ball(0.012), [s * 0.0815, 0.096, -0.004], [0.3, 1.1, 0.7], [0, s * 0.35, 0]);
  }
  if (look.long) {
    head.add(trim, ball(0.021), [0, 0.142, -0.112], [1, 1, 0.6]);
    head.add(hair, lathe([[0.001, -0.21], [0.014, -0.19], [0.03, -0.12], [0.036, -0.05], [0.031, 0.01], [0.018, 0.04], [0.001, 0.048]], 20), [0, 0.1, -0.137], [1, 1, 0.8], [0.16, 0, 0]);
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
    new Part(suit).add(suit, lathe([[0.001, -0.45], [0.055, -0.44], [0.062, -0.36], [0.082, -0.14], [0.088, -0.02], [0.084, 0.03], [0.062, 0.07], [0.035, 0.086], [0.001, 0.09]])).add(suit, ball(0.096), [s * -0.006, 0.01, -0.012], [0.92, 0.95, 0.95]),
    new Part(suit)
      .add(suit, lathe([[0.001, -0.385], [0.05, -0.38], [0.052, -0.3], [0.064, -0.14], [0.06, -0.01], [0.045, 0.045], [0.001, 0.06]]))
      .add(SHOE, new RoundedBoxGeometry(0.092, 0.075, 0.25, 3, 0.034), [0, -0.43, 0.04])
      .add(trim, new RoundedBoxGeometry(0.098, 0.022, 0.258, 2, 0.01), [0, -0.46, 0.04])));
  const arms = [-1, 1].map((s) => limb(s * 0.19, 1.36, 0.27,
    new Part(suit).add(suit, lathe([[0.001, -0.29], [0.042, -0.28], [0.048, -0.16], [0.058, -0.02], [0.044, 0.045], [0.001, 0.06]])).add(trim, lathe([[0.052, -0.14], [0.0535, -0.135], [0.055, -0.1], [0.054, -0.095]])),
    new Part(suit)
      .add(suit, lathe([[0.001, -0.225], [0.034, -0.22], [0.042, -0.1], [0.044, 0], [0.034, 0.035], [0.001, 0.045]]))
      .raw(hand(look.helmet ? 0x2c3036 : skin, s))));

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
      arms[0]![1].rotation.z = 0.46;
      arms[1]![1].rotation.z = -0.4;
      const up = Math.max(0, Math.min(1, (Math.sin(t * 0.62 - 1.2) - 0.2) * 2.2));
      neck.rotation.set(0.36 - 0.34 * up, 0.62 * up, 0.04);
    },
    smell(t, k) {
      hips.position.set(0, 0, 0);
      hips.rotation.set(0.05 - 0.05 * k, 0.05 * Math.sin(t * 0.6), 0);
      set(0, 0.03, 0.04, -0.62, -1.15, 0.12);
      set(1, -0.05, 0.05, -1.25 + 0.42 * k, -0.45 - 1.62 * k, 0.12 - 0.3 * k);
      neck.rotation.set(0.05 + 0.13 * k + 0.02 * Math.sin(t * 1.5), -0.1 * k, 0.05 * k);
    },
    speak(t, k) {
      const to = (o: THREE.Object3D, x: number, y: number, z: number) => o.rotation.set(o.rotation.x + (x - o.rotation.x) * k, o.rotation.y + (y - o.rotation.y) * k, o.rotation.z + (z - o.rotation.z) * k);
      const a = Math.max(0, Math.sin(t * 0.9)), b = Math.max(0, Math.sin(t * 0.63 + 2));
      to(hips, 0.02, 0.04 * Math.sin(t * 0.7), 0);
      for (const i of [0, 1]) {
        const g = i ? a : b, s = i ? 1 : -1;
        to(legs[i]![0], i ? -0.04 : 0.02, 0, 0);
        to(legs[i]![1], 0.05, 0, 0);
        to(arms[i]![0], -0.22 - 0.5 * g + 0.06 * Math.sin(t * 2.9) * g, 0, s * (0.1 + 0.1 * g));
        to(arms[i]![1], -0.55 - 0.75 * g + 0.1 * Math.sin(t * 2.3 + i) * g, 0, 0);
      }
      to(neck, 0.03 + 0.06 * Math.sin(t * 2.1) * Math.max(0, Math.sin(t * 0.8)), 0.06 * Math.sin(t * 0.5), 0.03 * Math.sin(t * 0.43));
    },
    look(yaw, k) {
      const y = Math.max(-1.15, Math.min(1.15, yaw));
      neck.rotation.x += (-0.12 - neck.rotation.x) * k;
      neck.rotation.y += (y - neck.rotation.y) * k;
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
