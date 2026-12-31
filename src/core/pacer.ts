/** フレーム時間の実測から、描く細かさ（画素の倍率）を決める */
export class Pacer {
  private frames: number[] = [];
  /** 直前に変えたときの、変える前の倍率とフレーム時間 */
  private last: { up: boolean; ratio: number; ms: number } | null = null;
  /** この回数だけ、次の変更を控える */
  private hold = 0;
  /** 細かくして遅くなった回数。くり返すほど、次に試すまでを長くする */
  private failed = 0;

  constructor(private readonly min = 0.6, private readonly window = 45) {}

  push(ms: number, ratio: number, max: number): number {
    this.frames.push(ms);
    if (this.frames.length < this.window) return ratio;
    const mid = this.frames.sort((a, b) => a - b)[this.window >> 1]!;
    this.frames = [];
    if (this.last) {
      const { up, ratio: before, ms: was } = this.last;
      this.last = null;
      if (up) {
        // 細かくして遅くなったら、すぐ元に戻す
        if (mid > Math.max(was * 1.25, 20)) {
          this.hold = 20 * 2 ** Math.min(4, this.failed++);
          return Math.min(max, before);
        }
      } else if (mid > was * 0.93) {
        // 下げても速くならないなら、原因は描画量ではない（省電力設定で毎秒30コマに制限されている端末など）。元に戻す
        this.hold = 24;
        return Math.min(max, before);
      }
    }
    if (this.hold > 0) this.hold--;
    if (mid > 27 && ratio > this.min && (this.hold === 0 || mid > 45)) {
      this.last = { up: false, ratio, ms: mid };
      return Math.max(this.min, ratio * (mid > 45 ? 0.72 : 0.86));
    }
    // 毎秒60コマが出ているなら、少しずつ細かくしてみる
    if (mid < 18 && ratio < max && this.hold === 0) {
      this.last = { up: true, ratio, ms: mid };
      this.hold = 4;
      return Math.min(max, ratio * 1.12);
    }
    return ratio;
  }
}
