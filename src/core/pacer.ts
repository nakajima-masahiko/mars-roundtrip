/** フレーム時間の実測から、描く細かさ（画素の倍率）を決める */
export class Pacer {
  private frames: number[] = [];
  /** 直前に細かさを下げたときの、下げる前の倍率とフレーム時間 */
  private drop: { ratio: number; ms: number } | null = null;
  private hold = 0;

  constructor(private readonly min = 0.6, private readonly window = 45) {}

  push(ms: number, ratio: number, max: number): number {
    this.frames.push(ms);
    if (this.frames.length < this.window) return ratio;
    const mid = this.frames.sort((a, b) => a - b)[this.window >> 1]!;
    this.frames = [];
    if (this.drop) {
      const { ratio: before, ms: was } = this.drop;
      this.drop = null;
      // 下げても速くならないなら、原因は描画量ではない（省電力設定で毎秒30コマに制限されている端末など）。元に戻す
      if (mid > was * 0.93) {
        this.hold = 24;
        return Math.min(max, before);
      }
    }
    if (this.hold > 0) this.hold--;
    if (mid > 27 && ratio > this.min && this.hold === 0) {
      this.drop = { ratio, ms: mid };
      return Math.max(this.min, ratio * (mid > 45 ? 0.72 : 0.86));
    }
    if (mid < 12 && ratio < max) return Math.min(max, ratio * 1.08);
    return ratio;
  }
}
