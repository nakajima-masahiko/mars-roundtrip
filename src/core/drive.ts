import { clamp } from './math';

/** 前輪と後輪のあいだの長さ（m） */
const BASE = 4.1;
/** 車体を前後2つの円で表す。中心からの距離と半径（m） */
const REACH = 1.35;
const GIRTH = 1.9;

/** 運転する探査車の、位置と向きと速さ。描画から独立 */
export class Drive {
  /** 置かれるまでは、どこにもない */
  x = NaN;
  z = NaN;
  /** 歩くときと同じく、0 で -z、正で左を向く */
  yaw = 0;
  speed = 0;
  /** 前輪の向き。正で右 */
  steer = 0;
  /** 走った道のり。車輪の回転に使う */
  roll = 0;
  /** 追いかけるカメラの向き。車体から少し遅れて回る */
  trail = 0;

  park(x: number, z: number, yaw: number): void {
    Object.assign(this, { x, z, yaw, trail: yaw, speed: 0, steer: 0 });
  }

  /** 車体の上かどうか */
  covers(x: number, z: number, margin = 0.4): boolean {
    const dx = x - this.x, dz = z - this.z, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return Math.abs(-dx * s - dz * c) < 3.1 + margin && Math.abs(dx * c - dz * s) < 1.95 + margin;
  }

  /** go は前進、turn は右が正。blocked は、半径 r の円がぶつかるかどうか */
  step(dt: number, go: number, turn: number, blocked: (x: number, z: number, r: number) => boolean): void {
    const want = clamp(go, -1, 1) * (go < 0 ? 3 : 9);
    const brake = want * this.speed < 0 || Math.abs(want) < Math.abs(this.speed);
    const most = (brake ? 6 : 2.8) * dt;
    this.speed += clamp(want - this.speed, -most, most);
    this.steer += (clamp(turn, -1, 1) * (0.56 - 0.026 * Math.abs(this.speed)) - this.steer) * (1 - Math.exp(-dt * 5));
    const d = this.speed * dt, yaw = this.yaw - (d * Math.tan(this.steer) * 1.6) / BASE;
    const x = this.x - Math.sin(yaw) * d, z = this.z - Math.cos(yaw) * d;
    const hit = (px: number, pz: number, a: number) => [-REACH, REACH].some((r) => blocked(px - Math.sin(a) * r, pz - Math.cos(a) * r, GIRTH));
    // すでに何かに触れているときは、離れられるように動きを止めない
    if (hit(x, z, yaw) && !hit(this.x, this.z, this.yaw)) this.speed *= -0.15;
    else {
      Object.assign(this, { x, z, yaw });
      this.roll += d;
    }
    this.trail += (this.yaw - this.trail) * (1 - Math.exp(-dt * 2.6));
  }
}
