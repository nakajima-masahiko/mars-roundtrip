/** ツアーの構成。時刻（秒）だけを入力とし、場面、経過日数、字幕を決める */
export type SceneId = 'orbit' | 'departure' | 'cruise' | 'arrival' | 'landing' | 'stay' | 'ascent' | 'return';

export interface Chapter {
  id: SceneId;
  title: string;
  start: number;
  duration: number;
  /** [場面内の秒, 経過日数] の折れ線 */
  days: readonly (readonly [number, number])[];
}

const define = (list: Omit<Chapter, 'start'>[]): Chapter[] => {
  let start = 0;
  return list.map((c) => {
    const out = { ...c, start };
    start += c.duration;
    return out;
  });
};

export const CHAPTERS: readonly Chapter[] = define([
  { id: 'orbit', title: '地球周回軌道', duration: 60, days: [[0, 0], [60, 0]] },
  { id: 'departure', title: '地球出発', duration: 40, days: [[0, 0], [22, 0.01], [24, 0.6], [40, 4]] },
  { id: 'cruise', title: '往路の航行', duration: 70, days: [[0, 4], [30, 110], [30.01, 110], [70, 196]] },
  { id: 'arrival', title: '火星到着', duration: 60, days: [[0, 197], [20, 199.9], [60, 200]] },
  { id: 'landing', title: '降下と着陸', duration: 60, days: [[0, 200.5], [60, 200.51]] },
  {
    id: 'stay', title: '火星滞在', duration: 110,
    days: [[0, 201], [22, 240], [22.01, 300], [38, 310], [38.01, 380], [56, 384], [56.01, 443], [74, 443.4], [74.01, 640], [90, 652], [90.01, 751.9], [110, 752]],
  },
  { id: 'ascent', title: '火星出発', duration: 50, days: [[0, 752.6], [22, 752.61], [22.01, 752.9], [50, 753]] },
  { id: 'return', title: '復路と帰還', duration: 90, days: [[0, 754], [7.5, 925], [7.51, 925], [22, 950], [22.01, 952.95], [90, 953]] },
]);

export const DURATION = CHAPTERS.reduce((s, c) => s + c.duration, 0);

export interface TourPoint {
  chapter: Chapter;
  index: number;
  /** 場面内の秒 */
  local: number;
}

export function locate(t: number): TourPoint {
  const x = Math.min(DURATION, Math.max(0, t));
  let index = CHAPTERS.length - 1;
  while (index > 0 && x < CHAPTERS[index]!.start) index--;
  const chapter = CHAPTERS[index]!;
  return { chapter, index, local: x - chapter.start };
}

export function missionDay({ chapter, local }: TourPoint): number {
  const k = chapter.days;
  for (let i = 1; i < k.length; i++) {
    const [t0, d0] = k[i - 1]!;
    const [t1, d1] = k[i]!;
    if (local <= t1) return d0 + ((d1 - d0) * (local - t0)) / (t1 - t0);
  }
  return k[k.length - 1]![1];
}

export interface Caption {
  scene: SceneId;
  from: number;
  to: number;
  text: string;
}

const c = (scene: SceneId, from: number, to: number, text: string): Caption => ({ scene, from, to, text });

