import * as THREE from 'three/webgpu';
import { createCrew, type Crew } from './crew';
import { ease, lerp, ramp, rng } from '../core/math';
import { Kit, latheGeo, once, type MatName } from './kit';
import { label } from './surfaces';

export interface Lander {
  group: THREE.Group;
  /** 0で格納、1で展開 */
  setLegs(k: number): void;
}

/** 着陸脚を開いたとき、原点から足の裏までの高さ */
export const LANDER_FOOT = -4.6;
export const LANDER_TOP = 13.2;
/** 噴射口の位置（機体の下面） */
export const LANDER_NOZZLES: readonly (readonly [number, number])[] = [[2.1, 0], [-2.1, 0], [0, 2.1], [0, -2.1]];
export const LANDER_NOZZLE_Z = -2.3;

/** 着陸船「いさご」。+z が上、-z が耐熱面と噴射口。直径約11 m */
function landerBody(): THREE.Group {
  const k = new Kit();
  const r = rng(9);
  k.add('heat', latheGeo([[0.01, -1.75], [2, -1.6], [3.8, -1.1], [5.1, -0.25], [5.5, 0.45], [5.42, 0.75]], 64));
  k.add('hull', latheGeo([[5.42, 0.75], [5.25, 1.2], [4.35, 6.2], [3.55, 9.6], [2.7, 11.3], [1.9, 12]], 64));
  k.add('hullDark', latheGeo([[5.34, 1.0], [5.42, 1.05], [5.3, 1.6], [5.22, 1.6]], 64));
  k.add('accent', latheGeo([[4.29, 6.75], [4.33, 6.76], [4.16, 7.5], [4.12, 7.5]], 64));
  k.add('metal', latheGeo([[1.9, 12], [1.95, 12.7], [1.6, 12.8], [1.55, LANDER_TOP], [1.3, LANDER_TOP], [1.28, 12.7], [0.01, 12.7]], 40));
  // 窓
  for (const a of [-0.36, -0.12, 0.12, 0.36, Math.PI - 0.12, Math.PI + 0.12]) k.at({ rot: [0, 0, a] }, () => {
    k.box('dark', 0.16, 0.95, 1.15, { at: [3.83, 0, 8.55], rot: [0, -0.23, 0] });
    k.box('window', 0.2, 0.74, 0.92, { at: [3.83, 0, 8.55], rot: [0, -0.23, 0] });
  });
  // 乗降口とはしご
  k.at({ rot: [0, 0, 0] }, () => {
    k.box('hullDark', 0.16, 1.7, 2.3, { at: [4.72, 0, 4.3], rot: [0, -0.18, 0] });
    k.box('lamp', 0.12, 1.1, 0.1, { at: [4.6, 0, 5.75], rot: [0, -0.18, 0] });
  });
  // 外付けの箱、配管
  for (let i = 0; i < 44; i++) {
    const a = r() * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.35 && Math.cos(a) > 0) continue;
    const z = 1.9 + r() * 4.2;
    const R = 5.25 - ((z - 1.2) / 5) * 0.9;
    if (Math.abs(Math.cos(2 * a)) < 0.72) { r(); r(); r(); r(); continue; } // 脚の格納場所は空けておく
    k.at({ rot: [0, 0, a] }, () => k.box(r() < 0.55 ? 'hull' : 'metal', 0.18 + r() * 0.3, 0.4 + r(), 0.5 + r() * 1.3, { at: [R, 0, z], rot: [0, -0.18, 0] }));
  }
  // 着陸脚の格納場所。蝶番の受け、左右の縁、足を受ける台、灯り
  for (let i = 0; i < 4; i++) k.at({ rot: [0, 0, (i * Math.PI) / 2 + Math.PI / 4] }, () => {
    for (const y of [-1.25, 1.25]) k.box('hull', 0.75, 0.22, 0.6, { at: [5.48, y, LEG.z] });
    k.at({ at: [5.0, 0, 2.75], rot: [0, -0.18, 0] }, () => {
      k.box('dark', 0.1, 2.1, 3.9, { at: [-0.03, 0, 0.1] });
      for (const y of [-1, 1]) k.box('hull', 0.5, 0.14, 4.1, { at: [0.1, y * 1.06, 0.1] });
      k.box('hull', 0.5, 2.26, 0.14, { at: [0.1, 0, 2.15] });
      for (const y of [-1, 1]) k.box('lamp', 0.05, 0.1, 0.34, { at: [0.36, y * 1.06, 1.7] });
    });
  });
  // 姿勢制御
  for (let i = 0; i < 4; i++) k.at({ rot: [0, 0, (i * Math.PI) / 2 + Math.PI / 4] }, () => {
    k.box('hullDark', 0.7, 0.9, 1.1, { at: [3.6, 0, 9.4], rot: [0, -0.3, 0] });
    for (const d of [-1, 1]) k.add('nozzle', new THREE.ConeGeometry(0.2, 0.5, 12, 1, true), { at: [3.85, 0, 9.4 + d * 0.75], rot: [(-d * Math.PI) / 2, 0, 0] });
  });
  // 主噴射口
  for (const [x, y] of LANDER_NOZZLES) {
    const bell: [number, number][] = [];
    for (let j = 0; j <= 10; j++) bell.push([0.32 + 0.6 * Math.pow(j / 10, 0.6), -1.1 - (j / 10) * 1.3]);
    k.add('nozzle', latheGeo(bell, 28), { at: [x, y, 0] });
  }
  return k.build();
}

