import type { App } from '../app';
import { Walk, type FolkId, type Ground, type Hour } from '../core/walk';
import type { CruiseScene } from '../scenes/cruise';
import type { DepartureScene } from '../scenes/departure';
import type { StayScene } from '../scenes/stay';
import { phrases } from './phrase';
import { TALKS } from './talks';

interface Spot {
  name: string;
  at: [x: number, z: number];
  /** 重さのない所での高さ */
  y?: number;
  /** 最初に向く先 */
  look: [x: number, z: number];
  indoors?: boolean;
  /** 談話室の中の座標で書く */
  room?: boolean;
}

const SPOTS: readonly Spot[] = [
  { name: '基地の前', at: [22, 41], look: [-8, 6] },
  { name: '温室の中', at: [-24, 17], look: [-40, 17], indoors: true },
  { name: '談話室', at: [-1.2, -2.7], look: [0.1, 0.5], indoors: true, room: true },
  { name: '氷の櫓', at: [66, 65], look: [59, 53] },
  { name: 'アンテナ', at: [-31, -13], look: [-46, -26] },
  { name: '着陸船', at: [146, -52], look: [165, -70] },
];
/** 近づくと読める、もののはなし。先に書いたものを優先する。[x, z, 近さ(m), 文] */
const NOTES: readonly (readonly [number, number, number, string])[] = [
  [-34, 17, 14, '温室。葉物と豆とトマトが、膜1枚で火星の外気と隔てられて育ちます。'],
  [58, 52, 18, '氷を掘る櫓。地面の下の氷は、水と空気と、帰りの燃料になります。'],
  [-46, -26, 24, '直径11メートルのアンテナ。地球へ電波が届くまで、近いときは約3分、遠いときは約22分かかります。'],
  [165, -70, 27, '着陸船「いさご」。6人を乗せて降り、帰りも同じ船で飛び立ちます。'],
  [96, 62, 14, '無人の貨物船。人より先に着いて、基地の材料を運んできました。'],
  [122, 96, 14, '2隻めの貨物船。食べ物と機械を積んで、人の来る日を待っていました。'],
  [10, -64, 32, '太陽電池の畑。砂嵐の季節には発電が減るので、明かりを落として待ちます。'],
  [36, 37, 12, '燃料をつくる機械とタンク。火星の空気と氷から、帰りの燃料と酸素をつくります。'],
  [2, 3, 46, '居住棟。かぶせた土が、宇宙から来る放射線と、夜の寒さを防ぎます。'],
];
/** 談話室の中のはなし */
const ROOM: typeof NOTES = [
  [1.3, -4.3, 1.7, '小さな台所。水は、息や洗い物からも集めて、くり返し使います。'],
  [1.95, 0.95, 1.1, '古い歌を弾く人。楽器は、地球から持ってきた数少ない私物です。'],
  [0, 2.9, 1.3, '丸い窓。厚い板を重ねて、外の薄い空気と部屋の空気を隔てています。'],
  [-2.4, 1.3, 1.3, '本と道具の棚。帰るときは、次の6人のために残していきます。'],
  [0, 0, 2.2, '将棋を指す二人。帰りの日まで、勝ち負けを壁に書き続けています。'],
];
/** 船の居住区。x は通路に沿った道のり、z は通路の横の位置 */
const DECK: readonly Spot[] = [
  { name: '通路', at: [-7, 0.1], look: [5, 0], indoors: true },
  { name: '食卓', at: [0.2, -0.5], look: [1.9, -2.1], indoors: true },
  { name: '菜園', at: [6.2, -0.4], look: [5, -2], indoors: true },
  { name: '机', at: [7.9, 0.2], look: [9.2, 1.9], indoors: true },
  { name: '運動の場所', at: [14, -0.5], look: [16, -2.3], indoors: true },
];
const ABOARD: typeof NOTES = [
  [1.77, -1.85, 2.4, '食卓。毎日決まった時刻に、手の空いた人が集まって食べます。'],
  [5, -1.72, 1.8, '壁の菜園。葉物は食卓にのぼり、部屋の空気もきれいにします。'],
  [9, 1.62, 1.8, '書き物の机。地球への便りは、着くまでに何分もかかります。'],
  [15.9, -2.28, 3, '走る場所。体の力が落ちないように、毎日2時間ほど体を動かします。'],
  [-7, 0, 5.5, '回る居住区。輪が回る勢いで、火星と同じ0.38倍の重さがかかります。床は、輪の内側に沿って弧を描いています。'],
];
/** 船の芯の、重さのない通路。z の先に丸窓がある */
const HUB: readonly Spot[] = [
  { name: '通路の奥', at: [0.2, -3.2], look: [0, 3], indoors: true },
  { name: '水の玉', at: [0.12, -0.75], look: [0.08, 0.3], indoors: true },
  { name: '丸窓', at: [0.05, 2.1], look: [0, 3.3], indoors: true },
];
/** 船の外。x と z は、船の芯からの位置 */
const EVA: readonly Spot[] = [
  { name: '全体', at: [95, 105], look: [0, 12], indoors: true },
  { name: '回る輪', at: [58, 48], look: [36, 24], indoors: true },
  { name: '船外の乗員', at: [-1.4, 40.6], y: 6.9, look: [-3.3, 36.4], indoors: true },
  { name: '機首', at: [22, 104], look: [0, 66], indoors: true },
  { name: 'エンジン', at: [26, -100], look: [0, -58], indoors: true },
];
const ORBIT: typeof NOTES = [
  [-3.6, 36.4, 11, '船体を点検する乗員。命綱1本で、船とつながっています。近づくと、無線で話せます。'],
  [0, 80, 32, '機首の着陸船「いさご」。火星に着くと、ここから離れて降ります。'],
  [0, -68, 42, '3基のエンジンと、推進剤のタンク。出発のときと、火星に着くときに使います。'],
  [40, 26, 38, '回る居住区。1分に3回まわり、内側の床に重さを生みます。'],
];
const AFLOAT: typeof NOTES = [
  [0, 3.2, 1.7, '丸窓の外に地球。エンジンが止まると、船も人も同じ速さで進むので、体が浮きます。'],
  [0.1, 0.4, 1.3, '水は、重さがないと丸い玉になります。食べ物も鶴も、手を離したところに浮かびます。'],
  [0, -4.4, 1.6, '後ろの丸い扉は、着陸船「いさご」へ続きます。'],
];
/** 空を見上げたときのはなし */
const SIGHTS = {
  earth: '青白い星が地球です。すぐ隣の小さな点は月です。',
  sun: '火星の夕日は、まわりの空が青く見えます。細かな砂が、青い光を前へ散らすためです。',
} as const;
const HOURS: readonly [Hour, string][] = [['morning', '朝'], ['evening', '夕方'], ['night', '夜']];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (id) e.id = id;
  if (text) e.textContent = text;
  return e;
};
const button = (text: string, press: () => void, id = ''): HTMLButtonElement => {
  const b = el('button', id, text);
  b.type = 'button';
  b.addEventListener('click', press);
  return b;
};

