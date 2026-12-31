import * as THREE from 'three/webgpu';
import { Fn, mix, mx_noise_float, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { breathe } from '../core/math';
import { createCrew, type Crew } from './crew';
import { Kit, latheGeo } from './kit';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const FRONT = 1.42;
/** 前の2席と、後ろの4席 */
const SEATS: readonly (readonly [number, number])[] = [[0.62, 0], [-0.62, 0], [1.13, -3.1], [0.39, -3.1], [-0.39, -3.1], [-1.13, -3.1]];

/** 計器盤の表示。左から、降下の道のり、姿勢、機器の状態 */
function panel(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = 320;
  const g = c.getContext('2d')!;
  const font = (px: number, w = 600) => { g.font = `${w} ${px}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif`; };
  g.fillStyle = '#04090d';
  g.fillRect(0, 0, c.width, c.height);
  // 降下の道のり
  g.strokeStyle = '#17323e';
  g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(24 + i * 58, 60); g.lineTo(24 + i * 58, 296); g.stroke(); }
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(24, 60 + i * 59); g.lineTo(488, 60 + i * 59); g.stroke(); }
  font(26);
  g.fillStyle = '#8fd0e6';
  g.fillText('大気圏突入', 24, 40);
  g.strokeStyle = '#ffb35c';
  g.lineWidth = 6;
  g.beginPath();
  for (let i = 0; i <= 60; i++) { const [x, y] = path(i / 60); g.lineTo(x * 512, y * 320); }
  g.stroke();
  // 姿勢
  g.save();
  g.beginPath();
  g.arc(768, 160, 138, 0, 7);
  g.clip();
  g.translate(768, 172);
  g.rotate(-0.1);
  g.fillStyle = '#3a6f9c';
  g.fillRect(-200, -260, 400, 260);
  g.fillStyle = '#9c5a32';
  g.fillRect(-200, 0, 400, 260);
  g.strokeStyle = '#f4f0e6';
  g.lineWidth = 4;
  for (let i = -4; i <= 4; i++) { const w = i % 2 ? 26 : 58; g.beginPath(); g.moveTo(-w, i * 27); g.lineTo(w, i * 27); g.stroke(); }
  g.restore();
  g.strokeStyle = '#8fd0e6';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(768, 160, 140, 0, 7);
  g.stroke();
  g.strokeStyle = '#ffd25c';
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(690, 160); g.lineTo(742, 160); g.lineTo(768, 182); g.lineTo(794, 160); g.lineTo(846, 160);
  g.stroke();
  // 機器の状態
  [['耐熱面', 0.82, '#ffb35c'], ['減速', 0.66, '#ffb35c'], ['推進剤', 0.94, '#7fe0a0'], ['電力', 0.88, '#7fe0a0'], ['船内の空気', 0.97, '#7fe0a0']].forEach(([name, v, col], i) => {
    const y = 34 + i * 58;
    font(25);
    g.fillStyle = '#b8d8e2';
    g.fillText(name as string, 1050, y + 23);
    g.fillStyle = '#12303a';
    g.fillRect(1200, y, 300, 26);
    g.fillStyle = col as string;
    g.fillRect(1200, y, 300 * (v as number), 26);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 画面の左3分の1に描く降下の線。0〜1の座標 */
const path = (u: number): [number, number] => [0.06 + 0.88 * u, 0.22 + 0.66 * (1 - (1 - u) ** 2.1) * (0.55 + 0.45 * u)];

/** 着陸船の操縦席。+z が窓。大気圏突入のあいだだけ見せる */
export class Cabin {
  readonly group = new THREE.Group();
  /** 窓の外の光の強さ */
  readonly power: N = uniform(1);
  private readonly time: N = uniform(0);
  private readonly fire = new THREE.PointLight(0xff8a45, 0, 7, 1.2);
  private readonly crew: Crew[] = [];
  private readonly dot: THREE.Mesh;
  private readonly charm = new THREE.Group();

  static async create(): Promise<Cabin> {
    const c = new Cabin();
    for (const [i, look] of [
      { suit: 0xd8d2c4, trim: 0xc8552b, skin: 0xc99473, hair: 0x15110f, helmet: true },
      { suit: 0xd8d2c4, trim: 0x2f5a63, skin: 0xe0b290, hair: 0x2a1a12, helmet: true },
      { suit: 0xd8d2c4, trim: 0xe0b45a, skin: 0x7c4f36, hair: 0x0d0b0a, helmet: true },
      { suit: 0xd8d2c4, trim: 0xc8552b, skin: 0x8a5a3c, hair: 0x1a1210, helmet: true },
      { suit: 0xd8d2c4, trim: 0x9fb8c4, skin: 0xe2b896, hair: 0x6e6a66, helmet: true },
      { suit: 0xd8d2c4, trim: 0x7a8f4a, skin: 0xb57f58, hair: 0x120e0c, helmet: true },
    ].entries()) {
      await breathe();
      const crew = createCrew(look);
      crew.group.children[1]!.visible = false;
      crew.group.position.set(SEATS[i]![0], 0.05, SEATS[i]![1]);
      c.crew.push(crew);
      c.group.add(crew.group);
    }
    return c;
  }

  private constructor() {
    const k = new Kit();
    // 壁。前へすぼまる部屋を、四角い板で囲む
    const wall = (s: number, y: number, z: number, x: number, tilt: number) => k.at({ at: [s * x, y, z], rot: [0, (-s * Math.PI) / 2, 0] }, () => k.add('fabric', new RoundedBoxGeometry(0.93, 0.82, 0.12, 3, 0.05), { rot: [tilt, 0, 0] }));
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) for (const [y, x, tilt] of [[0.42, 1.6, 0], [1.24, 1.6, 0], [2.03, 1.44, 0.42]] as const) wall(s, y, 1.0 - i * 0.95, x, tilt);
      k.rod('accent', [s * 1.48, 0.83, 0.9], [s * 1.48, 0.83, -2.4], 0.022, 10);
      k.box('lamp', 0.03, 0.018, 4.7, { at: [s * 1.12, 2.33, -1.4] });
    }
    for (let i = 0; i < 6; i++) k.add('fabric', new RoundedBoxGeometry(2.3, 0.1, 0.92, 2, 0.04), { at: [0, 2.4, 1.0 - i * 0.95] });
    k.box('hullDark', 3.2, 0.06, 5.8, { at: [0, 0, -1.35] });
    // 後ろの壁。荷物棚と、隣の区画への扉
    k.box('hullDark', 3.4, 2.5, 0.12, { at: [0, 1.25, -4.3] });
    k.add('white', new RoundedBoxGeometry(0.86, 1.8, 0.08, 3, 0.03), { at: [0, 0.98, -4.22] });
    k.box('window', 0.3, 0.3, 0.02, { at: [0, 1.5, -4.172] });
    k.box('lamp', 0.6, 0.04, 0.04, { at: [0, 2.0, -4.2] });
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      k.add(i === 1 ? 'accent' : 'white', new RoundedBoxGeometry(0.72, 0.46, 0.2, 3, 0.05), { at: [s * 0.98, 0.34 + i * 0.52, -4.16] });
      k.box('hullDark', 0.76, 0.035, 0.22, { at: [s * 0.98, 0.34 + i * 0.52, -4.155] });
    }
    // 窓のある前の壁
    k.box('hullDark', 3.2, 0.42, 0.16, { at: [0, 2.26, FRONT] });
    k.box('hullDark', 3.2, 1.36, 0.16, { at: [0, 0.68, FRONT] });
    k.box('hullDark', 0.26, 0.8, 0.16, { at: [0, 1.7, FRONT] });
    for (const s of [-1, 1]) {
      k.box('hullDark', 0.34, 0.8, 0.16, { at: [s * 1.44, 1.7, FRONT] });
      for (const y of [1.37, 2.04]) k.add('metal', new RoundedBoxGeometry(1.24, 0.05, 0.06, 2, 0.02), { at: [s * 0.7, y, FRONT - 0.09] });
      for (const x of [0.12, 1.28]) k.add('metal', new RoundedBoxGeometry(0.05, 0.72, 0.06, 2, 0.02), { at: [s * x, 1.705, FRONT - 0.09] });
      for (let i = 0; i < 6; i++) for (const y of [1.33, 2.08]) k.add('metal', new THREE.CylinderGeometry(0.014, 0.014, 0.02, 8), { at: [s * (0.2 + i * 0.2), y, FRONT - 0.09], rot: [Math.PI / 2, 0, 0] });
    }
    // 計器盤と、その下の切り替え器
    k.add('hullDark', new RoundedBoxGeometry(2.7, 0.62, 0.22, 3, 0.05), { at: [0, 1.02, FRONT - 0.26], rot: [0.3, 0, 0] });
    k.add('dark', new RoundedBoxGeometry(2.62, 0.08, 0.34, 2, 0.03), { at: [0, 1.345, FRONT - 0.26] });
    for (let i = 0; i < 22; i++) k.box(i % 7 === 3 ? 'red' : i % 5 === 1 ? 'lamp' : 'metal', 0.034, 0.024, 0.02, { at: [-1.1 + i * 0.105, 0.785, FRONT - 0.44], rot: [0.3, 0, 0] });
    k.add('dark', new RoundedBoxGeometry(0.42, 0.62, 1.15, 3, 0.05), { at: [0, 0.34, 0.5] });
    for (let i = 0; i < 12; i++) k.box(i % 4 ? 'metal' : 'accent', 0.05, 0.02, 0.05, { at: [-0.12 + (i % 3) * 0.12, 0.66, 0.2 + Math.floor(i / 3) * 0.17] });
    // 座席。背もたれは肩の高さまで
    for (const [x, z] of SEATS) k.at({ at: [x, 0, z] }, () => {
      k.add('white', new RoundedBoxGeometry(0.46, 0.68, 0.09, 3, 0.04), { at: [0, 0.79, -0.25], rot: [-0.06, 0, 0] });
      k.add('cloth', new RoundedBoxGeometry(0.38, 0.6, 0.08, 3, 0.035), { at: [0, 0.8, -0.18], rot: [-0.06, 0, 0] });
      k.add('cloth', new RoundedBoxGeometry(0.5, 0.12, 0.5, 3, 0.045), { at: [0, 0.44, 0.05] });
      k.box('metal', 0.34, 0.36, 0.34, { at: [0, 0.2, 0] });
      k.add('white', new RoundedBoxGeometry(0.2, 0.1, 0.07, 3, 0.03), { at: [0, 1.24, -0.27] });
      for (const s of [-1, 1]) {
        k.rod('metal', [s * 0.06, 1.1, -0.27], [s * 0.06, 1.24, -0.27], 0.011, 8);
        k.add('hullDark', new RoundedBoxGeometry(0.07, 0.05, 0.42, 2, 0.02), { at: [s * 0.31, 0.72, 0.04] });
        k.rod('metal', [s * 0.31, 0.7, -0.05], [s * 0.3, 0.42, -0.1], 0.016, 8);
        k.box('accent', 0.04, 0.34, 0.012, { at: [s * 0.12, 0.96, -0.304], rot: [-0.06, 0, 0] });
      }
      k.box('hullDark', 0.26, 0.14, 0.02, { at: [0, 0.68, -0.3], rot: [-0.06, 0, 0] });
    });
    this.group.add(k.build(false));

    // 画面と、降下の線の上を進む点
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), new THREE.MeshBasicNodeMaterial({ map: panel(), color: new THREE.Color(1.25, 1.25, 1.25) }));
    const face = new THREE.Group();
    face.position.set(0, 1.03, FRONT - 0.378);
    face.rotation.set(-0.3, Math.PI, 0, 'YXZ');
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 4.4, 3.4) }));
    face.add(screen, this.dot);
    this.group.add(face);

    // 窓の外を流れる、光る空気
    const glowMat = new THREE.MeshBasicNodeMaterial();
    glowMat.colorNode = Fn(() => {
      const p: N = uv();
      const t: N = this.time;
      const q: N = vec2(p.x.mul(2.6), p.y);
      const bend: N = mx_noise_float(vec3(q.x.mul(2), q.y.mul(1.4).sub(t.mul(2.4)), t.mul(0.7))).mul(0.35);
      const flow: N = mx_noise_float(vec3(q.x.mul(5).add(bend), q.y.mul(1.1).sub(t.mul(4.2)), t.mul(0.9))).mul(0.5).add(0.5);
      const fine: N = mx_noise_float(vec3(q.x.mul(17).add(bend.mul(3)), q.y.mul(1.7).sub(t.mul(7)), t)).mul(0.5).add(0.5);
      const heat: N = flow.mul(0.7).add(fine.mul(0.38)).add(p.y.oneMinus().mul(0.42)).sub(0.22).max(0);
      const c: N = mix(vec3(0.5, 0.07, 0.012), vec3(1.35, 0.4, 0.07), smoothstep(0.2, 0.72, heat));
      return mix(c, vec3(2.6, 1.5, 0.7), smoothstep(0.7, 1.2, heat)).mul(heat.mul(1.25).add(0.1)).mul(this.power);
    })();
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.1), glowMat);
    outside.position.set(0, 1.72, FRONT + 0.14);
    outside.rotation.y = Math.PI;
    this.group.add(outside);
    this.fire.position.set(0, 1.75, FRONT - 0.3);
    // 頭上の青白い灯りと、窓からの赤い光がぶつかる
    const cool = new THREE.PointLight(0xa9c4ff, 2.4, 6, 1.3);
    cool.position.set(0, 2.1, -1.7);
    this.group.add(this.fire, cool);

    // 窓の上から下げた、てるてる坊主
    const cloth = new THREE.MeshStandardNodeMaterial({ color: 0xf2efe6, roughness: 0.9, side: THREE.DoubleSide });
    const skirt = latheGeo([[0.02, -0.02], [0.028, 0.0], [0.04, 0.03], [0.062, 0.075], [0.07, 0.1]], 28);
    const sp = skirt.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const a = Math.atan2(sp.getY(i), sp.getX(i)), z = sp.getZ(i), w = 1 + 0.16 * Math.max(0, z * 10) * Math.sin(a * 7);
      sp.setXYZ(i, sp.getX(i) * w, sp.getY(i) * w, z);
    }
    skirt.computeVertexNormals();
    const ink = new THREE.MeshBasicNodeMaterial({ color: 0x1a1512 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.046, 22, 16), cloth);
    head.position.y = -0.245;
    const dress = new THREE.Mesh(skirt, cloth);
    dress.rotation.x = Math.PI / 2;
    dress.position.y = -0.285;
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.2, 5), new THREE.MeshStandardNodeMaterial({ color: 0xc8552b }));
    string.position.y = -0.1;
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.006, 8, 24), new THREE.MeshStandardNodeMaterial({ color: 0xc8552b, roughness: 0.7 }));
    bow.rotation.x = Math.PI / 2;
    bow.position.y = -0.286;
    this.charm.add(head, dress, string, bow);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 8, 6), ink);
      eye.position.set(s * 0.016, -0.24, -0.0425);
      this.charm.add(eye);
    }
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0022, 6, 14, Math.PI * 0.8), ink);
    mouth.position.set(0, -0.252, -0.044);
    mouth.rotation.z = Math.PI * 1.1;
    this.charm.add(mouth);
    this.charm.scale.setScalar(1.35);
    this.charm.position.set(0, 2.2, FRONT - 0.2);
    this.group.add(this.charm);
  }

  /** g は減速の強さ（0〜1）、along は降下の線の上の位置（0〜1） */
  setTime(t: number, g: number, along: number): void {
    this.time.value = t % 512;
    const flicker = 1 + 0.16 * Math.sin(t * 31) + 0.11 * Math.sin(t * 47 + 1) + 0.08 * Math.sin(t * 19);
    this.fire.intensity = 2.6 * this.power.value * flicker;
    this.crew.forEach((c, i) => {
      c.sit(t + i * 3.1);
      // 揺れで、体が小刻みに動く
      c.group.position.y = 0.05 + 0.004 * g * Math.sin(t * 37 + i * 2);
      c.group.rotation.z = 0.008 * g * Math.sin(t * 29 + i);
    });
    const [x, y] = path(along);
    this.dot.position.set((x / 3 - 0.5) * 2.4, (0.5 - y) * 0.5, 0.004);
    // 減速で、ひもは座席の側へ引かれる
    this.charm.rotation.set(0.95 * g + 0.05 * Math.sin(t * 9.3) + 0.03 * Math.sin(t * 23), 0, 0.07 * Math.sin(t * 6.1) + 0.03 * Math.sin(t * 17));
  }
}