/** 着陸脚。蝶番は耐熱面のふちにあり、縮めてから側面のくぼみへ振り上げて格納する */
const LEG = {
  x: 5.72, z: 0.4,
  long: Math.hypot(2.2, 4.7), short: 3.15,
  down: Math.atan2(-4.7, 2.2), up: Math.PI / 2 + 0.18,
} as const;

/** 脚の外筒と、蝶番の軸から伸びる2本の支え。+x が足の方向 */
function legSleeve(): THREE.Group {
  const k = new Kit();
  k.rod('hull', [0, 0, 0], [2.75, 0, 0], 0.21, 16);
  k.rod('hullDark', [2.55, 0, 0], [2.8, 0, 0], 0.25, 16);
  k.rod('hullDark', [1.85, 0, 0], [2.1, 0, 0], 0.25, 16);
  k.rod('metal', [0, -1.25, 0], [0, 1.25, 0], 0.17, 14);
  for (const s of [-1, 1]) k.rod('metal', [0, s * 1.1, 0], [1.95, s * 0.18, 0], 0.085, 10);
  return k.build();
}

/** 外筒へ引き込まれる内筒。原点が足首 */
function legPiston(): THREE.Group {
  const k = new Kit();
  k.rod('metal', [-2.75, 0, 0], [0, 0, 0], 0.14, 14);
  return k.build();
}

/** 足。原点が足首、-z が足の裏 */
function legPad(): THREE.Group {
  const k = new Kit();
  k.add('hullDark', latheGeo([[0.01, -0.3], [0.7, -0.27], [0.82, -0.16], [0.78, -0.08], [0.2, 0.02], [0.01, 0.02]], 28));
  k.rod('metal', [0, -0.2, 0], [0, 0.2, 0], 0.16, 12);
  return k.build();
}

export function createLander(): Lander {
  const group = once('lander', landerBody);
  const mat = new THREE.MeshStandardNodeMaterial({ map: label('いさご'), transparent: true, roughness: 0.8, depthWrite: false });
  for (const s of [1, -1]) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), mat);
    const a = s > 0 ? 0.72 : Math.PI - 0.72;
    d.position.set(Math.cos(a) * 4.62, Math.sin(a) * 4.62, 5.3);
    d.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-Math.sin(a), Math.cos(a), 0),
      new THREE.Vector3(-Math.cos(a) * 0.18, -Math.sin(a) * 0.18, 0.98).normalize(),
      new THREE.Vector3(Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0.18).normalize(),
    ));
    group.add(d);
  }

  const legs = [0, 1, 2, 3].map((i) => {
    const spin = new THREE.Group();
    spin.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
    const hinge = once('lander-leg', legSleeve);
    hinge.position.set(LEG.x, 0, LEG.z);
    const piston = once('lander-piston', legPiston);
    const pad = once('lander-pad', legPad);
    hinge.add(piston, pad);
    spin.add(hinge);
    group.add(spin);
    return { hinge, piston, pad };
  });
  const setLegs = (v: number) => {
    // 格納は、縮む、振り上がる、の順。終わり際が少し重なる
    const reach = ease(ramp(v, 0.55, 1)), swing = 1 - ease(ramp(v, 0, 0.72));
    const length = lerp(LEG.short, LEG.long, reach), angle = lerp(LEG.down, LEG.up, swing);
    for (const { hinge, piston, pad } of legs) {
      hinge.rotation.y = -angle;
      piston.position.x = length;
      pad.position.x = length;
      // 足の裏は、開くと地面に、たたむと機体の外側に向く
      pad.rotation.y = angle - lerp(0, LEG.up, swing);
    }
  };
  setLegs(0);
  return { group, setLegs };
}

