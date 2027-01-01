import { Drive } from './drive';
import { Flight } from './flight';
import { clamp } from './math';

export type Hour = 'morning' | 'evening' | 'night';

/** 話せる人。火星の基地、船の居住区、重さのない通路、船の外の順 */
export type FolkId =
  | 'patrol' | 'ice' | 'radio' | 'plant' | 'medic' | 'captain' | 'shogi' | 'song' | 'tea'
  | 'helm' | 'sprout' | 'writer' | 'diners' | 'runner'
  | 'water' | 'upside' | 'window'
  | 'outside';
export interface Folk {
  id: FolkId;
  x: number;
  z: number;
  /** 話しかけられる近さ（m） */
  reach: number;
  /** 顔の位置。書かなければ、立っている人の高さで、体の真上 */
  face?: readonly [x: number, y: number, z: number];
}

/** 歩ける場所。solid は半径 r の円が通れない所、height は足もとの高さ */
export interface Ground {
  height(x: number, z: number): number;
  solid(x: number, z: number, r?: number): boolean;
  /** 岩を除いた、建物や機械だけを見る */
  tall?(x: number, z: number, r: number): boolean;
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
  /** 歩いている場面 */
  site: 'stay' | 'cruise' | 'departure' | 'eva' = 'stay';
  /** 重さのない所での、高さと上下の速さ */
  y = 0;
  private rise = 0;
  hour: Hour = 'morning';
  indoors = false;
  /** 基地の談話室の中にいるか */
  room = false;
  /** 歩くときの頭の上下（m）。動きを減らす設定では 0 */
  bob = 0.035;
  /** 場所や時刻を移った直後の暗さ */
  dim = 1;
  clock = 0;
  /** 操作。右と前が正、大きさは 1 まで */
  readonly input = { x: 0, y: 0, turn: 0, lift: 0, run: false };
  ground: Ground | null = null;
  /** 足が地面についたとき。強さは 1 が着地 */
  onStep: (force: number) => void = () => {};
  /** 基地に止まっている探査車 */
  readonly rover = new Drive();
  readonly drone = new Flight();
  /** 動かしている乗り物 */
  craft: 'rover' | 'drone' = 'rover';
  /** 乗り物のどこから見ているか。歩いているときは null */
  seat: 'cab' | 'chase' | null = null;
  /** 正面に見えている、空のもの */
  sight: 'earth' | 'sun' | null = null;
  /** 車がよけるべき人の居場所 */
  people: readonly (readonly [x: number, z: number, y?: number])[] = [];
  /** いま話しかけられる場所にいる人 */
  folk: readonly Folk[] = [];
  /** 話している相手。終えたあとも、warmth が 0 に戻るまで残る */
  friend: FolkId | null = null;
  talking = false;
  /** 相手がこちらへ向き直った度合い */
  warmth = 0;
  private facing = false;
  /** 会話の文が右に出るとき、相手を左へずらして見る角度 */
  aside = 0;
  /** 運転中に、車の向きからどれだけ横を見ているか */
  look = 0;
  private rest = 0;
  private vx = 0;
  private vz = 0;
  private vy = 0;
  private stride = 0;

  place(x: number, z: number, yaw: number, indoors = false, room = false): void {
    this.y = this.rise = this.warmth = 0;
    this.talking = this.facing = false;
    this.friend = null;
    this.folk = [];
    Object.assign(this, { x, z, yaw, indoors, room, pitch: 0, lift: 0, vx: 0, vz: 0, vy: 0, dim: 1, seat: null });
  }

  /** 重さのない所にいるか */
  get floating(): boolean {
    return this.site === 'departure' || this.site === 'eva';
  }

  /** 近くにいて、こちらの正面にいる人 */
  get near(): Folk | null {
    if (this.seat) return null;
    const a = this.yaw + this.lean, flat = this.floating ? Math.cos(this.pitch) : 1, up = this.floating ? Math.sin(this.pitch) : 0;
    let best: Folk | null = null, least = Infinity;
    for (const p of this.folk) {
      const dx = p.x - this.x, dz = p.z - this.z, dy = this.floating && p.face ? p.face[1] - this.y : 0, d = Math.hypot(dx, dy, dz);
      const ahead = (-Math.sin(a) * flat * dx + up * dy - Math.cos(a) * flat * dz) / Math.max(d, 1e-6);
      // 正面に近い人を優先する
      const score = d * (1.6 - ahead);
      if (d < p.reach && (ahead > 0.45 || d < 0.9) && score < least) [best, least] = [p, score];
    }
    return best;
  }

