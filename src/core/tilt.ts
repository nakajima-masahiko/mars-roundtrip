import * as THREE from 'three/webgpu';

const DEG = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

type Permission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** 端末の傾きを、視点のずれに変える。持ち始めたときの向きを正面とする */
export class Tilt {
  /** 正面からのずれ（ラジアン）。yaw は左、pitch は上が正 */
  yaw = 0;
  pitch = 0;
  on = false;
  private heading = 0;
  private lift = 0;
  private from: [number, number] | null = null;
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly f = new THREE.Vector3();
  private static readonly SCREEN = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  private static readonly Z = new THREE.Vector3(0, 0, 1);

  static get available(): boolean {
    return 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches;
  }

  private readonly listen = (ev: DeviceOrientationEvent): void => {
    if (ev.beta === null || ev.gamma === null) return;
    this.e.set(ev.beta * DEG, (ev.alpha ?? 0) * DEG, -ev.gamma * DEG, 'YXZ');
    this.q.setFromEuler(this.e).multiply(Tilt.SCREEN).multiply(new THREE.Quaternion().setFromAxisAngle(Tilt.Z, -(screen.orientation?.angle ?? 0) * DEG));
    const f = this.f.set(0, 0, -1).applyQuaternion(this.q);
    this.lift = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
    // 真上や真下を向くと方位が定まらないので、直前の値を保つ
    if (Math.hypot(f.x, f.z) > 0.25) this.heading = Math.atan2(-f.x, -f.z);
    this.from ??= [this.heading, this.lift];
  };

  /** 許可を求めて始める。使えないときは false。押した操作の中から呼ぶ */
  async start(): Promise<boolean> {
    try {
      const ask = (DeviceOrientationEvent as unknown as Permission).requestPermission;
      if (ask && (await ask.call(DeviceOrientationEvent)) !== 'granted') return false;
    } catch {
      return false;
    }
    this.from = null;
    this.on = true;
    addEventListener('deviceorientation', this.listen);
    // 許可があっても、傾きを測れない端末では何も届かない
    for (let i = 0; i < 15 && !this.from; i++) await new Promise((r) => setTimeout(r, 100));
    if (!this.from) this.stop();
    return this.on;
  }

  stop(): void {
    removeEventListener('deviceorientation', this.listen);
    this.on = false;
    this.from = null;
  }

  /** 1コマ進める。ふるえを抑え、姿勢を変えても少しずつ正面へなじませる */
  update(dt: number): void {
    let y = 0, p = 0;
    if (this.on && this.from) {
      y = wrap(this.heading - this.from[0]);
      p = this.lift - this.from[1];
      const k = 1 - Math.exp(-dt / 20);
      this.from[0] += y * k;
      this.from[1] += p * k;
    }
    const s = 1 - Math.exp(-dt * 9);
    this.yaw += (y - this.yaw) * s;
    this.pitch += (p - this.pitch) * s;
    if (!this.on && Math.abs(this.yaw) + Math.abs(this.pitch) < 1e-3) this.yaw = this.pitch = 0;
  }
}