/** はしごの足元と、乗降口の台。原点は機体、上が +y、乗降口が +x。地面は LANDER_FOOT */
export const LADDER = { foot: 6.75, slope: 0.19, deck: 3.05 } as const;
export function createLadder(): THREE.Group {
  const k = new Kit();
  const { foot, slope, deck } = LADDER;
  const at = (h: number, z: number, out = 0): [number, number, number] => [foot - (h - LANDER_FOOT) * slope + out, h, z];
  for (const s of [-1, 1]) {
    k.rod('metal', at(LANDER_FOOT + 0.02, s * 0.27), at(deck, s * 0.27), 0.032, 10);
    k.box('hullDark', 0.24, 0.05, 0.16, { at: [foot, LANDER_FOOT + 0.03, s * 0.27] });
    for (const h of [-1.2, 1.2]) k.rod('metal', at(h, s * 0.27), [5.3 - Math.max(0, h) * 0.18, h + 0.2, s * 0.27], 0.022, 8);
    // 台の手すり
    k.rod('accent', at(deck, s * 0.6), at(deck, s * 0.6).map((v, i) => (i === 1 ? v + 1.05 : v)) as [number, number, number], 0.024, 10);
    k.rod('accent', [4.75, deck + 1.05, s * 0.6], at(deck, s * 0.6).map((v, i) => (i === 1 ? v + 1.05 : v)) as [number, number, number], 0.024, 10);
    k.rod('metal', at(deck, s * 0.5), [5.0, deck - 1.1, s * 0.5], 0.03, 8);
  }
  const rungs = Math.floor((deck - LANDER_FOOT) / 0.3);
  for (let i = 1; i <= rungs; i++) k.rod(i < 4 ? 'accent' : 'metal', at(LANDER_FOOT + i * 0.3, -0.27), at(LANDER_FOOT + i * 0.3, 0.27), 0.02, 10);
  k.box('hullDark', 0.75, 0.07, 1.3, { at: [4.98, deck - 0.02, 0] });
  // 足元を照らす灯り
  for (const s of [-1, 1]) k.box('lamp', 0.05, 0.08, 0.16, { at: [5.34, deck - 0.12, s * 0.42] });
  return k.build();
}

/** 帰還カプセル。+z が耐熱面、-z が頭頂 */
export const createCapsule = (): THREE.Group => once('capsule', capsuleBody);

function capsuleBody(): THREE.Group {
  const k = new Kit();
  k.add('heat', latheGeo([[2.5, -0.1], [2.55, 0.1], [2.3, 0.42], [1.6, 0.66], [0.8, 0.78], [0.01, 0.82]], 56));
  k.add('hull', latheGeo([[0.75, -3.1], [0.95, -2.95], [1.25, -2.3], [2.42, -0.35], [2.5, -0.1]], 56));
  k.add('metal', latheGeo([[0.01, -3.3], [0.7, -3.3], [0.75, -3.1]], 32));
  k.add('accent', latheGeo([[1.42, -2.02], [1.45, -2.02], [1.56, -1.82], [1.54, -1.82]], 56));
  for (let i = 0; i < 5; i++) k.at({ rot: [0, 0, i * 1.2566 + 0.4] }, () => {
    k.box('dark', 0.12, 0.62, 0.55, { at: [1.86, 0, -1.4], rot: [0, 0.54, 0] });
    k.box('window', 0.15, 0.44, 0.38, { at: [1.86, 0, -1.4], rot: [0, 0.54, 0] });
    k.box('hullDark', 0.14, 0.3, 0.3, { at: [2.32, 0.7, -0.55], rot: [0, 0.54, 0] });
  });
  return k.build();
}

