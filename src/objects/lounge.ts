import * as THREE from 'three/webgpu';
import type { Folk, FolkId, Ground } from '../core/walk';
import { Footing } from './footing';
import { Fn, abs, floor, fract, hash, mix, mx_noise_float, positionLocal, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { breathe, rng } from '../core/math';
import { createCrew, footShade, type Crew } from './crew';
import { inward } from './cupola';
import { Kit, latheGeo } from './kit';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const R = 2.75, FRONT = 2.9, BACK = -5.2;
const UPRIGHT: [number, number, number] = [-Math.PI / 2, 0, 0];

/** 壁の貼り紙。将棋の勝敗表、残りの日数、寄せ書き */
function papers(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = 512;
  const g = c.getContext('2d')!;
  const r = rng(14);
  const text = (t: string, x: number, y: number, px: number, color: string, weight = 600) => {
    g.font = `${weight} ${px}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif`;
    g.fillStyle = color;
    g.fillText(t, x, y);
  };
  // 勝敗表。「正」の字で数える
  g.fillStyle = '#f3ecdb';
  g.fillRect(0, 0, 512, 512);
  text('将棋 勝ち星', 40, 78, 50, '#4a3322', 800);
  const tally = (n: number, x: number, y: number) => {
    const strokes = [[0, 0, 34, 0], [17, 0, 17, 40], [17, 20, 32, 20], [5, 14, 5, 40], [-3, 40, 37, 40]] as const;
    g.strokeStyle = '#b8432c';
    g.lineWidth = 5;
    for (let i = 0; i < n; i++) {
      const [x0, y0, x1, y1] = strokes[i % 5]!, dx = x + Math.floor(i / 5) * 52;
      g.beginPath(); g.moveTo(dx + x0 + r() * 2, y + y0 + r() * 2); g.lineTo(dx + x1 + r() * 2, y + y1 + r() * 2); g.stroke();
    }
  };
  ['船長', '整備', '医師', '地質', '栽培', '通信'].forEach((who, i) => {
    text(who, 40, 148 + i * 64, 36, '#4a3322', 700);
    tally([17, 9, 22, 6, 13, 11][i]!, 150, 112 + i * 64);
  });
  // 残りの日数
  g.fillStyle = '#26343c';
  g.fillRect(512, 0, 512, 512);
  text('地球へ出発まで', 580, 110, 52, '#d8e4e2', 700);
  text('104', 560, 340, 190, '#ffb35c', 800);
  text('日', 912, 340, 74, '#d8e4e2', 700);
  text('砂嵐 9日目', 580, 450, 48, '#d07a4c', 700);
  // 寄せ書きと絵
  g.fillStyle = '#c79a64';
  g.fillRect(1024, 0, 512, 512);
  for (let i = 0; i < 7; i++) {
    g.save();
    g.translate(1110 + (i % 3) * 160 + r() * 20, 110 + Math.floor(i / 3) * 150 + r() * 20);
    g.rotate((r() - 0.5) * 0.3);
    g.fillStyle = ['#fbf6ea', '#ffe9a8', '#cfe7f2', '#f6cfc4'][i % 4]!;
    g.fillRect(-64, -54, 128, 108);
    g.fillStyle = ['#d8703c', '#4a90c8', '#5a9c5a'][i % 3]!;
    g.beginPath(); g.arc(-18, -8, 24, 0, 7); g.fill();
    g.fillStyle = '#55483c';
    for (let j = 0; j < 3; j++) g.fillRect(12, -26 + j * 16, 38 - j * 8, 5);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 将棋盤の目と駒。上から見た図 */
function boardArt(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d9ad66';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#3a2816';
  g.lineWidth = 3;
  for (let i = 0; i <= 9; i++) {
    g.beginPath(); g.moveTo(22 + i * 52, 22); g.lineTo(22 + i * 52, 490); g.stroke();
    g.beginPath(); g.moveTo(22, 22 + i * 52); g.lineTo(490, 22 + i * 52); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 基地の談話室。かまぼこ形の部屋で、+z の端に砂嵐の見える丸窓がある */
/** 話せる人が、crew の何番めか */
const SEATS: Partial<Record<FolkId, number>> = { shogi: 0, captain: 2, song: 3, tea: 4 };

export class Lounge {
  readonly group = new THREE.Group();
  private readonly time: N = uniform(0);
  /** 窓の外が晴れている度合いと、そのときの空の色 */
  private readonly clear: N = uniform(0);
  private readonly sky: N = uniform(new THREE.Color());
  /** 晴れた日に、日めくりの「砂嵐」の行を隠す紙 */
  private readonly cover = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.12), new THREE.MeshStandardNodeMaterial({ color: 0x26343c, roughness: 0.8 }));
  private readonly lamp = new THREE.PointLight(0xffc890, 9, 9, 1.5);
  private readonly pendant = new THREE.Group();
  private readonly crew: Crew[] = [];

  static async create(): Promise<Lounge> {
    const c = new Lounge();
    await breathe();
    c.shell();
    await breathe();
    c.furniture();
    const looks = [
      { suit: 0x24405c, trim: 0xc8552b, skin: 0xc99473, hair: 0x15110f },
      { suit: 0x9aa58e, trim: 0x2f5a63, skin: 0xe0b290, hair: 0x2a1a12, long: true },
      { suit: 0x9aa58e, trim: 0xc8552b, skin: 0x8a5a3c, hair: 0x1a1210, long: true },
      { suit: 0x24405c, trim: 0x9fb8c4, skin: 0xe2b896, hair: 0x6e6a66 },
      { suit: 0x24405c, trim: 0xe0b45a, skin: 0x7c4f36, hair: 0x0d0b0a },
    ];
    for (const look of looks) {
      await breathe();
      const crew = createCrew(look);
      c.crew.push(crew);
      c.group.add(crew.group);
    }
    c.guitar(c.crew[3]!);
    return c;
  }

  private shell(): void {
    // 板の床。灯りの下が明るく、壁ぎわほど暗い
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 });
    mat.colorNode = Fn(() => {
      const p: N = positionLocal;
      const row: N = floor(p.x.div(0.16));
      const along: N = p.y.div(1.8).add(hash(row.add(60)).mul(5));
      const id: N = hash(row.mul(13).add(floor(along)).add(500));
      const grain: N = mx_noise_float(vec3(p.x.mul(34), p.y.mul(1.7), id.mul(20))).mul(0.16).add(1);
      const line = (x: N, w: number): N => smoothstep(w, w * 0.3, abs(fract(x.add(0.5)).sub(0.5)));
      const seam: N = line(p.x.div(0.16), 0.03).max(line(along, 0.004));
      return mix(vec3(0.27, 0.15, 0.075), vec3(0.4, 0.235, 0.125), id).mul(grain).mul(seam.mul(0.5).oneMinus()).mul(smoothstep(R, 1.4, p.x.abs()).mul(0.45).add(0.55));
    })();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, FRONT - BACK), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, (FRONT + BACK) / 2);
    this.group.add(ground);

    const k = new Kit();
    const len = FRONT - BACK, mid = (FRONT + BACK) / 2;
    // 腰から上は丸い天井、下はまっすぐな壁
    k.add('cream', inward(new THREE.CylinderGeometry(R, R, len, 56, 1, true, -Math.PI / 2, Math.PI)), { at: [0, 0.55, mid], rot: [-Math.PI / 2, 0, 0] });
    for (const s of [-1, 1]) {
      k.box('cream', 0.1, 0.6, len, { at: [s * (R + 0.05), 0.28, mid] });
      k.box('wood', 0.06, 0.1, len, { at: [s * (R - 0.03), 0.05, mid] });
      k.box('wood', 0.1, 0.05, len, { at: [s * (R - 0.04), 0.57, mid] });
    }
    for (let z = BACK + 0.3; z < FRONT; z += 1.02) {
      k.add('white', new THREE.TorusGeometry(R - 0.02, 0.055, 8, 48, Math.PI), { at: [0, 0.55, z] });
      for (const s of [-1, 1]) k.box('white', 0.11, 0.56, 0.11, { at: [s * (R - 0.02), 0.28, z] });
    }
    // 端の壁。丸窓のところを抜く
    const wall = new THREE.Shape();
    wall.moveTo(-R - 0.1, 0);
    wall.lineTo(R + 0.1, 0);
    wall.lineTo(R + 0.1, 0.55);
    wall.absarc(0, 0.55, R + 0.1, 0, Math.PI, false);
    wall.lineTo(-R - 0.1, 0);
    const hole = new THREE.Path();
    hole.absarc(0, 1.72, 0.82, 0, Math.PI * 2, true);
    wall.holes.push(hole);
    k.add('cream', new THREE.ExtrudeGeometry(wall, { depth: 0.24, bevelEnabled: false, curveSegments: 48 }), { at: [0, 0, FRONT] });
    k.add('hullDark', new THREE.TorusGeometry(0.84, 0.07, 14, 72), { at: [0, 1.72, FRONT - 0.01] });
    k.add('metal', new THREE.TorusGeometry(0.76, 0.03, 10, 72), { at: [0, 1.72, FRONT + 0.05] });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      k.add('metal', new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), { at: [Math.cos(a) * 0.855, 1.72 + Math.sin(a) * 0.855, FRONT - 0.08], rot: [Math.PI / 2, 0, 0] });
    }
    // 後ろの壁と、通路への扉
    const rear = new THREE.Shape();
    rear.moveTo(-R - 0.1, 0);
    rear.lineTo(R + 0.1, 0);
    rear.lineTo(R + 0.1, 0.55);
    rear.absarc(0, 0.55, R + 0.1, 0, Math.PI, false);
    rear.lineTo(-R - 0.1, 0);
    k.add('cream', new THREE.ShapeGeometry(rear, 48), { at: [0, 0, BACK] });
    k.add('hullDark', new RoundedBoxGeometry(1.1, 2.16, 0.08, 3, 0.035), { at: [-1.15, 1.08, BACK + 0.02] });
    k.add('white', new RoundedBoxGeometry(0.96, 2.02, 0.1, 3, 0.03), { at: [-1.15, 1.03, BACK + 0.04] });
    k.box('window', 0.3, 0.42, 0.02, { at: [-1.15, 1.5, BACK + 0.095] });
    k.rod('accent', [-0.8, 0.9, BACK + 0.13], [-0.8, 1.2, BACK + 0.13], 0.016, 8);
    k.box('lamp', 0.5, 0.05, 0.05, { at: [-1.15, 2.26, BACK + 0.05] });
    // 天井ぎわに渡した、小さな灯りの列
    for (const s of [-1, 1]) for (let i = 0; i < 17; i++) {
      const u = i / 16, x = s * 1.72, y = 2.62 - 0.1 * Math.sin(((u * 4) % 1) * Math.PI), z = lerpZ(u);
      k.add('lamp', new THREE.SphereGeometry(0.022, 8, 6), { at: [x, y, z] });
      if (i) k.rod('dark', [x, 2.62 - 0.1 * Math.sin((((i - 1) / 4) % 1) * Math.PI) + 0.02, lerpZ((i - 1) / 16)], [x, y + 0.02, z], 0.005, 4);
    }
    this.group.add(k.build(false));

    // 窓の外。赤い砂が横へ流れる
    const dust = new THREE.MeshBasicNodeMaterial();
    dust.colorNode = Fn(() => {
      const p: N = uv(), t: N = this.time;
      const a: N = mx_noise_float(vec3(p.x.mul(2.2).sub(t.mul(1.1)), p.y.mul(3.4).add(t.mul(0.12)), t.mul(0.22)));
      const b: N = mx_noise_float(vec3(p.x.mul(6).sub(t.mul(2.6)).add(a), p.y.mul(13), t.mul(0.4)));
      const k2: N = a.mul(0.32).add(b.mul(0.22)).add(p.y.mul(0.35)).add(0.42).max(0.05);
      const storm: N = mix(vec3(0.1, 0.035, 0.012), vec3(0.4, 0.15, 0.05), k2).mul(k2.mul(0.75).add(0.1));
      // 晴れた日は、地平線の下に砂の平原が見える
      const plain: N = p.y.sub(0.46).add(mx_noise_float(vec3(p.x.mul(5), 3, 1)).mul(0.012)).smoothstep(0, 0.006);
      const near: N = p.y.div(0.46).clamp(0, 1);
      const dunes: N = mx_noise_float(vec3(p.x.mul(7), near.pow(4).mul(30), 5)).mul(0.22).add(1);
      return mix(storm, mix(mix(vec3(0.3, 0.16, 0.09).mul(dunes), vec3(0.72, 0.6, 0.5), near.pow(5)), vec3(1), plain).mul(this.sky).mul(mix(1, p.y.mul(-0.5).add(1.25), plain)), this.clear);
    })();
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), dust);
    outside.position.set(0, 1.72, FRONT + 0.5);
    outside.rotation.y = Math.PI;
    this.group.add(outside);
  }

  private furniture(): void {
    const k = new Kit();
    const r = rng(31);
    // 丸い食卓と敷物
    k.add('cloth', new THREE.CylinderGeometry(1.45, 1.45, 0.014, 56), { at: [0, 0.007, 0] });
    k.add('cream', new THREE.TorusGeometry(1.36, 0.022, 6, 72), { at: [0, 0.006, 0], rot: UPRIGHT });
    k.add('wood', latheGeo([[0.01, 0.7], [0.72, 0.7], [0.75, 0.715], [0.75, 0.735], [0.73, 0.745], [0.01, 0.745]], 56), { rot: UPRIGHT });
    k.add('hullDark', latheGeo([[0.34, 0], [0.34, 0.03], [0.07, 0.07], [0.055, 0.35], [0.07, 0.68], [0.3, 0.7]], 32), { rot: UPRIGHT });
    // 椅子
    for (const [x, z] of [[-0.98, 0.05], [0.98, 0.05], [1.95, 0.95]] as const) {
      k.add('cloth', latheGeo([[0.01, 0.4], [0.19, 0.41], [0.215, 0.45], [0.19, 0.495], [0.01, 0.5]], 28), { at: [x, 0, z], rot: UPRIGHT });
      for (let i = 0; i < 4; i++) {
        const a = i * 1.5708 + 0.78;
        k.rod('wood', [x + Math.cos(a) * 0.2, 0, z + Math.sin(a) * 0.2], [x + Math.cos(a) * 0.13, 0.41, z + Math.sin(a) * 0.13], 0.018, 8);
      }
      const shade = footShade(0.42);
      shade.position.set(x, 0.018, z);
      this.group.add(shade);
    }
    const under = footShade(1.15);
    under.position.y = 0.019;
    this.group.add(under);
    // 将棋の駒。五角形を並べる
    const koma = new THREE.Shape();
    for (const [i, [x, y]] of ([[-0.0125, -0.015], [0.0125, -0.015], [0.0095, 0.009], [0, 0.0155], [-0.0095, 0.009]] as const).entries()) i ? koma.lineTo(x, y) : koma.moveTo(x, y);
    const piece = new THREE.ExtrudeGeometry(koma, { depth: 0.007, bevelEnabled: false });
    k.box('wood', 0.42, 0.045, 0.42, { at: [0, 0.768, 0.02] });
    const cell = 0.0426, spots: [number, number, number][] = [];
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
      if (r() < 0.75) spots.push([s * (2 - Math.floor(r() * 2.4)), i - 4, s]);
      if (r() < 0.62) spots.push([s * 4, i - 4, s]);
    }
    for (const [x, z, s] of spots) k.add('cream', piece.clone(), { at: [x * cell, 0.793, 0.02 + z * cell], rot: [-Math.PI / 2, 0, s * (Math.PI / 2) + (r() - 0.5) * 0.25] });
    // 湯のみと急須、菓子の皿
    for (const [x, z, m] of [[-0.42, -0.34, 'accent'], [0.4, 0.4, 'white'], [0.02, -0.52, 'cloth']] as const) k.add(m, latheGeo([[0.01, 0], [0.028, 0], [0.036, 0.075], [0.032, 0.075], [0.026, 0.05], [0.01, 0.05]], 20), { at: [x, 0.747, z], rot: UPRIGHT });
    k.add('hullDark', new THREE.SphereGeometry(0.075, 24, 16), { at: [-0.12, 0.81, 0.52], scale: [1, 0.82, 1] });
    k.rod('hullDark', [-0.06, 0.8, 0.52], [0.03, 0.845, 0.52], 0.013, 8);
    k.add('hullDark', new THREE.TorusGeometry(0.055, 0.008, 8, 24, Math.PI), { at: [-0.12, 0.86, 0.52] });
    k.add('white', latheGeo([[0.01, 0.005], [0.07, 0.005], [0.1, 0.022], [0.105, 0.022], [0.075, 0], [0.01, 0]], 28), { at: [0.24, 0.748, -0.42], rot: UPRIGHT });
    for (let i = 0; i < 5; i++) k.add('accent', new THREE.SphereGeometry(0.02, 12, 9), { at: [0.24 + Math.cos(i * 1.26) * 0.04, 0.772, -0.42 + Math.sin(i * 1.26) * 0.04] });
    // 左の壁ぎわの棚。箱と本
    for (const y of [0.05, 0.62, 1.12]) k.box('wood', 0.44, 0.035, 2.5, { at: [-R + 0.3, y, 1.35] });
    for (const z of [0.1, 1.35, 2.6]) k.box('wood', 0.44, 1.12, 0.035, { at: [-R + 0.3, 0.58, z] });
    let z = 0.2;
    while (z < 2.45) {
      const w = 0.03 + r() * 0.035, h = 0.24 + r() * 0.14;
      if (Math.abs(z - 1.35) > 0.06 && r() < 0.88) k.box((['cloth', 'accent', 'cream', 'white', 'hullDark'] as const)[Math.floor(r() * 5)]!, 0.2, h, w, { at: [-R + 0.32, 0.64 + h / 2, z], rot: [(r() - 0.5) * 0.05, 0, 0] });
      z += w + 0.006;
    }
    for (let i = 0; i < 4; i++) k.add(i % 2 ? 'cream' : 'white', new RoundedBoxGeometry(0.36, 0.42, 0.52, 2, 0.03), { at: [-R + 0.32, 0.29, 0.41 + i * 0.62] });
    // 棚の上の鉢と、右の壁ぎわの長椅子
    k.add('white', latheGeo([[0.01, 0], [0.08, 0], [0.11, 0.17], [0.095, 0.17], [0.09, 0.14], [0.01, 0.14]], 22), { at: [-R + 0.34, 1.14, 0.45], rot: UPRIGHT });
    k.add('cream', new RoundedBoxGeometry(0.7, 0.36, 2.2, 2, 0.04), { at: [R - 0.45, 0.18, -0.35] });
    for (const e of [-0.53, 0.53]) {
      k.add('cloth', new RoundedBoxGeometry(0.68, 0.14, 1.04, 3, 0.05), { at: [R - 0.45, 0.42, -0.35 + e] });
      k.add('cloth', new RoundedBoxGeometry(0.15, 0.46, 1.04, 3, 0.05), { at: [R - 0.2, 0.7, -0.35 + e], rot: [0, 0, -0.14] });
    }
    k.add('accent', new RoundedBoxGeometry(0.13, 0.36, 0.36, 3, 0.05), { at: [R - 0.4, 0.66, -1.12], rot: [0.1, 0.3, -0.35] });
    // 奥の台所。流し、湯沸かし、吊り戸棚
    k.add('white', new RoundedBoxGeometry(2.1, 0.86, 0.58, 2, 0.02), { at: [1.15, 0.43, BACK + 0.32] });
    k.box('wood', 2.16, 0.04, 0.64, { at: [1.15, 0.88, BACK + 0.33] });
    for (let i = 0; i < 4; i++) {
      k.add('cream', new RoundedBoxGeometry(0.48, 0.68, 0.03, 2, 0.012), { at: [0.36 + i * 0.527, 0.45, BACK + 0.62] });
      k.box('metal', 0.16, 0.018, 0.02, { at: [0.36 + i * 0.527, 0.74, BACK + 0.65] });
    }
    k.add('wood', new RoundedBoxGeometry(1.6, 0.5, 0.32, 2, 0.02), { at: [0.95, 1.95, BACK + 0.17] });
    k.box('lamp', 1.4, 0.018, 0.04, { at: [0.95, 1.69, BACK + 0.2] });
    k.add('silver', latheGeo([[0.01, 0], [0.09, 0], [0.1, 0.05], [0.08, 0.2], [0.03, 0.24], [0.01, 0.25]], 24), { at: [1.5, 0.9, BACK + 0.32], rot: UPRIGHT });
    for (let i = 0; i < 5; i++) k.add(i % 2 ? 'accent' : 'white', latheGeo([[0.01, 0], [0.032, 0], [0.04, 0.085], [0.036, 0.085], [0.01, 0.01]], 18), { at: [0.35 + i * 0.11, 0.9, BACK + 0.24], rot: UPRIGHT });
    k.rod('silver', [1.95, 0.9, BACK + 0.14], [1.95, 1.16, BACK + 0.14], 0.014, 8);
    k.rod('silver', [1.95, 1.16, BACK + 0.14], [1.95, 1.14, BACK + 0.34], 0.012, 8);
    this.group.add(k.build(false));

    const board = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 0.41), new THREE.MeshStandardNodeMaterial({ map: boardArt(), roughness: 0.55 }));
    board.rotation.x = -Math.PI / 2;
    board.position.set(0, 0.7915, 0.02);
    // 貼り紙は、窓の両わきの壁に
    const art = papers();
    const sheet = (i: number, w: number, x: number, y: number, tilt: number) => {
      const g = new THREE.PlaneGeometry(w, w);
      const t = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let j = 0; j < t.count; j++) t.setX(j, (t.getX(j) + i) / 3);
      const m = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ map: art, roughness: 0.8 }));
      m.position.set(x, y, FRONT - 0.012);
      m.rotation.set(0, Math.PI, tilt);
      return m;
    };
    this.cover.position.set(-1.4, 1.747, FRONT - 0.016);
    this.cover.rotation.y = Math.PI;
    this.group.add(this.cover, board, sheet(0, 0.72, 1.55, 1.62, 0.02), sheet(1, 0.6, -1.4, 1.95, 0), sheet(2, 0.58, -1.62, 1.27, -0.03));

    // 天井から下げた灯り
    const shade = new THREE.Mesh(new THREE.LatheGeometry([[0.05, 0.2], [0.1, 0.17], [0.24, 0.02], [0.26, -0.03]].map(([a, b]) => new THREE.Vector2(a, b)), 40), new THREE.MeshStandardNodeMaterial({ color: 0xd8773c, emissive: 0xff9a50, emissiveIntensity: 0.28, roughness: 0.6, side: THREE.DoubleSide }));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4.2, 2.9, 1.7) }));
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.2, 6), new THREE.MeshStandardNodeMaterial({ color: 0x201c18 }));
    shade.position.y = -1.25;
    bulb.position.y = -1.23;
    cord.position.y = -0.52;
    this.pendant.add(shade, bulb, cord);
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 0.05, 24), new THREE.MeshStandardNodeMaterial({ color: 0xd8d2c4, roughness: 0.5 }));
    rose.position.set(0, 3.27, 0);
    this.group.add(rose);
    this.pendant.position.set(0, 3.26, 0);
    this.lamp.position.set(0, 1.86, 0);
    const window = new THREE.PointLight(0xc8602c, 1.1, 5, 1.4);
    window.position.set(0, 1.7, FRONT - 0.4);
    const fill = new THREE.PointLight(0xffb27a, 1.6, 6, 1.4);
    fill.position.set(0.4, 2.3, -3.2);
    this.group.add(this.pendant, this.lamp, window, fill);
  }

  /** 膝にのせた弦楽器 */
  private guitar(c: Crew): void {
    const k = new Kit();
    const s = new THREE.Shape();
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2, y = Math.cos(a);
      const w = 0.135 + 0.035 * -y - 0.035 * Math.exp(-((y - 0.18) ** 2) / 0.06);
      pts.push(new THREE.Vector2(Math.sin(a) * w * (1.02 - 0.12 * y), y * 0.2));
    }
    s.setFromPoints(pts);
    k.add('wood', new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }));
    k.add('dark', new THREE.CylinderGeometry(0.042, 0.042, 0.004, 24), { at: [0, 0.045, 0.078], rot: [Math.PI / 2, 0, 0] });
    k.box('dark', 0.045, 0.42, 0.022, { at: [0, 0.38, 0.072] });
    k.box('wood', 0.062, 0.12, 0.02, { at: [0, 0.64, 0.062], rot: [-0.15, 0, 0] });
    k.box('dark', 0.09, 0.014, 0.012, { at: [0, -0.09, 0.082] });
    for (let i = 0; i < 4; i++) k.rod('silver', [-0.015 + i * 0.01, -0.09, 0.09], [-0.013 + i * 0.0088, 0.6, 0.088], 0.0009, 3);
    const g = k.build(false);
    g.position.set(-0.05, 0.71, 0.2);
    g.rotation.set(-0.12, 0.1, -1.12);
    c.group.add(g);
  }

  /** 部屋の中で、立って歩ける所を調べる */
  async ground(): Promise<Ground> {
    this.setTime(0);
    const map = new Footing({ x0: 0.3 - R, z0: BACK + 0.2, x1: R - 0.3, z1: FRONT - 0.2 }, 0.1, 0.22);
    await map.trace(this.group, () => 0);
    return { height: () => 0, solid: (x, z, r) => map.solid(x, z, r) };
  }

  /** 談話室で話せる人と、話しかけられる近さ */
  get folk(): Folk[] {
    return (Object.entries(SEATS) as [FolkId, number][]).map(([id, i]) => {
      const p = this.crew[i]!.group.position;
      // 腰かけた人は、前へかがんでいる
      const r = this.crew[i]!.group.rotation.y, seated = id === 'shogi' || id === 'song', lean = id === 'shogi' ? 0.3 : 0.12;
      return { id, x: p.x, z: p.z, reach: 1.9, face: seated ? [p.x + Math.sin(r) * lean, 1.18, p.z + Math.cos(r) * lean] : [p.x, 1.62, p.z] };
    });
  }

  /** 話しかけられた人が、手を止めて x、z のほうを向く。setTime のあとに呼ぶ */
  attend(id: FolkId, t: number, x: number, z: number, k: number): void {
    const c = this.crew[SEATS[id] ?? -1];
    if (!c) return;
    const g = c.group, to = Math.atan2(x - g.position.x, z - g.position.z) - g.rotation.y, yaw = Math.atan2(Math.sin(to), Math.cos(to)), e = k * k * (3 - 2 * k);
    if (id === 'captain' || id === 'tea') {
      g.rotation.y += yaw * e;
      c.speak(t, e);
    } else c.look(yaw, e);
  }

  /** sky を渡すと、窓の外を砂嵐ではなく、その色の晴れた空にする */
  setTime(t: number, sky?: readonly [number, number, number]): void {
    this.clear.value = sky ? 1 : 0;
    this.cover.visible = sky !== undefined;
    if (sky) this.sky.value.setRGB(...sky);
    this.time.value = t % 512;
    // 強い風で、灯りがかすかに揺れてまたたく
    const sway = 0.022 * Math.sin(t * 1.15) + 0.01 * Math.sin(t * 2.7);
    this.pendant.rotation.set(sway * 0.6, 0, sway);
    this.lamp.position.x = Math.sin(sway) * 1.3;
    this.lamp.intensity = 9 * (1 - 0.1 * Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 13)) ** 2);
    const [a, b, c, d, e] = this.crew as [Crew, Crew, Crew, Crew, Crew];
    // 奥で茶をいれる
    e.group.position.set(0.95, 0, BACK + 0.98);
    e.group.rotation.y = Math.PI;
    e.tend(t);
    a.group.position.set(-0.98, 0, 0.05);
    a.group.rotation.y = Math.PI / 2;
    a.think(t, Math.max(0, Math.sin(t * 0.7 + 0.4)) ** 3);
    b.group.position.set(0.98, 0, 0.05);
    b.group.rotation.y = -Math.PI / 2;
    b.think(t + 4, 0);
    c.group.position.set(-0.42, 0, 1.12);
    c.group.rotation.y = Math.PI - 0.35;
    c.watch(t);
    d.group.position.set(1.95, 0, 0.95);
    d.group.rotation.y = -Math.PI / 2 - 0.75;
    d.play(t);
  }
}

const lerpZ = (u: number): number => -3.4 + u * (FRONT + 3.2);
