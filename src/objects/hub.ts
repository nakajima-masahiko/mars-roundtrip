import * as THREE from 'three/webgpu';
import { Fn, float, mix, mx_noise_float, normalView, positionLocal, positionViewDirection, uniform, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { breathe, ease, lerp, ramp, smooth } from '../core/math';
import type { Folk, Walk } from '../core/walk';
import { createCrew, type Crew } from './crew';
import { Kit, latheGeo } from './kit';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 通路の内のりの半分、前の壁、後ろの壁、窓の半径 */
const W = 1.12, FRONT = 3.3, BACK = -4.4, PORT = 0.66;
/** 後ろのハッチの半径と、その奥の短い通路の長さ */
const HATCH = 0.8, NECK = 1.7;

/** 折り鶴。羽ばたくように翼を動かせる */
function crane(color: number): { group: THREE.Group; wings: THREE.Mesh[] } {
  const mat = new THREE.MeshStandardNodeMaterial({ color, roughness: 0.8, side: THREE.DoubleSide, flatShading: true });
  const tri = (...p: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  };
  const group = new THREE.Group();
  // 菱形の胴、折れた首と頭、尾。どれも薄い三角の紙でできている
  group.add(tri(
    -0.016, 0.012, 0, 0, -0.03, 0, 0, 0.004, 0.05, 0.016, 0.012, 0, 0, 0.004, 0.05, 0, -0.03, 0,
    -0.016, 0.012, 0, 0, 0.004, -0.05, 0, -0.03, 0, 0.016, 0.012, 0, 0, -0.03, 0, 0, 0.004, -0.05,
    -0.016, 0.012, 0, 0, 0.004, 0.05, 0, 0.034, 0, 0.016, 0.012, 0, 0, 0.034, 0, 0, 0.004, 0.05,
    -0.016, 0.012, 0, 0, 0.034, 0, 0, 0.004, -0.05, 0.016, 0.012, 0, 0, 0.004, -0.05, 0, 0.034, 0,
    -0.011, 0, 0.026, 0.011, 0, 0.026, 0, 0.085, 0.092, 0, -0.018, 0.012, 0, 0.012, 0.046, 0, 0.085, 0.092,
    -0.005, 0.078, 0.086, 0.005, 0.078, 0.086, 0, 0.062, 0.124,
    -0.011, 0, -0.026, 0.011, 0, -0.026, 0, 0.09, -0.104, 0, -0.018, -0.012, 0, 0.012, -0.046, 0, 0.09, -0.104,
  ));
  const wings = [-1, 1].map((s) => {
    const w = tri(0, 0, 0.05, 0, 0, -0.05, s * 0.135, 0, -0.03);
    w.position.y = 0.012;
    group.add(w);
    return w;
  });
  return { group, wings };
}

/** 船の芯にある、重さのない通路。+z の突き当たりに丸窓がある */
export class Hub {
  readonly group = new THREE.Group();
  private readonly crew: { body: Crew; pivot: THREE.Group }[] = [];
  private readonly water: THREE.Mesh[] = [];
  private readonly time = uniform(0);
  private readonly cranes = [crane(0xd9482b), crane(0xf0ece0), crane(0x2f6f9c)];
  private readonly rice = new THREE.Group();
  private readonly door = new THREE.Group();
  private readonly power = uniform(1);
  private readonly lights: { light: THREE.PointLight; full: number }[] = [];
  private readonly beyond = new THREE.PointLight(0xffe0b8, 0, 7, 1.3);

  /** 画面を止めないように、少しずつ作る */
  static async create(): Promise<Hub> {
    const h = new Hub();
    for (const look of [
      { suit: 0x9aa58e, trim: 0x2f5a63, skin: 0xe0b290, hair: 0x2a1a12, long: true },
      { suit: 0x24405c, trim: 0xe0b45a, skin: 0x7c4f36, hair: 0x0d0b0a },
      { suit: 0x24405c, trim: 0xc8552b, skin: 0xc99473, hair: 0x15110f },
    ]) {
      await breathe();
      const body = createCrew(look);
      body.group.children[1]!.visible = false;
      // 体の中ほどを中心に回るようにする
      body.group.position.y = -1.0;
      const pivot = new THREE.Group();
      pivot.add(body.group);
      h.crew.push({ body, pivot });
      h.group.add(pivot);
    }
    return h;
  }

  private constructor() {
    const k = new Kit(), strips = new Kit();
    const len = FRONT - BACK, mid = (FRONT + BACK) / 2;
    // 四つの面に棚が並び、角には斜めの灯りが通る
    for (let side = 0; side < 4; side++) k.at({ rot: [0, 0, (side * Math.PI) / 2] }, () => {
      k.box('hullDark', 0.06, 2 * W, len, { at: [W + 0.14, 0, mid] });
      const n = 7, step = len / n;
      for (let i = 0; i < n; i++) {
        const z = BACK + (i + 0.5) * step, kind = (i * 3 + side * 2) % 5;
        if (kind === 0) {
          for (const y of [-0.46, 0, 0.46]) {
            k.add('white', new RoundedBoxGeometry(0.1, 0.43, step - 0.06, 2, 0.025), { at: [W + 0.06, y, z] });
            k.box('metal', 0.03, 0.03, 0.24, { at: [W - 0.0, y + 0.13, z] });
          }
        } else if (kind === 1) {
          k.add('white', new RoundedBoxGeometry(0.1, 1.38, step - 0.06, 2, 0.03), { at: [W + 0.06, 0, z] });
          k.add('dark', new RoundedBoxGeometry(0.03, 0.42, 0.62, 2, 0.012), { at: [W, 0.3, z] });
          k.box('window', 0.012, 0.34, 0.54, { at: [W - 0.014, 0.3, z] });
          for (let j = 0; j < 6; j++) k.box(j % 3 ? 'metal' : 'lamp', 0.02, 0.035, 0.05, { at: [W, -0.06, z - 0.25 + j * 0.1] });
          k.add('hullDark', new RoundedBoxGeometry(0.04, 0.3, 0.7, 2, 0.015), { at: [W, -0.42, z] });
        } else if (kind === 2) {
          // 布の収納袋を、帯で留めてある
          k.box('hullDark', 0.05, 1.38, step - 0.05, { at: [W + 0.09, 0, z] });
          for (const y of [-0.35, 0.35]) k.add('cloth', new RoundedBoxGeometry(0.24, 0.6, step - 0.2, 4, 0.09), { at: [W + 0.02, y, z] });
          for (const dz of [-0.24, 0.24]) k.box('accent', 0.012, 1.3, 0.04, { at: [W - 0.105, 0, z + dz] });
        } else {
          k.add(kind === 3 ? 'fabric' : 'white', new RoundedBoxGeometry(0.1, 0.67, step - 0.06, 2, 0.03), { at: [W + 0.06, 0.355, z] });
          k.add('white', new RoundedBoxGeometry(0.1, 0.67, step - 0.06, 2, 0.03), { at: [W + 0.06, -0.355, z] });
          for (const y of [-0.355, 0.355]) k.add('metal', new THREE.CylinderGeometry(0.035, 0.035, 0.03, 14), { at: [W, y, z + 0.38], rot: [0, 0, Math.PI / 2] });
        }
      }
      // 手すり
      for (const y of [-0.74, 0.74]) for (const z of [-2.9, -0.5, 1.9]) {
        k.rod('accent', [W - 0.09, y, z - 0.7], [W - 0.09, y, z + 0.7], 0.017, 10);
        for (const e of [-0.68, 0, 0.68]) k.rod('metal', [W - 0.09, y, z + e], [W + 0.03, y, z + e], 0.012, 8);
      }
    });
    for (let c = 0; c < 4; c++) k.at({ rot: [0, 0, Math.PI / 4 + (c * Math.PI) / 2] }, () => {
      const r = W * 1.28;
      k.box('cream', 0.05, 0.62, len, { at: [r, 0, mid] });
      if (c < 2) for (let i = 0; i < 4; i++) strips.at({ rot: [0, 0, Math.PI / 4 + (c * Math.PI) / 2] }, () => strips.add('lamp', new RoundedBoxGeometry(0.03, 0.09, 1.3, 2, 0.012), { at: [r - 0.04, 0, BACK + 1.0 + i * 1.9] }));
      else k.rod('metal', [r - 0.1, 0, BACK], [r - 0.1, 0, FRONT], 0.035, 10);
    });
    // 突き当たりの壁と丸窓
    k.add('white', latheGeo([[PORT + 0.12, 0.02], [W * 1.6, 0]], 72), { at: [0, 0, FRONT], rot: [0, Math.PI, 0] });
    k.add('hullDark', new THREE.TorusGeometry(PORT + 0.07, 0.085, 16, 72), { at: [0, 0, FRONT] });
    k.add('metal', new THREE.TorusGeometry(PORT, 0.018, 10, 72), { at: [0, 0, FRONT - 0.05] });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      k.add('metal', new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), { at: [Math.cos(a) * (PORT + 0.2), Math.sin(a) * (PORT + 0.2), FRONT - 0.03], rot: [Math.PI / 2, 0, 0] });
    }
    // 後ろの壁とハッチ
    k.add('white', latheGeo([[W * 1.6, 0], [0.8, 0.02]], 64), { at: [0, 0, BACK] });
    k.add('hullDark', new THREE.TorusGeometry(0.8, 0.07, 14, 64), { at: [0, 0, BACK + 0.03] });
    // ハッチの奥は、着陸船へつながる短い通路
    k.add('cream', new THREE.CylinderGeometry(HATCH - 0.04, HATCH - 0.04, NECK, 48, 1, true).scale(-1, 1, 1), { at: [0, 0, BACK - NECK / 2], rot: [Math.PI / 2, 0, 0] });
    for (const z of [0.35, 0.8, 1.25]) k.add('hullDark', new THREE.TorusGeometry(HATCH - 0.05, 0.03, 10, 48), { at: [0, 0, BACK - z] });
    k.add('white', latheGeo([[HATCH, 0], [0.01, 0.02]], 48), { at: [0, 0, BACK - NECK] });
    for (const s of [-1, 1]) k.rod('accent', [s * 0.5, -0.5, BACK - 0.2], [s * 0.5, -0.5, BACK - NECK + 0.1], 0.016, 8);
    const d = new Kit();
    d.add('cream', latheGeo([[HATCH, 0], [0.7, 0.05], [0.01, 0.08]], 48), { at: [HATCH, 0, -0.02] });
    d.add('hullDark', latheGeo([[0.01, -0.05], [0.7, -0.04], [HATCH, 0]], 48).rotateY(Math.PI), { at: [HATCH, 0, -0.03] });
    d.add('accent', new THREE.TorusGeometry(0.28, 0.022, 10, 40), { at: [HATCH, 0, 0.16] });
    for (let i = 0; i < 3; i++) d.rod('metal', [HATCH, 0, 0.05], [HATCH + Math.cos(i * 2.094 + 0.5) * 0.28, Math.sin(i * 2.094 + 0.5) * 0.28, 0.16], 0.015, 8);
    this.door.add(d.build(false));
    this.door.position.set(-HATCH, 0, BACK);
    const lit = new THREE.MeshStandardNodeMaterial({ color: 0xffffff });
    lit.emissiveNode = vec3(1, 0.89, 0.72).mul((this.power as any).mul(6.95).add(0.05));
    const lamps = strips.build(false);
    lamps.traverse((o) => { if (o instanceof THREE.Mesh) o.material = lit; });
    this.group.add(k.build(false), lamps, this.door);

    // 宙に浮く水の玉。縁だけが明るく、まわりをゆがませるように見せる
    const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.02, metalness: 0, transparent: true, depthWrite: false });
    const p: any = positionLocal, facing: any = normalView.dot(positionViewDirection).clamp(0, 1);
    const swell: any = mx_noise_float(p.mul(1.4).add(vec3(0, (this.time as any).mul(0.7), 0)));
    mat.positionNode = p.mul(swell.mul(0.2).add(1));
    mat.colorNode = vec3(0.45, 0.62, 0.7);
    mat.opacityNode = Fn(() => mix(float(0.92), float(0.16), facing.pow(0.65)))();
    mat.emissiveNode = mix(vec3(0.5, 0.66, 0.74), vec3(0.02, 0.05, 0.07), facing.pow(0.5)).mul(0.8);
    const ball = new THREE.SphereGeometry(1, 40, 28);
    for (const r of [0.085, 0.036, 0.022, 0.014, 0.01]) {
      const m = new THREE.Mesh(ball, mat);
      m.scale.setScalar(r);
      this.water.push(m);
      this.group.add(m);
    }
    // おにぎり
    const tri = new THREE.Shape();
    tri.moveTo(-0.03, -0.026);
    tri.lineTo(0.03, -0.026);
    tri.lineTo(0, 0.028);
    tri.closePath();
    const rice = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.022, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.012, bevelSegments: 5 }), new THREE.MeshStandardNodeMaterial({ color: 0xf1eee4, roughness: 0.9 }));
    rice.position.z = -0.011;
    const nori = new THREE.Mesh(new RoundedBoxGeometry(0.044, 0.044, 0.05, 2, 0.006), new THREE.MeshStandardNodeMaterial({ color: 0x0f1a12, roughness: 0.75 }));
    nori.position.y = -0.026;
    this.rice.add(rice, nori);
    this.group.add(this.rice, ...this.cranes.map((c) => c.group));

    const key = new THREE.PointLight(0xfff0dc, 3.4, 9, 1.5);
    key.position.set(0, 0.85, -1.6);
    const far = new THREE.PointLight(0xfff0dc, 2.2, 7, 1.5);
    far.position.set(0.2, 0.8, 1.6);
    const blue = new THREE.PointLight(0x7fb4ff, 2.4, 6, 1.4);
    blue.position.set(0, 0, FRONT - 0.3);
    for (const light of [key, far, blue]) this.lights.push({ light, full: light.intensity });
    this.beyond.position.set(0, 0.35, BACK - 1.1);
    this.group.add(key, far, blue, this.beyond);
  }

  /** 灯りの強さ。ハッチの開き具合と、その奥の灯り */
  private set(power: number, open: number): void {
    this.power.value = power;
    for (const { light, full } of this.lights) light.intensity = full * power;
    this.door.rotation.y = -1.62 * open;
    this.beyond.intensity = (9 - 5.5 * power) * open;
  }

  /** 553日ぶりに、後ろのハッチから乗員が帰ってくる。t は開きはじめるまでと、その後の秒数。灯りの強さを返す */
  welcome(t: number): number {
    this.time.value = t;
    // 灯りは、二度またたいてから点く
    const power = 0.05 + 0.95 * (0.35 * smooth(t, 3.2, 3.25) * (1 - smooth(t, 3.34, 3.4)) + smooth(t, 3.6, 3.95));
    this.set(power, ease(ramp(t, 0.5, 2.6)));
    const [a, b, c] = this.crew as [Hub['crew'][number], Hub['crew'][number], Hub['crew'][number]];
    const fly = ramp(t, 1.7, 8.4);
    a.body.float(t, 0.9);
    a.pivot.position.set(lerp(0.1, 0.4, fly), lerp(-0.1, -0.02, fly), lerp(BACK - 1.0, -1.5, fly * (1.7 - 0.7 * fly)));
    a.pivot.rotation.set(lerp(1.15, 0.36, ease(fly)), -0.42 * ease(fly), 0.12 - 0.2 * fly, 'ZYX');
    b.body.float(t + 3, 0.45);
    b.pivot.position.set(lerp(0, -0.42, fly), lerp(0.05, 0.22, fly), lerp(BACK - 2.6, -2.75, fly));
    b.pivot.rotation.set(1.05 - 0.2 * fly, 0.2, Math.PI * 0.72 + 0.25 * fly, 'ZYX');
    c.body.float(t + 6, 0.35);
    c.pivot.position.set(0.05, -0.1, lerp(BACK - 3.6, BACK - 0.5, fly));
    c.pivot.rotation.set(1.1, 0, -0.3, 'ZYX');
    b.pivot.visible = b.pivot.position.z > BACK - NECK;
    c.pivot.visible = c.pivot.position.z > BACK - NECK;
    for (const w of this.water) w.visible = false;
    this.rice.visible = false;
    const at = [[-0.2, -0.02, -0.2], [-0.62, 0.42, -1.5], [0.66, 0.5, -2.1]] as const;
    this.cranes.forEach(({ group, wings }, i) => {
      const [x, y, z] = at[i]!;
      group.position.set(x + 0.012 * Math.sin(t * 0.5 + i), y + 0.012 * Math.sin(t * 0.7 + i), z);
      group.rotation.set(0.08 * Math.sin(t * 0.3 + i), 0.9 + i * 2.1 + t * 0.09, 0.12);
      group.scale.setScalar(1.25);
      wings.forEach((w, j) => { w.rotation.z = (j ? 1 : -1) * 0.45; });
    });
    return power;
  }

  /** 乗員の体の中ほどの位置 */
  get people(): [number, number, number][] {
    return this.crew.map(({ pivot: { position: p } }) => [p.x, p.z, p.y]);
  }

  /** t は、この部屋の場面が始まってからの秒数 */
  /** 話しかけられた人が、体と顔をこちらへ向ける。setTime のあとに呼ぶ。話せる人の一覧を返す */
  attend(w: Walk): Folk[] {
    return (['water', 'upside', 'window'] as const).map((id, i) => {
      const { body, pivot } = this.crew[i]!;
      pivot.updateMatrixWorld();
      if (w.friend === id) {
        const k = ease(w.warmth), eye = new THREE.Vector3(w.x, w.y, w.z);
        const yaw = () => { const p = body.group.worldToLocal(eye.clone()); return Math.atan2(p.x, p.z); };
        pivot.rotateY(yaw() * 0.75 * k);
        pivot.updateMatrixWorld();
        body.look(yaw(), k);
      }
      const h = body.group.localToWorld(new THREE.Vector3(0, 1.6, 0.05));
      return { id, x: h.x, z: h.z, reach: 1.7, face: [h.x, h.y, h.z] };
    });
  }

  setTime(t: number): void {
    this.time.value = t;
    this.set(1, 0);
    const [a, b, c] = this.crew as [Hub['crew'][number], Hub['crew'][number], Hub['crew'][number]];
    // 水の玉を見つめる乗員
    a.body.float(t, 1);
    a.pivot.position.set(-0.58, -0.12 + 0.03 * Math.sin(t * 0.7), 0.35);
    a.pivot.rotation.set(0.12, 1.75 + 0.05 * Math.sin(t * 0.5), -0.1 + 0.03 * Math.sin(t * 0.6));
    // さかさまの乗員が、おにぎりへ手を伸ばす
    b.body.float(t + 3, 0.8);
    b.pivot.position.set(0.8, 0.12 + 0.03 * Math.sin(t * 0.6 + 1), 0.7);
    b.pivot.rotation.set(0.1, 1.95 + 0.04 * t, Math.PI - 0.06 + 0.04 * Math.sin(t * 0.5), 'ZYX');
    // 窓へ向かって、ゆっくり漂う乗員
    c.body.float(t + 6, 0.35);
    c.pivot.position.set(-0.62, 0.5, 2.1 + 0.05 * t);
    c.pivot.rotation.set(0.75, 0.25, 0.35 + 0.03 * Math.sin(t * 0.4), 'ZYX');

    const [w0, ...drops] = this.water as [THREE.Mesh, ...THREE.Mesh[]];
    w0.position.set(0.1 + 0.02 * Math.sin(t * 0.5), 0.2 + 0.025 * Math.sin(t * 0.8), 0.28);
    drops.forEach((d, i) => {
      const q = i * 1.9 + t * 0.12;
      d.position.set(w0.position.x + Math.cos(q) * (0.14 + i * 0.045 + t * 0.006), w0.position.y + Math.sin(q * 1.3) * (0.1 + i * 0.03), w0.position.z + Math.sin(q) * 0.13);
    });
    const at = [[-0.15, -0.42, -1.1], [0.42, -0.72, 0.3], [0.02, 0.62, 0.9]] as const;
    this.cranes.forEach(({ group, wings }, i) => {
      const [x, y, z] = at[i]!;
      group.position.set(x + 0.04 * t * (i ? -0.5 : 1), y + 0.03 * Math.sin(t * 0.6 + i), z + 0.03 * t);
      group.rotation.set(0.3 * Math.sin(t * 0.3 + i), i * 2.1 + t * 0.22, 0.25 + 0.15 * Math.sin(t * 0.4 + i * 2));
      group.scale.setScalar(1.25);
      wings.forEach((w, j) => { w.rotation.z = (j ? 1 : -1) * (0.45 + 0.05 * Math.sin(t * 1.4 + i)); });
    });
    this.rice.position.set(0.2 + 0.05 * smooth(t, 1, 6), -0.14 + 0.02 * Math.sin(t * 0.9), 0.62);
    this.rice.rotation.set(0.4 + t * 0.25, 0.5 + t * 0.35, 0.3);
    this.rice.scale.setScalar(1.25);
  }
}
