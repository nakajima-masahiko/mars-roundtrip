import * as THREE from 'three/webgpu';
import { Fn, cameraPosition, float, fog, mix, mx_noise_float, normalize, positionLocal, positionWorld, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { lerp, smooth } from '../core/math';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

type RGB = readonly [number, number, number];
const mixRGB = (a: RGB, b: RGB, t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/**
 * 火星の空、かすみ、光。
 * 昼は砂ぼこりで黄褐色、日の出と日没は太陽のまわりだけが青くなる。
 */
export class MarsAir {
  readonly dome: THREE.Mesh;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  readonly sunDir: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly horizon: N = uniform(new THREE.Vector3());
  private readonly zenith: N = uniform(new THREE.Vector3());
  private readonly glow: N = uniform(new THREE.Vector3());
  private readonly glowWide: N = uniform(1);
  private readonly discPower: N = uniform(1);
  private readonly density: N = uniform(1);
  /** 砂嵐の強さと、流れる砂の時刻 */
  readonly storm: N = uniform(0);
  readonly time: N = uniform(0);
  /** 太陽の明るさの目安（0〜1）。粒子の色に使う */
  daylight = 1;

  constructor(scene: THREE.Scene) {
    const sky = (d: N, disc: boolean): N => {
      const up: N = d.y.max(0);
      const c: N = mix(this.horizon, this.zenith, up.pow(0.52)).toVar();
      const k: N = d.dot(this.sunDir).clamp(-1, 1).toVar();
      const ang: N = k.acos();
      const wide: N = this.glowWide;
      const g: N = ang.div(wide.mul(0.55)).pow(2).negate().exp().mul(0.55)
        .add(ang.div(wide.mul(0.17)).pow(1.5).negate().exp().mul(1.15));
      c.addAssign(this.glow.mul(g).mul(smoothstep(-0.5, 0.02, d.y)));
      // 砂嵐の濃淡が風で流れる
      const q: N = d.mul(vec3(2.2, 4.6, 2.2)).add(vec3(this.time.mul(0.34), this.time.mul(-0.05), 0));
      const gust: N = mx_noise_float(q).mul(0.6).add(mx_noise_float(q.mul(2.3).add(5)).mul(0.35));
      c.mulAssign(gust.mul(this.storm).mul(0.62).add(1));
      if (disc) {
        // 日の出と日没に光る、高いところの薄い氷の雲
        const h: N = d.xz.div(d.y.max(0.01).add(0.12));
        const cirrus: N = mx_noise_float(vec3(h.mul(vec2(0.5, 2.1)), 1)).mul(0.6).add(mx_noise_float(vec3(h.mul(vec2(1.4, 6.3)), 2)).mul(0.4));
        c.mulAssign(smoothstep(0.02, 0.55, cirrus).mul(smoothstep(0.02, 0.18, d.y)).mul(0.34).mul(this.storm.oneMinus()).add(1));
        // 火星から見た太陽の視半径は約0.0031ラジアン
        c.addAssign(vec3(1, 0.97, 0.93).mul(smoothstep(0.0044, 0.0028, ang)).mul(this.discPower));
        c.addAssign(vec3(0.85, 0.93, 1).mul(ang.div(0.02).pow(2).add(1).reciprocal().mul(this.discPower).mul(0.018)));
      }
      return c;
    };
    const mat = new THREE.NodeMaterial();
    mat.side = THREE.BackSide;
    mat.depthWrite = false;
    mat.fog = false;
    mat.colorNode = Fn(() => vec4(sky(normalize(positionLocal) as N, true), 1))();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(90_000, 48, 32), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -5;

    const v: N = (positionWorld as N).sub(cameraPosition);
    const dist: N = v.length();
    const dir: N = v.div(dist.max(0.01));
    const flat: N = vec3(dir.x, dir.y.max(0).mul(0.6), dir.z).normalize();
    const amount: N = float(1).sub(dist.mul(this.density).negate().exp());
    (scene as any).fogNode = fog(Fn(() => sky(flat, false))(), amount);
    scene.add(this.dome, this.sun, this.sun.target, this.fill);
  }

  shadows(size: number, half: number): void {
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.setScalar(size);
    const c = s.shadow.camera;
    c.left = c.bottom = -half;
    c.right = c.top = half;
    c.near = 1;
    c.far = 900;
    s.shadow.bias = -0.0005;
    s.shadow.normalBias = 0.12;
  }

  /**
   * @param elevation 太陽の高さ（度）
   * @param azimuth 太陽の方位（度、北0・東90）
   * @param dust 砂嵐の強さ（0〜1）
   */
  set(elevation: number, azimuth: number, dust: number, focus: THREE.Vector3): void {
    const e = elevation * THREE.MathUtils.DEG2RAD, a = azimuth * THREE.MathUtils.DEG2RAD;
    const d = this.sunDir.value as THREE.Vector3;
    d.set(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
    const day = smooth(elevation, -9, 24);
    const low = 1 - smooth(elevation, 3, 21);
    const set = smooth(elevation, -7, 1.5);
    let hor = mixRGB([0.012, 0.011, 0.013], [0.66, 0.445, 0.27], day);
    let zen = mixRGB([0.002, 0.0022, 0.0035], [0.3, 0.195, 0.125], day);
    hor = mixRGB(hor, [0.2, 0.165, 0.145], low * set * 0.72);
    zen = mixRGB(zen, [0.07, 0.06, 0.058], low * set * 0.72);
    const glow = mixRGB([0.5, 0.42, 0.34], [0.3, 0.52, 0.8], low);
    const gk = set * lerp(1, 1.05, low);
    const storm: RGB = [0.21 * day, 0.108 * day, 0.05 * day];
    this.storm.value = dust;
    hor = mixRGB(hor, storm, dust * 0.9);
    zen = mixRGB(zen, [storm[0] * 0.92, storm[1] * 0.88, storm[2] * 0.85], dust * 0.93);
    this.horizon.value.set(...hor);
    this.zenith.value.set(...zen);
    this.glow.value.set(...glow).multiplyScalar(gk * (1 - dust * 0.82));
    this.glowWide.value = lerp(1, 0.86, low) * (1 + dust * 0.4);
    this.discPower.value = 60 * smooth(elevation, -0.6, 4) * (1 - dust) ** 5 + 9 * smooth(elevation, -0.6, 0.6) * (1 - dust) ** 5;
    this.density.value = lerp(1 / 46_000, 1 / 210, dust ** 2.2);

    // 低い太陽でも、長い影と人物のふちの光が出る強さを残す
    const direct = Math.max(smooth(elevation, -0.6, 17), 0.42 * smooth(elevation, -0.4, 4));
    this.sun.intensity = 4.1 * direct * (1 - dust * 0.97);
    this.sun.color.setRGB(1, lerp(0.9, 0.87, low), lerp(0.76, 0.82, low));
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(d, 420);
    this.sun.target.updateMatrixWorld();
    const amb = mixRGB(zen, hor, 0.55);
    const grey = amb[0] * 0.3 + amb[1] * 0.59 + amb[2] * 0.11;
    // 土の色と重なって赤くなりすぎないように、少し色を抜く
    this.fill.color.setRGB(...mixRGB(amb, [grey, grey, grey], 0.3 + 0.25 * dust));
    this.fill.groundColor.setRGB(0.42 * hor[0], 0.25 * hor[0], 0.14 * hor[0]);
    this.fill.intensity = lerp(3.6, 2.3, low * (1 - dust));
    this.daylight = Math.max(0.04, day * (1 - dust * 0.5));
  }

  follow(camera: THREE.Camera): void {
    this.dome.position.copy(camera.position);
    this.dome.updateMatrixWorld();
  }
}
