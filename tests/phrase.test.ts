import { describe, expect, it } from 'vitest';
import { CAPTIONS } from '../src/core/tour';
import { phrases } from '../src/ui/phrase';

const cut = (t: string) => phrases(t).split('\u200b');

describe('字幕の折り返し', () => {
  it('文節らしい所で区切る', () => {
    expect(cut('よく食べ、よく走る。着いたその日に、自分の足で立つために。')).toEqual(['よく', '食べ、', 'よく', '走る。', '着いたその日に、', '自分の', '足で', '立つために。']);
    expect(cut('てるてる坊主だけが、')).toEqual(['てるてる坊主だけが、']);
    expect(cut('「かなた」に、6人が')).toEqual(['「かなた」に、', '6人が']);
  });
  it('元の文を変えず、区切りの間は狭い画面の1行に収まる', () => {
    for (const { text } of CAPTIONS) {
      expect(cut(text).join('')).toBe(text);
      for (const p of cut(text)) expect(p.length, p).toBeLessThanOrEqual(17);
    }
  });
});