/** 基地の人との会話。下に文を出し、たずねることを選ぶ */
class Chat {
  readonly box = el('section', 'talk');
  private readonly name = el('h2');
  private readonly line = el('p', 'talkline');
  private readonly row = el('div', 'asks');
  /** もうたずねたこと。次に話しかけたときも覚えている */
  private readonly asked = new Set<string>();
  private id: FolkId | null = null;

  constructor(private readonly close: () => void) {
    this.line.setAttribute('role', 'status');
    this.box.append(this.name, this.line, this.row);
    this.box.hidden = true;
  }

  get open(): boolean {
    return this.id !== null;
  }

  start(id: FolkId, hour: Hour): void {
    this.id = id;
    const { name, hello } = TALKS[id];
    this.name.textContent = name;
    this.box.hidden = false;
    this.say(typeof hello === 'string' ? hello : hello[hour]);
    this.choices();
  }

  end(): void {
    this.id = null;
    this.box.hidden = true;
  }

  private say(text: string): void {
    this.line.textContent = phrases(text);
    this.box.scrollTop = 0;
  }

  private choices(): void {
    const id = this.id!;
    const list = TALKS[id].asks.map(({ q, a }, i) => {
      const key = `${id}${i}`, b = button(q, () => {
        this.asked.add(key);
        this.read(a, 0);
      });
      b.classList.toggle('asked', this.asked.has(key));
      if (this.asked.has(key)) b.setAttribute('aria-label', `${q}（もう聞きました）`);
      return b;
    });
    this.row.replaceChildren(...list, button('またあとで', this.close, 'bye'));
  }