  /** 話し始める。相手のほうへ、ゆっくり向き直る */
  greet(id: FolkId): void {
    if (this.friend !== id) this.warmth = 0;
    this.friend = id;
    this.talking = this.facing = true;
  }

  part(): void {
    this.talking = this.facing = false;
  }

  /** 会話のあいだの、相手と自分の向き */
  private attend(dt: number): void {
    this.warmth = clamp(this.warmth + (this.talking ? dt / 0.8 : -dt / 0.8));
    if (!this.talking && this.warmth === 0) this.friend = null;
    const p = this.folk.find((f) => f.id === this.friend);
    if (!this.talking) return;
    // 離れたら、会話は終わる
    if (!p || Math.hypot(p.x - this.x, p.z - this.z) > p.reach * 1.5) return this.part();
    if (!this.facing) return;
    const [fx, fy, fz] = p.face ?? [p.x, 1.66, p.z];
    const to = Math.atan2(this.x - fx, this.z - fz) - this.aside - this.yaw - this.lean, k = 1 - Math.exp(-dt * 5);
    const turn = Math.atan2(Math.sin(to), Math.cos(to));
    this.yaw += turn * k;
    // 下に文が出るときは、相手の顔が上のほうに見えるよう、少し見下ろす
    const aim = Math.atan2(fy - (this.floating ? this.y : EYE), Math.hypot(this.x - fx, this.z - fz)) - (this.aside ? 0.05 : 0.2);
    this.pitch += (aim - this.pitch) * k;
    if (Math.abs(turn) < 0.01 && Math.abs(this.pitch - aim) < 0.01) this.facing = false;
  }

  board(seat: 'cab' | 'chase', craft = this.craft): void {
    this.craft = craft;
    this.part();
    Object.assign(this, { seat, indoors: false, room: false, look: 0, pitch: 0, lift: 0, dim: 1 });
    const it = this[craft];
    it.trail = it.yaw;
    this.x = it.x;
    this.z = it.z;
    this.yaw = it.yaw;
  }

  /** 車のそばの、立てる場所に降りる */
  alight(): void {
    const r = this.rover, s = Math.sin(r.yaw), c = Math.cos(r.yaw);
    for (const [side, ahead] of [[-4.6, 1], [4.6, 1], [-4.6, 4], [4.6, 4], [0, 6], [0, -6]] as const) {
      const x = r.x + c * side - s * ahead, z = r.z - s * side - c * ahead;
      if (this.ground?.solid(x, z)) continue;
      r.speed = 0;
      // 車のほうへ、少し斜めに向く
      return this.place(x, z, Math.atan2(x - r.x, z - r.z) + 0.5);
    }
  }

