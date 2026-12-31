import { clamp } from './math';

/** この高さ（地面から m）より上なら、どの建物も越えられる */
const CLEAR = 21;
const LOW = 3, HIGH = 110;
/** 基地からこれより遠くへは行かない（m） */
const RANGE = 520;

/** 操縦する無人ヘリコプターの、位置と動き。描画から独立 */
export class Flight {
  x = 40;
  z = 60;
  /** 地面からの高さ */
  up = 24;
  /** 歩くときと同じく、0 で -z、正で左を向く */
  yaw = 0.7;
  /** 前へ進む速さ、横へ流れる速さ、上がる速さ */
  speed = 0;
  slip = 0;
  climb = 0;
  turn = 0;
  trail = 0.7;

  /** go は前進、turn は右、lift は上昇が正。tall は、半径 r の円が建物にかかるかどうか */
  step(dt: number, go: number, turn: number, lift: number, tall: (x: number, z: number, r: number) => boolean): void {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    this.speed += (clamp(go, -1, 1) * (go < 0 ? 7 : 17) - this.speed) * ease(1.1);
    this.climb += (clamp(lift, -1, 1) * 7 - this.climb) * ease(2.2);
    const before = this.turn;
    this.turn += (clamp(turn, -1, 1) - this.turn) * ease(3);
    const spin = ((before + this.turn) / 2) * 1.05 * dt;
    this.yaw -= spin;
    // 向きを変えても、勢いは少しのあいだ元の向きへ残る
    this.slip = (this.slip - this.speed * spin) * Math.exp(-dt * 1.4);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    let x = this.x + (-s * this.speed + c * this.slip) * dt, z = this.z + (-c * this.speed - s * this.slip) * dt;
    const far = Math.hypot(x, z);
    if (far > RANGE) [x, z] = [(x * RANGE) / far, (z * RANGE) / far];
    let up = clamp(this.up + this.climb * dt, LOW, HIGH);
    // 建物の上では、屋根の高さより下へ降りない。横からは近づけない
    if (up < CLEAR && tall(x, z, 3)) {
      if (this.up >= CLEAR - 0.01) up = CLEAR;
      else if (!tall(this.x, this.z, 3)) {
        [x, z] = [this.x, this.z];
        this.speed *= -0.2;
        this.slip = 0;
      }
    }
    if (up === LOW || up === HIGH || up === CLEAR) this.climb *= 0.5;
    Object.assign(this, { x, z, up });
    this.trail += (this.yaw - this.trail) * ease(2.4);
  }
}