  private read(pages: readonly string[], i: number): void {
    this.say(pages[i]!);
    if (i + 1 >= pages.length) return this.choices();
    const next = button('続きを聞く', () => this.read(pages, i + 1), 'more');
    this.row.replaceChildren(next);
    next.focus({ preventScroll: true });
  }
}

/** 火星の基地や船の中を、自分で歩くときの操作部 */
export class Stroll {
  private readonly walk = new Walk();
  private readonly panel = el('div', 'stroll');
  private readonly keys = new Set<string>();
  private readonly hours = new Map<Hour, HTMLButtonElement>();
  private stick = { x: 0, y: 0 };
  private lift = 0;
  private readonly note = el('p', 'walknote');
  private since = 0;
  private outside: Ground | null = null;
  private parlour: Ground | null = null;
  private readonly touch = matchMedia('(pointer: coarse)').matches;
  private readonly off = button('降りる', () => this.quit());
  private readonly chat = new Chat(() => this.walk.part());
  /** 近くの人に話しかけるボタン */
  private readonly call = button('', () => this.speak(), 'call');
  private readonly seat = button('', () => this.walk.board(this.walk.seat === 'cab' ? 'chase' : 'cab'));

  constructor(private readonly app: App, private readonly leave: () => void, photo: () => void) {
    const top = el('div', 'spots'), row = el('div', 'hours');
    for (const [list, kind] of [[SPOTS, 'base'], [DECK, 'deck'], [HUB, 'hub'], [EVA, 'eva']] as const) for (const s of list) {
      const b = button(s.name, () => this.go(s));
      b.className = kind;
      top.append(b);
    }
    top.append(button('探査車に乗る', () => this.board('rover'), 'board'), button('空から見る', () => this.board('drone'), 'fly'));
    for (const [h, name] of HOURS) {
      const b = button(name, () => this.setHour(h));
      b.className = 'hour';
      this.hours.set(h, b);
      row.append(b);
    }
    row.append(button('写真', photo), button('旅に戻る', leave, 'leave'));
    const pad = el('div', 'stick'), knob = el('i');
    pad.setAttribute('aria-hidden', 'true');
    pad.append(knob);
    this.bindStick(pad, knob);
    const hop = button('跳ぶ', () => this.walk.jump(), 'hop');
    const ride = el('div', 'ride');
    ride.append(this.seat, this.off, this.pedals());
    this.panel.append(top, row, pad, hop, ride, this.note, this.call, this.chat.box);
    this.call.hidden = true;
    this.note.setAttribute('role', 'status');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.walk.bob = 0;
    this.panel.hidden = true;
    document.body.append(this.panel);
  }

  get on(): boolean {
    return this.app.walk !== null;
  }

  /** 場所を用意して、歩き始める */
  async start(site: Walk['site']): Promise<void> {
    const scene = (await this.app.prepare(site === 'eva' ? 'cruise' : site)) as StayScene | CruiseScene | DepartureScene;
    this.outside = await scene.ground();
    if ('parlour' in scene) this.parlour = await scene.parlour();
    this.walk.site = site;
    this.panel.classList.toggle('ship', site !== 'stay');
    this.panel.classList.toggle('afloat', site === 'departure' || site === 'eva');
    this.panel.classList.toggle('space', site === 'eva');
    this.go({ stay: SPOTS, cruise: DECK, departure: HUB, eva: EVA }[site][0]!);
    this.setHour('morning');
    this.since = this.walk.clock;
    this.app.view.reset();
    this.app.view.steer = (yaw, pitch) => this.walk.turn(yaw, pitch);
    this.app.walk = this.walk;
    this.panel.hidden = false;
    document.body.classList.add('walking');
    addEventListener('keydown', this.down);
    addEventListener('keyup', this.up);
    addEventListener('blur', this.clear);
  }

