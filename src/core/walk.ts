import { clamp } from './math';

export type Hour = 'morning' | 'evening' | 'night';

/** 歩ける場所。solid は通れない所、height は足もとの高さ */
export interface Ground {
  height(x: number, z: number): number;
  solid(x: number, z: number): boolean;
}

/** 火星の重力（m/s²） */
export const GRAVITY = 3.71;
/** 目の高さ（m） */
export const EYE = 1.7;

/** 自分の足で歩くときの、位置と向き。描画から独立 */
export class Walk {
  x = 0;
  z = 0;
  /** 0 で -z（北）、正で左を向く */
  yaw = 0;
  pitch = 0;
  /** 地面からの足の高さ */
  lift = 0;
  /** 端末の傾きで向いている分。進む向きに足す */
  lean = 0;
  hour: Hour = 'morning';
  indoors = false;
  /** 場所や時刻を移った直後の暗さ */
  dim = 1;
  clock = 0;
  /** 操作。右と前が正、大きさは 1 まで */
  readonly input = { x: 0, y: 0, turn: 0, run: false };
  ground: Ground | null = null;
  /** 足が地面についたとき。強さは 1 が着地 */
  onStep: (force: number) => void = () => {};
  private vx = 0;
  private vz = 0;
  private vy = 0;
  private stride = 0;

  place(x: number, z: number, yaw: number, indoors = false): void {
    Object.assign(this, { x, z, yaw, indoors, pitch: 0, lift: 0, vx: 0, vz: 0, vy: 0, dim: 1 });
  }

  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, -1.25, 1.35);
  }

  /** 地球の約0.38倍の重力で跳ぶ */
  jump(): void {
    if (this.lift === 0) this.vy = this.indoors ? 1.2 : 3.2;
  }

  get eye(): number {
    const h = this.ground?.height(this.x, this.z) ?? 0;
    return h + EYE + this.lift + 0.035 * Math.abs(Math.sin(this.stride));
  }

  step(dt: number): void {
    this.clock += dt;
    this.dim = Math.max(0, this.dim - dt / 0.7);
    this.yaw += this.input.turn * dt * 1.6;
    const n = Math.max(1, Math.hypot(this.input.x, this.input.y));
    const speed = this.indoors ? 1.1 : this.input.run ? 5.6 : 2.6;
    const a = this.yaw + this.lean, right = (this.input.x / n) * speed, ahead = (this.input.y / n) * speed;
    // 跳んでいるあいだは、ほとんど向きを変えられない
    const k = 1 - Math.exp(-dt * (this.lift > 0 ? 0.8 : 7));
    this.vx += (Math.cos(a) * right - Math.sin(a) * ahead - this.vx) * k;
    this.vz += (-Math.sin(a) * right - Math.cos(a) * ahead - this.vz) * k;
    this.slide(this.vx * dt, this.vz * dt);
    if (this.vy !== 0 || this.lift > 0) {
      this.lift += this.vy * dt - (GRAVITY * dt * dt) / 2;
      this.vy -= GRAVITY * dt;
      if (this.lift <= 0) {
        this.lift = this.vy = 0;
        this.onStep(1);
      }
    } else {
      const v = Math.hypot(this.vx, this.vz);
      if (v > 0.15) {
        const from = Math.floor(this.stride / Math.PI);
        this.stride += v * dt * 2.1;
        if (Math.floor(this.stride / Math.PI) !== from) this.onStep(0.35);
      }
      else this.stride += (Math.round(this.stride / Math.PI) * Math.PI - this.stride) * (1 - Math.exp(-dt * 6));
    }
  }

  /** 壁に当たったら、沿って滑る */
  private slide(dx: number, dz: number): void {
    const free = (x: number, z: number) => !this.ground?.solid(x, z);
    // 何かの中に入ってしまったときは、出られるようにする
    const stuck = !free(this.x, this.z);
    if (stuck || free(this.x + dx, this.z)) this.x += dx;
    else this.vx = 0;
    if (stuck || free(this.x, this.z + dz)) this.z += dz;
    else this.vz = 0;
  }
}