export const CAPTIONS: readonly Caption[] = [
  c('orbit', 7, 15, '2035年6月。高度400キロから見る、日本列島の夜明け。'),
  c('orbit', 17, 27, '往還船「かなた」。6人を乗せて、火星へ行って帰ってくるための船です。'),
  c('orbit', 30, 40, '半径38メートルの輪が毎分3回まわり、火星と同じ重さを中につくります。'),
  c('orbit', 44, 55, '行きに200日、滞在に553日、帰りに200日。953日の旅が始まります。'),
  c('departure', 2, 10, '主エンジン点火。秒速3.64キロを足して、地球の重力を振り切ります。'),
  c('departure', 23, 28.4, 'エンジンが止まると、なにもかもが、落ちる先をなくします。'),
  c('departure', 30.5, 38.5, '月の軌道を越えると、地球はもう片手で隠せる大きさです。'),
  c('cruise', 2.5, 12, '火星への道は直線ではありません。太陽をまわりながら、火星の行く先で落ち合います。'),
  c('cruise', 13.5, 22.6, '地球から火星へ効率よく飛べる時期は、約26か月に一度しか来ません。'),
  c('cruise', 24.3, 29.6, '船の外で手が届くものは、全部、人がつくったものです。'),
  c('cruise', 31.5, 37.3, '回る居住区の中では、床が足を押し返します。重さは地球の約4割。'),
  c('cruise', 38, 44, 'よく食べ、よく走る。着いたその日に、自分の足で立つために。'),
  c('cruise', 46.2, 51.2, '窓の外で、地球はほかの星と見分けのつかない点になりました。'),
  c('cruise', 51.8, 56.6, '家族からの便りは、光の速さで6分かかって届きます。'),
  c('cruise', 59.5, 67.5, '音のない海を、6人を乗せた輪が、静かに渡っていきます。'),
  c('arrival', 3, 10.6, '出発から199日。赤い点だった火星が、ひとつの世界になります。'),
  c('arrival', 12.8, 18.8, '火星の月、フォボス。差し渡し26キロの、いびつな岩のかたまりです。'),
  c('arrival', 20, 31, 'マリネリス峡谷。長さは4000キロ、日本列島より長い大地の裂け目です。'),
  c('arrival', 33.5, 39.5, '窓の前で、だれも、しばらく口をききませんでした。'),
  c('arrival', 42, 53, '逆向きにエンジンを噴き、火星の重力につかまえてもらいます。'),
  c('landing', 2, 10, '6人は着陸船「いさご」に乗り移り、火星の空へ。'),
  c('landing', 12.6, 18.4, '薄い大気が機体の前で押しつぶされ、光る熱の膜になります。'),
  c('landing', 19, 25.4, '窓の外は、燃える空気。てるてる坊主だけが、平気な顔で揺れています。'),
  c('landing', 27.5, 38, '空気は地球の100分の1以下。エンジンを噴かし、足もとの小さな基地へ降りていきます。'),
  c('landing', 46, 56, '着陸。アルカディア平原、2036年1月12日。'),
  c('stay', 2.5, 9.3, '553日を過ごす地面に、最初の一歩。体の重さは、船の中と同じでした。'),
  c('stay', 11.5, 20.5, 'アルカディア基地。先に届いた荷物が、553日の家になります。'),
  c('stay', 23.5, 29.2, '温室では、葉物と豆とトマトが育ちます。'),
  c('stay', 31, 37.2, 'もぎたての、青い匂い。この星で、土の匂いがするのはここだけです。'),
  c('stay', 40, 47.6, '地面の下には、厚い氷があります。櫓で掘り、そりに載せて運びます。'),
  c('stay', 49.5, 55.2, '何千万年も眠っていた氷が、水になり、空気になり、帰りの燃料になります。'),
  c('stay', 57.5, 65, '443日目。地球は太陽の向こう側。「おはよう」が届くまで、22分。'),
  c('stay', 67, 73.4, '返事が届くのは、さらに22分後。待つあいだに、丘をひとつ越えます。'),
  c('stay', 75, 81, '砂嵐の季節。太陽が薄れ、基地は明かりを落として待ちます。'),
  c('stay', 82.5, 89.3, '嵐の夜は、灯りのまわりへ。将棋の勝ち星は、壁に数えてあります。'),
  c('stay', 92, 98.5, '最後の夕暮れ。火星の夕日は、青い。'),
  c('stay', 101, 108.5, '西の空の、ひときわ明るい星。あれが地球です。'),
  c('ascent', 3, 11.5, '753日目。火星でつくった燃料で、火星を離れます。'),
  c('ascent', 13.5, 21, '553日を過ごした家が、足もとで、砂粒のように小さくなります。'),
  c('ascent', 26, 36, '軌道で553日待っていた「かなた」に、6人が帰ってきます。'),
  c('ascent', 37.2, 41, '結合を確認。次の行き先は、地球。'),
  c('ascent', 43, 49.2, '553日前の折り鶴が、まだ宙に浮いて、待っていました。'),
  c('return', 1.2, 6.8, '帰り道も200日。こんどは、地球の行く先へ向かいます。'),
  c('return', 8.4, 12.9, '青い点が、少しずつ、帰る場所の形になります。'),
  c('return', 15, 21, '窓の外の青が、毎日すこしずつ大きくなります。'),
  c('return', 24, 33, '帰還カプセルに乗り移り、「かなた」と別れます。眼下に、日本列島が見えます。'),
  c('return', 35.6, 43.6, '秒速11.6キロ。大気との摩擦ではなく、押しつぶされた空気の熱が機体を包みます。'),
  c('return', 45.4, 50.4, '夜明け前の海で、迎えの船が、ひとすじの光を見つけました。'),
  c('return', 54, 62, 'パラシュート、開傘。'),
  c('return', 68, 76, '2038年2月3日。953日ぶりの、海の音。'),
  c('return', 80, 88.5, '「おかえり」が、もう遅れずに届きます。'),
];

export function captionAt({ chapter, local }: TourPoint): Caption | undefined {
  return CAPTIONS.find((k) => k.scene === chapter.id && local >= k.from && local < k.to);
}