  stop(): void {
    this.app.walk = null;
    this.walk.part();
    this.chat.end();
    this.panel.classList.remove('talking');
    this.app.view.steer = null;
    this.app.view.reset();
    this.clear();
    this.panel.hidden = true;
    document.body.classList.remove('walking');
    removeEventListener('keydown', this.down);
    removeEventListener('keyup', this.up);
    removeEventListener('blur', this.clear);
  }

  /** はじめは操作の説明を、そのあとは近くにあるもののはなしを出す */
  tell(w: Walk): void {
    this.panel.classList.toggle('riding', w.seat !== null);
    const flying = w.seat !== null && w.craft === 'drone';
    this.panel.classList.toggle('flying', flying);
    this.off.textContent = flying ? '終える' : '降りる';
    const other = w.seat === 'cab' ? '外から見る' : flying ? '機体のカメラで見る' : '運転席から見る';
    if (this.seat.textContent !== other) this.seat.textContent = other;
    // 遠くへ歩いたり、場所を移ったりすると、会話は終わる
    if (this.chat.open && !w.talking) this.chat.end();
    if (this.panel.classList.contains('talking') !== this.chat.open) this.panel.classList.toggle('talking', this.chat.open);
    const near = this.chat.open ? null : w.near;
    if (this.call.hidden !== !near) this.call.hidden = !near;
    if (near) {
      const name = `${TALKS[near.id].name}に話しかける`;
      if (this.call.textContent !== name) this.call.textContent = name;
    }
    let text = '';
    if (w.clock - this.since < 7) text = this.help;
    else if (this.beckon(w)) text = '手を振っている人に近づくと、話を聞けます。';
    else if (w.sight) text = SIGHTS[w.sight];
    else {
      text = (w.site === 'eva' ? ORBIT : w.site === 'departure' ? AFLOAT : w.site === 'cruise' ? ABOARD : w.room ? ROOM : NOTES).find(([x, z, r]) => Math.hypot(w.x - x, w.z - z) < r)?.[3] ?? '';
    }
    if (text === this.note.dataset.text) return;
    this.note.dataset.text = text;
    this.note.classList.toggle('on', text !== '');
    if (text) this.note.textContent = phrases(text);
  }

  /** まだ誰とも話していないとき、外で人の近くに来たら、話せることを伝える */
  private met = false;
  private beckon(w: Walk): boolean {
    return !this.met && w.site === 'stay' && !w.indoors && !w.seat && !w.near && w.folk.some((p) => Math.hypot(p.x - w.x, p.z - w.z) < 13);
  }

  private speak(): void {
    const p = this.walk.near;
    if (!p) return;
    this.met = true;
    this.clear();
    // 横向きのスマートフォンでは、文が右側に出る（style.css の max-height: 460px と同じ条件）
    this.walk.aside = matchMedia('(max-height: 460px)').matches ? 0.42 : 0;
    this.walk.greet(p.id);
    this.chat.start(p.id, this.walk.hour);
    this.panel.classList.add('talking');
    this.call.hidden = true;
  }

  private get help(): string {
    if (this.walk.site === 'eva') return this.touch ? '左の丸で、見ているほうへ飛びます' : 'W A S D で、見ているほうへ飛ぶ。ドラッグで見回す';
    if (this.walk.site === 'departure') return this.touch ? '左の丸で、見ているほうへ体を押し出します' : 'W A S D で、見ているほうへ体を押し出す。ドラッグで見回す';
    if (this.walk.seat && this.walk.craft === 'drone') return this.touch ? '左の丸で進み、曲がります。右の矢印で上り下りします' : 'W と S で前後に、A と D で曲がる。スペースで上がり、Shift で下がる';
    if (this.walk.seat) return this.touch ? '左の丸を上へ倒すと進み、横へ倒すと曲がります' : 'W で進み、S で止まって下がる。A と D で曲がり、ドラッグで見回す';
    return this.touch ? '左の丸で歩き、景色をなぞると見回せます' : 'W A S D で歩く。ドラッグか左右の矢印で見回す。Shift で速く、スペースで跳ぶ。人の近くでは E で話しかける';
  }

