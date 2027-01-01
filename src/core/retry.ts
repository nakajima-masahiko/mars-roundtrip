/** 何回目の失敗のあと、次に試すまで待つ時間（ミリ秒） */
export const backoff = (failures: number): number => Math.min(15_000, 1000 * 2 ** (Math.max(1, failures) - 1));

/** 短い途切れなら気づかれないように、少し待ってやり直す */
export async function retry<T>(get: () => Promise<T>, waits: readonly number[] = [400, 1500]): Promise<T> {
  for (const ms of waits) {
    try {
      return await get();
    } catch {
      await new Promise((r) => setTimeout(r, ms));
    }
  }
  return get();
}
