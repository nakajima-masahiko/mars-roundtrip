const KANA = /[ぁ-ん]/;
const STOP = /[、。」）]/;
/** 次の語と切り離さない、ひらがなの終わり方 */
const KEEP = /(その|この|てるてる|お|ご|さらに)$/;

/**
 * 日本語の字幕を、文節らしい所だけで折り返せるようにする（幅のない空白を入れる）。
 * ひらがなの後に漢字、カタカナ、数字、かぎかっこが来る所と、句読点の後を区切りとみなす。
 * CSS の word-break: keep-all と組み合わせて使う。
 */
export function phrases(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!, next = text[i + 1];
    out += c;
    if (next === undefined || STOP.test(next)) continue;
    if (STOP.test(c) ? c !== '」' || !KANA.test(next) : KANA.test(c) && !KANA.test(next) && !KEEP.test(text.slice(0, i + 1))) out += '\u200b';
  }
  return out;
}