  private quit(): void {
    if (this.walk.craft === 'drone') this.go(SPOTS[0]!);
    else this.walk.alight();
  }

  /** 空を飛ぶときの、上り下りのボタン。押しているあいだ動く */
  private pedals(): HTMLElement {
    const row = el('div', 'pedals');
    for (const [sign, name, face] of [[1, '上がる', '↑'], [-1, '下がる', '↓']] as const) {
      const b = button(face, () => {});
      b.setAttribute('aria-label', name);
      b.addEventListener('pointerdown', (e) => {
        try { b.setPointerCapture(e.pointerId); } catch { /* 合成イベントでは捕捉できない */ }
        this.lift = sign;
        this.feed();
      });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(end, () => {
        this.lift = 0;
        this.feed();
      });
      row.append(b);
    }
    return row;
  }

  private board(craft: 'rover' | 'drone'): void {
    if (this.walk.site !== 'stay') return;
    // 最初の1こまを描く前なら、車はまだ置かれていない
    if (!Number.isFinite(this.walk.rover.x)) return;
    this.since = this.walk.clock;
    this.walk.ground = this.outside;
    this.walk.board('chase', craft);
  }

  private go(s: Spot): void {
    this.walk.ground = s.room ? this.parlour : this.outside;
    this.walk.place(...s.at, Math.atan2(s.at[0] - s.look[0], s.at[1] - s.look[1]), s.indoors, s.room);
    this.walk.y = s.y ?? 0;
  }

  private setHour(h: Hour): void {
    this.walk.hour = h;
    this.walk.dim = 1;
    for (const [k, b] of this.hours) b.setAttribute('aria-pressed', String(k === h));
  }

  /** 左下の丸。指を置いて倒した向きへ歩く */
  private bindStick(pad: HTMLElement, knob: HTMLElement): void {
    let id = -1;
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect(), R = r.width / 2;
      const x = (e.clientX - r.left - R) / (R * 0.72), y = (e.clientY - r.top - R) / (R * 0.72), n = Math.max(1, Math.hypot(x, y));
      this.stick = { x: x / n, y: -y / n };
      knob.style.transform = `translate(${(this.stick.x * R * 0.6).toFixed(1)}px, ${(-this.stick.y * R * 0.6).toFixed(1)}px)`;
      this.feed();
    };
    pad.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      try { pad.setPointerCapture(id); } catch { /* 合成イベントでは捕捉できない */ }
      move(e);
    });
    pad.addEventListener('pointermove', (e) => e.pointerId === id && move(e));
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.stick = { x: 0, y: 0 };
      knob.style.transform = '';
      this.feed();
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
  }

  private readonly down = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') return this.chat.open ? this.walk.part() : this.leave();
    if (e.code === 'KeyE' && !e.repeat && !this.chat.open) return this.speak();
    if (e.code === 'Space') {
      const flying = this.walk.seat !== null && this.walk.craft === 'drone';
      if (document.activeElement instanceof HTMLButtonElement && !flying) return;
      e.preventDefault();
      if (flying) {
        this.keys.add(e.code);
        return this.feed();
      }
      if (!e.repeat) this.walk.jump();
      return;
    }
    if (!/^(Key[WASD]|Arrow.*|Shift.*)$/.test(e.code)) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);
    this.feed();
  };

  private readonly up = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.feed();
  };

  private readonly clear = (): void => {
    this.keys.clear();
    this.stick = { x: 0, y: 0 };
    this.lift = 0;
    this.feed();
  };

  private feed(): void {
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0), i = this.walk.input;
    i.x = this.stick.x + on('KeyD') - on('KeyA');
    i.y = this.stick.y + on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown');
    i.turn = on('ArrowLeft') - on('ArrowRight');
    i.lift = this.lift + on('Space') - on('ShiftLeft', 'ShiftRight');
    i.run = on('ShiftLeft', 'ShiftRight') === 1 || Math.hypot(this.stick.x, this.stick.y) > 0.97;
  }
}