  turn(yaw: number, pitch: number): void {
    this.rest = 0;
    this.facing = false;
    if (this.seat) this.look += yaw;
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, -1.25, 1.35);
  }

  /** 地球の約0.38倍の重力で跳ぶ */
  jump(): void {
    if (this.seat) return;
    if (this.lift === 0) this.vy = this.indoors ? 1.2 : 3.2;
  }

  get eye(): number {
    const h = this.ground?.height(this.x, this.z) ?? 0;
    return h + EYE + this.lift + this.bob * Math.abs(Math.sin(this.stride));
  }

  step(dt: number): void {
    this.clock += dt;
    this.dim = Math.max(0, this.dim - dt / 0.7);
    this.attend(dt);
    if (this.seat) return this.ride(dt);
    this.yaw += this.input.turn * dt * 1.6;
    if (this.floating) this.hold(dt);
    if (this.site === 'departure') return this.drift(dt);
    if (this.site === 'eva') return this.soar(dt);
    const n = Math.max(1, Math.hypot(this.input.x, this.input.y));
    const speed = this.indoors ? (this.site === 'cruise' ? 1.8 : 1.1) : this.input.run ? 5.6 : 2.6;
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

  /** 話しているあいだは、流れていかないように体を止める */
  private hold(dt: number): void {
    if (!this.talking || Math.hypot(this.input.x, this.input.y, this.input.lift) > 0.05) return;
    const k = Math.exp(-dt * 4);
    this.vx *= k;
    this.vz *= k;
    this.rise *= k;
  }

  /** 重さのない通路を漂う。見ているほうへ進み、手を離しても流れ続け、壁でゆっくり跳ね返る */
  private drift(dt: number): void {
    const a = this.yaw + this.lean, push = 1.5 * dt, flat = Math.cos(this.pitch) * this.input.y;
    this.vx += (Math.cos(a) * this.input.x - Math.sin(a) * flat) * push;
    this.vz += (-Math.sin(a) * this.input.x - Math.cos(a) * flat) * push;
    this.rise += (Math.sin(this.pitch) * this.input.y + this.input.lift) * push;
    const busy = Math.hypot(this.input.x, this.input.y, this.input.lift) > 0.05;
    const v = Math.hypot(this.vx, this.vz, this.rise), k = Math.exp(-dt * (busy ? 0.5 : 0.22)) * Math.min(1, 1.3 / Math.max(v, 1e-6));
    const go = (p: number, speed: number, lo: number, hi: number): [number, number] => {
      const n = p + speed * k * dt;
      return n < lo || n > hi ? [clamp(n, lo, hi), -speed * k * 0.35] : [n, speed * k];
    };
    [this.x, this.vx] = go(this.x, this.vx, -0.82, 0.82);
    [this.y, this.rise] = go(this.y, this.rise, -0.82, 0.82);
    [this.z, this.vz] = go(this.z, this.vz, -4.1, 2.9);
    // 人の体からは、そっと押し返される
    for (const [px, pz, py = 0] of this.people) {
      const dx = this.x - px, dy = this.y - py, dz = this.z - pz, d = Math.hypot(dx, dy, dz);
      if (d > 0.55 || d < 1e-4) continue;
      const f = ((0.55 - d) / d) * 5 * dt;
      this.vx += dx * f;
      this.rise += dy * f;
      this.vz += dz * f;
    }
  }

  /** 船の外を、背中の噴射で飛ぶ。clear は船体までのすき間（m） */
  private soar(dt: number): void {
    const a = this.yaw + this.lean, flat = Math.cos(this.pitch) * this.input.y;
    const top = 15, k = 1 - Math.exp(-dt * (Math.hypot(this.input.x, this.input.y, this.input.lift) > 0.05 ? 0.9 : 0.5));
    this.vx += ((Math.cos(a) * this.input.x - Math.sin(a) * flat) * top - this.vx) * k;
    this.vz += ((-Math.sin(a) * this.input.x - Math.cos(a) * flat) * top - this.vz) * k;
    this.rise += ((Math.sin(this.pitch) * this.input.y + this.input.lift) * top - this.rise) * k;
    this.x += this.vx * dt;
    this.y += this.rise * dt;
    this.z += this.vz * dt;
    // 船体に近づきすぎたら、表面に沿って押し戻す
    const gap = this.clear(this.x, this.y, this.z);
    if (gap < 0) {
      const e = 0.05, nx = (this.clear(this.x + e, this.y, this.z) - gap) / e, ny = (this.clear(this.x, this.y + e, this.z) - gap) / e, nz = (this.clear(this.x, this.y, this.z + e) - gap) / e;
      const l = Math.hypot(nx, ny, nz) || 1, into = Math.min(0, (this.vx * nx + this.rise * ny + this.vz * nz) / l);
      this.x -= (nx / l) * gap;
      this.y -= (ny / l) * gap;
      this.z -= (nz / l) * gap;
      this.vx -= (nx / l) * into;
      this.rise -= (ny / l) * into;
      this.vz -= (nz / l) * into;
    }
  }

  /** 船体の近くと、遠くへ行きすぎる所で負になる距離 */
  clear: (x: number, y: number, z: number) => number = () => 1;

  private ride(dt: number): void {
    const { input: i, ground: g } = this, r = this[this.craft];
    if (r instanceof Flight) r.step(dt, i.y, i.x - i.turn, i.lift, (x, z, w) => !!g?.tall?.(x, z, w));
    else r.step(dt, i.y, i.x - i.turn, (x, z, w) => !!g?.solid(x, z, w) || this.people.some(([a, b]) => Math.hypot(a - x, b - z) < w + 0.4));
    this.x = r.x;
    this.z = r.z;
    // 走っているあいだは、見回したあと、ひとりでに前を向く
    this.rest += dt;
    if (this.rest > 2.5 && Math.abs(r.speed) > 1) {
      const k = Math.exp(-dt * 1.5);
      this.look = Math.atan2(Math.sin(this.look), Math.cos(this.look)) * k;
      this.pitch *= k;
    }
    this.yaw = r.yaw + this.look;
  }

  /** 壁に当たったら、沿って滑る */
  private slide(dx: number, dz: number): void {
    const free = (x: number, z: number) => !this.ground?.solid(x, z) && !this.rover.covers(x, z);
    // 何かの中に入ってしまったときは、出られるようにする
    const stuck = !free(this.x, this.z);
    if (stuck || free(this.x + dx, this.z)) this.x += dx;
    else this.vx = 0;
    if (stuck || free(this.x, this.z + dz)) this.z += dz;
    else this.vz = 0;
  }
}
