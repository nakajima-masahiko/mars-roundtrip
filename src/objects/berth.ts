import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { breathe } from '../core/math';
import { createCrew, type Crew } from './crew';
import { Kit, latheGeo } from './kit';

/** 部屋の大きさ。窓は +z の壁、寝台はその下 */
const X = 1.35, H = 2.15, FRONT = 1.25, BACK = -2.4;
/** 丸窓の中心と半径 */
export const PORTHOLE = { x: -0.42, y: 1.38, r: 0.4 } as const;
const UPRIGHT: [number, number, number] = [-Math.PI / 2, 0, 0];

/** 子どもがクレヨンで描いた絵 */
function drawing(kind: 0 | 1 | 2): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = ['#f4efe2', '#e9f0f2', '#f2dca0'][kind]!;
  g.fillRect(0, 0, 512, 384);
  g.lineCap = g.lineJoin = 'round';
  // 線を少しずつずらして重ね、クレヨンらしくする
  const line = (color: string, w: number, ...p: number[]) => {
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = color;
      g.globalAlpha = 0.6;
      g.lineWidth = w * (1 - k * 0.2);
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) g.lineTo(p[i]! + Math.sin(i * 7 + k * 3) * 2.5, p[i + 1]! + Math.cos(i * 5 + k * 4) * 2.5);
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const ring = (color: string, w: number, x: number, y: number, r: number, fill = false) => {
    const p: number[] = [];
    for (let i = 0; i <= 26; i++) p.push(x + Math.cos(i * 0.2417) * r, y + Math.sin(i * 0.2417) * r);
    line(color, w, ...p);
    if (fill) for (let i = -4; i <= 4; i++) line(color, w, x - Math.sqrt(Math.max(0, 1 - (i / 5) ** 2)) * r, y + (i / 5) * r, x + Math.sqrt(Math.max(0, 1 - (i / 5) ** 2)) * r, y + (i / 5) * r);
  };
  const say = (t: string, x: number, y: number, px: number, color: string) => {
    g.font = `700 ${px}px "Hiragino Maru Gothic ProN", "Hiragino Sans", "Noto Sans JP", sans-serif`;
    g.fillStyle = color;
    g.fillText(t, x, y);
  };
  if (kind === 0) {
    // 赤い星と、輪のある船
    ring('#d2562c', 15, 400, 110, 66, true);
    ring('#5a6b78', 12, 170, 190, 78);
    line('#5a6b78', 12, 92, 190, 248, 190);
    line('#5a6b78', 12, 170, 112, 170, 268);
    line('#e0a63a', 11, 60, 205, 18, 220);
    line('#e0a63a', 11, 62, 190, 14, 186);
    for (const [x, y] of [[60, 60], [290, 60], [330, 250], [460, 240]] as const) { line('#e8b93a', 8, x - 13, y, x + 13, y); line('#e8b93a', 8, x, y - 13, x, y + 13); }
    say('いってらっしゃい', 44, 350, 50, '#2f5a8c');
  } else if (kind === 1) {
    // 手をつないだ家族と、空の点
    for (const [x, h, col] of [[120, 150, '#2f5a8c'], [230, 96, '#d2562c'], [340, 160, '#4e7f4a']] as const) {
      ring('#3a2a20', 8, x, 300 - h, 27);
      line(col, 22, x, 335 - h, x, 268);
      line('#3a2a20', 9, x, 268, x - 18, 312);
      line('#3a2a20', 9, x, 268, x + 18, 312);
    }
    line('#3a2a20', 9, 120, 210, 176, 236, 230, 232);
    line('#3a2a20', 9, 230, 232, 284, 236, 340, 208);
    line('#5f9a50', 14, 10, 322, 500, 318);
    ring('#e8b93a', 9, 440, 64, 12, true);
    say('まってるね', 30, 70, 50, '#c0502c');
  } else {
    // 猫
    ring('#4a3a30', 12, 256, 200, 82);
    line('#4a3a30', 12, 192, 150, 186, 78, 236, 122);
    line('#4a3a30', 12, 276, 122, 326, 78, 320, 150);
    ring('#4a3a30', 9, 226, 186, 7, true);
    ring('#4a3a30', 9, 286, 186, 7, true);
    line('#c0502c', 9, 240, 222, 256, 234, 272, 222);
    for (const s of [-1, 1]) for (const d of [-12, 8]) line('#4a3a30', 6, 256 + s * 50, 214 + d * 0.4, 256 + s * 112, 212 + d);
    say('ミケもげんき', 90, 350, 54, '#4e7f4a');
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 居住区の個室。灯りを落とし、窓辺の寝台で便りを読む */
export class Berth {
  readonly group = new THREE.Group();
  private crew!: Crew;
  private readonly glow = new THREE.PointLight(0xc4dcff, 0.09, 1.6, 1.6);

  static async create(): Promise<Berth> {
    const b = new Berth();
    b.room();
    await breathe();
    b.crew = createCrew({ suit: 0x9aa58e, trim: 0xc8552b, skin: 0xc99473, hair: 0x15110f, long: true });
    b.crew.group.children[1]!.visible = false;
    b.crew.group.position.set(0.72, -0.3, 0.72);
    b.crew.group.rotation.y = -Math.PI / 2 - 0.12;
    b.group.add(b.crew.group);
    // 手に持つ板状の端末。画面の光が顔を照らす
    const k = new Kit();
    k.add('dark', new RoundedBoxGeometry(0.25, 0.012, 0.18, 2, 0.005));
    k.box('window', 0.225, 0.004, 0.155, { at: [0, 0.007, 0] });
    const pad = k.build(false);
    pad.position.set(-0.135, -0.29, 0.07);
    pad.rotation.set(1.1, 0, 0);
    b.crew.hand.add(pad);
    b.glow.position.set(-0.17, -0.2, 0.25);
    b.crew.hand.add(b.glow);
    return b;
  }

  private room(): void {
    const k = new Kit();
    const len = FRONT - BACK, mid = (FRONT + BACK) / 2;
    // 窓の壁
    const wall = new THREE.Shape([[-X, 0], [X, 0], [X, H], [-X, H]].map(([x, y]) => new THREE.Vector2(x, y)));
    const hole = new THREE.Path();
    hole.absarc(PORTHOLE.x, PORTHOLE.y, PORTHOLE.r, 0, Math.PI * 2, true);
    wall.holes.push(hole);
    k.add('cream', new THREE.ExtrudeGeometry(wall, { depth: 0.2, bevelEnabled: false, curveSegments: 56 }), { at: [0, 0, FRONT] });
    k.add('wood', new THREE.TorusGeometry(PORTHOLE.r + 0.025, 0.038, 14, 72), { at: [PORTHOLE.x, PORTHOLE.y, FRONT - 0.005] });
    k.add('metal', new THREE.TorusGeometry(PORTHOLE.r - 0.02, 0.016, 10, 72), { at: [PORTHOLE.x, PORTHOLE.y, FRONT + 0.1] });
    // 横の壁、天井、床、通路側の壁と引き戸
    for (const s of [-1, 1]) {
      k.box('cream', 0.1, H, len, { at: [s * (X + 0.05), H / 2, mid] });
      k.box('wood', 0.03, 0.05, len, { at: [s * (X - 0.012), 1.02, mid] });
      k.add('fabric', new RoundedBoxGeometry(0.05, 0.5, 1.5, 3, 0.02), { at: [s * (X - 0.015), 0.76, 0.42] });
    }
    k.box('cream', 2 * X, 0.1, len, { at: [0, H + 0.05, mid] });
    k.box('wood', 2 * X, 0.1, len, { at: [0, -0.05, mid] });
    k.box('cream', 2 * X, H, 0.1, { at: [0, H / 2, BACK - 0.05] });
    k.add('wood', new RoundedBoxGeometry(0.92, 1.98, 0.06, 2, 0.02), { at: [0.2, 1.0, BACK + 0.02] });
    k.rod('metal', [-0.14, 0.9, BACK + 0.08], [-0.14, 1.2, BACK + 0.08], 0.013, 8);
    k.add('carpet', new RoundedBoxGeometry(1.5, 0.02, 1.7, 2, 0.008), { at: [0, 0.01, -0.75] });
    // 寝台。引き出しつきの台、敷き布団、毛布、枕
    k.box('wood', 2 * X, 0.34, 0.98, { at: [0, 0.17, FRONT - 0.49] });
    for (const x of [-0.88, 0, 0.88]) {
      k.add('cream', new RoundedBoxGeometry(0.82, 0.25, 0.025, 2, 0.01), { at: [x, 0.18, FRONT - 0.99] });
      k.rod('metal', [x - 0.08, 0.23, FRONT - 1.02], [x + 0.08, 0.23, FRONT - 1.02], 0.008, 8);
    }
    k.add('white', new RoundedBoxGeometry(2 * X - 0.04, 0.16, 0.95, 4, 0.06), { at: [0, 0.41, FRONT - 0.49] });
    k.add('cloth', new RoundedBoxGeometry(1.25, 0.1, 1.0, 4, 0.045), { at: [-0.7, 0.475, FRONT - 0.5] });
    k.add('cream', new RoundedBoxGeometry(0.16, 0.112, 1.005, 3, 0.05), { at: [-0.13, 0.476, FRONT - 0.5] });
    k.add('white', new RoundedBoxGeometry(0.17, 0.42, 0.62, 5, 0.08), { at: [X - 0.13, 0.7, FRONT - 0.46], rot: [0, 0, -0.16] });
    k.add('accent', new RoundedBoxGeometry(0.14, 0.32, 0.34, 5, 0.065), { at: [X - 0.3, 0.63, FRONT - 0.2], rot: [0.2, 0, -0.3] });
    // 頭の上の棚。本、鉢、湯のみ
    k.box('wood', 0.95, 0.03, 0.24, { at: [X - 0.48, 1.72, FRONT - 0.12] });
    ([['accent', 0.2, 0.04], ['cream', 0.23, 0.03], ['cloth', 0.19, 0.045], ['hullDark', 0.22, 0.03], ['white', 0.2, 0.035], ['accent', 0.18, 0.03]] as const).reduce((x, [m, h, w]) => {
      k.box(m, w, h, 0.15, { at: [x, 1.735 + h / 2, FRONT - 0.12] });
      return x - w - 0.006;
    }, X - 0.1);
    k.add('white', latheGeo([[0.01, 0], [0.045, 0], [0.06, 0.09], [0.052, 0.09], [0.048, 0.075], [0.01, 0.075]], 24), { at: [X - 0.72, 1.735, FRONT - 0.12], rot: UPRIGHT });
    // 棚の下の読書灯と、足元の弱い灯り
    k.add('hullDark', new RoundedBoxGeometry(0.66, 0.022, 0.05, 2, 0.008), { at: [X - 0.5, 1.697, FRONT - 0.1] });
    k.box('lamp', 0.6, 0.006, 0.03, { at: [X - 0.5, 1.684, FRONT - 0.1] });
    k.box('window', 2 * X - 0.3, 0.012, 0.02, { at: [0, 0.355, FRONT - 1.0] });
    // 右の壁ぎわの机と丸椅子
    k.box('wood', 0.5, 0.035, 1.0, { at: [-X + 0.25, 0.74, -0.9] });
    k.box('metal', 0.03, 0.72, 0.03, { at: [-X + 0.46, 0.36, -1.36] });
    k.box('metal', 0.03, 0.72, 0.03, { at: [-X + 0.46, 0.36, -0.44] });
    this.group.add(k.build(false));

    // 壁に貼った絵
    const paper = new THREE.PlaneGeometry(0.36, 0.27);
    for (const [kind, x, y, tilt] of [[0, -1.06, 1.62, 0.05], [1, -1.08, 1.24, -0.04], [2, 0.27, 1.5, 0.03]] as const) {
      const m = new THREE.Mesh(paper, new THREE.MeshStandardNodeMaterial({ map: drawing(kind), roughness: 0.95 }));
      m.position.set(x, y, FRONT - 0.006);
      m.rotation.set(0, Math.PI, tilt);
      this.group.add(m);
    }
    const lamp = new THREE.PointLight(0xffbe80, 1.5, 4.2, 1.5);
    lamp.position.set(X - 0.62, 1.62, FRONT - 0.72);
    const fill = new THREE.PointLight(0xa8a8b8, 0.7, 5, 1.3);
    fill.position.set(-0.5, 1.6, -0.9);
    this.group.add(lamp, fill);
  }

  setTime(t: number): void {
    this.crew.rest(t);
  }
}