/** 3つ一組のパラシュート。原点がカプセルの頭頂、+y が上。k は開き具合 */
export function createParachutes(): { group: THREE.Group; open: (k: number, t: number) => void } {
  const group = new THREE.Group();
  const gores = 24;
  const geo = new THREE.SphereGeometry(1, gores * 3, 14, 0, Math.PI * 2, 0, 1.25);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const rr = Math.hypot(x, z);
    // 布の継ぎ目ごとのふくらみ
    const puff = 1 + 0.045 * Math.abs(Math.sin((a * gores) / 2)) * rr;
    p.setXYZ(i, x * puff, y * 0.72, z * puff);
    const g = Math.floor(((a + Math.PI) / (Math.PI * 2)) * gores + 1e-4) % gores;
    const c = g % 4 === 0 ? [0.78, 0.2, 0.07] : [0.9, 0.88, 0.83];
    col.set(c, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
  const lineMat = new THREE.LineBasicNodeMaterial({ color: 0xcfc9bf });
  const units: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const u = new THREE.Group();
    const canopy = new THREE.Mesh(geo, mat);
    canopy.position.y = 36;
    canopy.name = 'canopy';
    canopy.castShadow = true;
    const pts: number[] = [];
    for (let j = 0; j < gores; j++) {
      const a = (j / gores) * Math.PI * 2;
      pts.push(0, 0, 0, Math.cos(a), 1, Math.sin(a));
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(lg, lineMat);
    lines.name = 'lines';
    lines.frustumCulled = false;
    u.add(canopy, lines);
    u.rotation.order = 'YXZ';
    u.rotation.y = (i / 3) * Math.PI * 2;
    units.push(u);
    group.add(u);
  }
  const open = (k: number, t: number) => {
    const R = 1.2 + 10.8 * k;
    units.forEach((u, i) => {
      const breathe = 1 + 0.03 * Math.sin(t * 2.1 + i * 2);
      const c = u.getObjectByName('canopy')!;
      c.scale.set(R * breathe, 4 + 8 * k, R * breathe);
      u.getObjectByName('lines')!.scale.set(R * 0.95 * breathe, 36 + (4 + 8 * k) * 0.72 * 0.32, R * 0.95 * breathe);
      u.rotation.x = 0.06 + 0.25 * k + 0.02 * Math.sin(t * 0.9 + i * 1.7);
    });
    group.visible = k > 0.001;
  };
  open(1, 0);
  return { group, open };
}

/** 迎えの船。全長約95 m、前は +z、喫水線が y=0 */
export function createRecoveryShip(): THREE.Group {
  const k = new Kit();
  const hull = (y0: number, y1: number, w0: number, w1: number, mat: MatName) => {
    // 上から見て船首がとがった形を、上下2つの大きさで結ぶ
    const outline = (w: number, s: number) => [[-w, -46], [-w, 18], [-w * 0.72, 34], [0, 49 * s], [w * 0.72, 34], [w, 18], [w, -46]] as const;
    const a = outline(w0, 0.95), b = outline(w1, 1.04);
    const pos: number[] = [], uv: number[] = [];
    const push = (x: number, y: number, z: number) => { pos.push(x, y, z); uv.push(z / 8, y / 8); };
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      const [p, q, r, s] = [a[i]!, a[j]!, b[i]!, b[j]!];
      for (const [v, y] of [[p, y0], [r, y1], [q, y0], [q, y0], [r, y1], [s, y1]] as const) push(v[0], y, v[1]);
    }
    for (let i = 1; i < b.length - 1; i++) for (const v of [b[0]!, b[i + 1]!, b[i]!]) push(v[0], y1, v[1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    k.add(mat, g);
  };
  hull(-3, 1.2, 6.6, 7.2, 'dark');
  hull(1.2, 6.2, 7.2, 8.4, 'white');
  hull(6.2, 6.5, 8.4, 8.4, 'accent');
  k.box('white', 13, 5, 26, { at: [0, 9, 6] });
  k.box('white', 11, 4, 18, { at: [0, 13.4, 8] });
  k.box('dark', 12.2, 1.5, 7.5, { at: [0, 17, 13.5] });
  k.box('white', 12.6, 0.7, 9, { at: [0, 18.1, 13] });
  k.box('accent', 4.4, 6, 5, { at: [0, 17.5, -1] });
  k.rod('white', [0, 18, 8], [0, 31, 8], 0.35, 8);
  k.rod('white', [-4, 26, 8], [4, 26, 8], 0.15);
  k.add('white', new THREE.SphereGeometry(1.8, 20, 14), { at: [3.6, 20.4, 5] });
  k.add('lamp', new THREE.SphereGeometry(0.4, 8, 6), { at: [0, 31.2, 8] });
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) k.box('window', 0.1, 0.9, 1.3, { at: [s * 6.52, 9.6, -4.5 + i * 2.6] });
  // 後ろの広い甲板とクレーン
  k.box('hullDark', 15, 0.3, 32, { at: [0, 6.6, -28] });
  for (const s of [-1, 1]) k.rod('accent', [s * 6, 6.5, -44], [s * 5, 19, -46], 0.6, 8);
  k.rod('accent', [-5, 19, -46], [5, 19, -46], 0.6, 8);
  return k.build(false);
}

/** 迎えの小舟。正面は +z、水面が y=0。長さ約6.8 m */
export function createTender(): { group: THREE.Group; crew: Crew[] } {
  const k = new Kit();
  // 浮き袋。左右の管が船首で1つになる
  const side = (s: number) => [[s * 1.05, 0.5, -3.2], [s * 1.1, 0.5, -1.2], [s * 1.08, 0.52, 0.8], [s * 0.9, 0.6, 2.1], [s * 0.5, 0.74, 3.0], [0, 0.84, 3.35]].map((p) => new THREE.Vector3(...(p as [number, number, number])));
  const path = new THREE.CatmullRomCurve3([...side(1), ...side(-1).reverse().slice(1)]);
  k.add('accent', new THREE.TubeGeometry(path, 72, 0.3, 16));
  for (const s of [-1, 1]) {
    k.add('accent', new THREE.ConeGeometry(0.3, 0.45, 16, 1), { at: [s * 1.05, 0.5, -3.42], rot: [-Math.PI / 2, 0, 0] });
    k.rod('cloth', [s * 1.38, 0.6, -2.6], [s * 1.36, 0.62, 1], 0.025);
  }
  // 船底。浮き袋の線に沿わせ、裏からも見えるように両面を張る
  const pos: number[] = [], uv: number[] = [];
  const N = 12;
  const row = (i: number) => {
    const p = path.getPoint((i / N) * 0.5);
    const y = -0.34 + 0.9 * Math.max(0, (p.z - 0.4) / 2.95) ** 2;
    return [[p.x, p.y - 0.12, p.z], [0, y, p.z], [-p.x, p.y - 0.12, p.z]] as [number, number, number][];
  };
  for (let i = 0; i < N; i++) {
    const a = row(i), b = row(i + 1);
    for (const k of [0, 1]) {
      const [p, q, r, t] = [a[k]!, a[k + 1]!, b[k]!, b[k + 1]!];
      for (const v of [p, q, r, r, q, t, p, r, q, r, t, q]) { pos.push(...v); uv.push(v[2] / 4, v[1]); }
    }
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  hull.computeVertexNormals();
  k.add('white', hull);
  k.box('hullDark', 1.9, 0.08, 4.6, { at: [0, 0.34, -0.8] });
  k.box('white', 1.9, 0.7, 0.12, { at: [0, 0.3, -3] });
  // 操舵台、風よけ、座席、船外機、やぐらの灯
  k.box('white', 0.8, 0.85, 0.6, { at: [0, 0.8, -0.5] });
  k.box('dark', 0.74, 0.06, 0.4, { at: [0, 1.25, -0.6], rot: [-0.4, 0, 0] });
  k.box('glass', 0.86, 0.5, 0.03, { at: [0, 1.5, -0.24], rot: [-0.35, 0, 0] });
  k.box('dark', 0.7, 0.45, 0.6, { at: [0, 0.6, -2.0] });
  k.box('dark', 0.42, 0.62, 0.55, { at: [0, 0.95, -3.35] });
  k.box('metal', 0.16, 1.0, 0.24, { at: [0, 0.2, -3.4] });
  for (const s of [-1, 1]) k.rod('metal', [s * 0.75, 0.5, -2.6], [s * 0.6, 2.1, -2.75], 0.035, 8);
  k.rod('metal', [-0.6, 2.1, -2.75], [0.6, 2.1, -2.75], 0.035, 8);
  k.add('lamp', new THREE.SphereGeometry(0.07, 12, 8), { at: [0, 2.2, -2.75] });
  const group = k.build();
  const crew: Crew[] = [];
  const vest = { suit: 0xd8622c, trim: 0xe8e4da, skin: 0xc99473, hair: 0x15110f };
  for (const [i, x, z] of [[0, 0, -1.15], [1, 0.45, 1.3]] as const) {
    const c = createCrew(i ? { ...vest, skin: 0x7c4f36 } : vest);
    c.group.position.set(x, 0.38, z);
    c.walk(0.6 + i, 0.25);
    crew.push(c);
    group.add(c.group);
  }
  return { group, crew };
}
