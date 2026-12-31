import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { breathe } from '../core/math';
import { createCrew, type Crew } from './crew';
import { Kit, latheGeo } from './kit';

const PANE = 0.74, OUTER = 1.62, ROOM = 2.3;

/** 回転体の面を、内側から見えるように裏返す */
export function inward(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.toNonIndexed();
  const flip = (name: string, sign: number) => {
    const a = g.getAttribute(name) as THREE.BufferAttribute, n = a.itemSize, d = a.array;
    for (let i = 0; i < a.count; i += 3) for (let k = 0; k < n; k++) {
      const p = (i + 1) * n + k, q = (i + 2) * n + k, v = d[p]!;
      d[p] = d[q]!;
      d[q] = v;
    }
    if (sign < 0) for (let i = 0; i < d.length; i++) d[i] = -d[i]!;
  };
  flip('position', 1);
  flip('uv', 1);
  flip('normal', -1);
  return g;
}

/** 船の中心部にある観測室。+z の側に大きな窓があり、重さはほとんどない */
export class Cupola {
  readonly group = new THREE.Group();
  readonly glow = new THREE.PointLight(0xff9a5c, 0, 9, 1.3);
  private readonly crew: Crew[] = [];

  /** 画面を止めないように、少しずつ作る */
  static async create(): Promise<Cupola> {
    const c = new Cupola();
    for (const look of [
      { suit: 0x24405c, trim: 0xc8552b, skin: 0xc99473, hair: 0x15110f },
      { suit: 0x9aa58e, trim: 0x2f5a63, skin: 0xe0b290, hair: 0x2a1a12, long: true },
      { suit: 0x24405c, trim: 0xe0b45a, skin: 0x7c4f36, hair: 0x0d0b0a },
    ]) {
      await breathe();
      const crew = createCrew(look);
      // 浮いているので、床の影はつけない
      crew.group.children[1]!.visible = false;
      c.crew.push(crew);
      c.group.add(crew.group);
    }
    return c;
  }

  private constructor() {
    const k = new Kit();
    // 窓のある壁と、手前へ伸びる筒形の部屋
    k.add('fabric', inward(latheGeo([[ROOM, -5.2], [ROOM, -0.3], [ROOM - 0.25, -0.05], [OUTER + 0.1, -0.05]], 72)));
    k.add('hullDark', inward(latheGeo([[OUTER + 0.1, -0.05], [OUTER, 0], [OUTER, 0.34]], 72)));
    k.add('dark', new THREE.TorusGeometry(OUTER, 0.055, 12, 96), { at: [0, 0, -0.02] });
    k.add('hullDark', new THREE.TorusGeometry(OUTER - 0.02, 0.05, 10, 96), { at: [0, 0, 0.32] });
    // 後ろの壁と、船の奥へ続く丸いハッチ
    k.add('fabric', latheGeo([[ROOM + 0.05, 0], [0.97, 0.02]], 64), { at: [0, 0, -5.2] });
    k.add('hullDark', new THREE.TorusGeometry(0.98, 0.07, 14, 64), { at: [0, 0, -5.17] });
    k.add('white', latheGeo([[0.95, 0], [0.86, 0.05], [0.3, 0.09], [0.01, 0.09]], 48), { at: [0, 0, -5.24] });
    k.add('accent', new THREE.TorusGeometry(0.34, 0.024, 10, 40), { at: [0, 0, -5.02] });
    for (let i = 0; i < 3; i++) k.rod('metal', [0, 0, -5.12], [Math.cos(i * 2.094 + 0.5) * 0.34, Math.sin(i * 2.094 + 0.5) * 0.34, -5.02], 0.016, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * 0.7854;
      k.add('metal', new RoundedBoxGeometry(0.16, 0.09, 0.09, 2, 0.02), { at: [Math.cos(a) * 1.1, Math.sin(a) * 1.1, -5.14], rot: [0, 0, a] });
    }
    for (const s of [-1, 1]) k.box('lamp', 0.05, 0.7, 0.03, { at: [s * 1.6, 0.2, -5.15] });
    // 中央の丸窓を、六つの窓が囲む
    k.add('dark', new THREE.TorusGeometry(PANE, 0.062, 14, 72), { at: [0, 0, 0.16], scale: [1, 1, 1.5] });
    k.add('metal', new THREE.TorusGeometry(PANE - 0.055, 0.012, 8, 72), { at: [0, 0, 0.08] });
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) * Math.PI) / 3;
      const mid = (PANE + OUTER) / 2;
      k.at({ rot: [0, 0, a] }, () => {
        k.box('dark', OUTER - PANE, 0.1, 0.2, { at: [mid, 0, 0.16] });
        k.box('metal', OUTER - PANE - 0.14, 0.022, 0.02, { at: [mid, 0, 0.05] });
      });
      // 窓枠の留め具
      for (let j = 0; j < 4; j++) {
        const b = a + ((j + 0.5) * Math.PI) / 12 - Math.PI / 6;
        k.add('metal', new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), { at: [Math.cos(b) * (OUTER + 0.17), Math.sin(b) * (OUTER + 0.17), -0.06], rot: [Math.PI / 2, 0, 0] });
      }
    }
    // 壁の詰め物、手すり、弱い足元灯
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) * Math.PI) / 6;
      k.at({ rot: [0, 0, a] }, () => {
        for (const z of [-1.0, -2.4, -3.8]) k.add(i % 3 === 1 ? 'cloth' : 'fabric', new RoundedBoxGeometry(0.08, 0.98, 1.24, 3, 0.035), { at: [ROOM - 0.05, 0, z] });
        if (i % 3 === 0) k.box('lamp', 0.02, 0.05, 0.9, { at: [ROOM - 0.1, 0.56, -1.3] });
      });
    }
    for (const s of [-1, 1]) {
      const arc = (r: number, a: number): [number, number, number] => [s * Math.cos(a) * r, Math.sin(a) * r, -0.28];
      for (let i = 0; i < 20; i++) k.rod('accent', arc(OUTER + 0.22, -0.62 + i * 0.062), arc(OUTER + 0.22, -0.62 + (i + 1) * 0.062), 0.021, 10);
      for (const a of [-0.62, 0.62]) k.rod('metal', arc(OUTER + 0.22, a), [s * Math.cos(a) * (OUTER + 0.22), Math.sin(a) * (OUTER + 0.22), -0.04], 0.018, 8);
    }
    this.group.add(k.build(false));
    this.glow.position.set(0, -0.5, 0.9);
    this.group.add(this.glow);
  }

  /** side を -1 にすると、並び方が左右逆になる */
  setTime(t: number, side: 1 | -1 = 1): void {
    const at = [[-0.62, -1.62, -0.72, 0.1], [0.5, -1.5, -0.62, -0.17], [1.28, -1.86, -1.05, -0.34]] as const;
    this.crew.forEach((c, i) => {
      const [x, y, z, roll] = at[i]!;
      const p = t * 0.45 + i * 2.1;
      c.walk(0.5 + i, 0.35);
      c.group.position.set((x + 0.025 * Math.sin(p * 0.8)) * side, y + 0.035 * Math.sin(p), z);
      c.group.rotation.set(0.1 + 0.015 * Math.sin(p * 1.2), ([0.14, -0.16, -0.42][i]! + 0.05 * Math.sin(p * 0.6)) * side, (roll + 0.02 * Math.sin(p * 0.9)) * side, 'ZYX');
    });
  }
}
