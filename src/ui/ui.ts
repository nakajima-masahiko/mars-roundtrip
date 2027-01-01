import { Tilt } from '../core/tilt';
import { STORIES } from './stories';
import { Stroll } from './stroll';
import './style.css';
import type { App } from '../app';
import type { Walk } from '../core/walk';
import { phrases } from './phrase';
import { CHAPTERS, DURATION, captionAt, locate, type TourPoint } from '../core/tour';
import { telemetry } from '../orbit/mission';
import type { Shot, TourScene } from '../scenes/types';
import { formatDelay, formatKm } from './format';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4.2v14H6zM13.8 5H18v14h-4.2z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h2.500v14H5zM19 5v14L8.500 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.500 5H19v14h-2.500zM5 5v14l10.500-7z"/></svg>',
  on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4.500v-15L8 9zM15.500 8.200v7.600a4.500 4.500 0 0 0 0-7.600zM15.500 4.300v2a6.500 6.500 0 0 1 0 11.400v2a8.500 8.500 0 0 0 0-15.400z"/></svg>',
  off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4.500v-15L8 9zM21 9.400 19.600 8 17.500 10.100 15.400 8 14 9.400l2.100 2.100-2.100 2.100 1.400 1.400 2.100-2.100 2.100 2.100 1.400-1.400-2.100-2.100z"/></svg>',
  visit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM10.6 7.6l3 .4 1.6 3 3 1.2-.7 1.7-3.6-1.4-.7-1.2-.7 3.2 2.4 2.4 1 5-2 .4-.9-4.5-2.7-2.4-1 3.1-3.6 3.6-1.4-1.4 3.2-3.3 1.5-6.6-1.5.9-.4 3.1-1.8-.2.5-4.1z"/></svg>',
  tilt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v12h6V5zM4 7v10l-3-5zm16 0 3 5-3 5z"/></svg>',
  photo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 7.4 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.400L15 4zm3 4.500a4.500 4.500 0 1 1 0 9 4.500 4.500 0 0 1 0-9zm0 2a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 10h2v7h-2zM11 6.500h2v2h-2zM12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"/></svg>',
};

const formatClock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export interface SoundControl {
  readonly enabled: boolean;
  toggle(): void;
  wake(): void;
}

export class UI {
  private caption = '';
  private lastInput = 0;
  private hudKey = '';
  private titled = -1;
  private waitFrom = 0;
  private hideAll = false;
  private segments: HTMLElement[] = [];
  private started = false;
  private stroll: Stroll | null = null;

  constructor(private app: App, private sound: SoundControl, private awake: (on: boolean) => void) {
    $('prev').innerHTML = ICON.prev;
    $('next').innerHTML = ICON.next;
    $('menu').innerHTML = ICON.menu;
    $('photo').innerHTML = `${ICON.photo}<span>写真に残す</span>`;
    $('photo').addEventListener('click', () => void this.photo());
    $('tilt').innerHTML = `${ICON.tilt}<span>傾けて見回す</span>`;
    $('visit').innerHTML = `${ICON.visit}<span></span>`;
    $('visit').addEventListener('click', () => void this.goWalking(this.near));
    $('floatship').addEventListener('click', () => void this.goWalking('departure'));
    $('evaship').addEventListener('click', () => void this.goWalking('eva'));
    $('walkship').addEventListener('click', () => void this.goWalking('cruise'));
    $('tilt').addEventListener('click', () => void this.tilt());
    this.segments = CHAPTERS.map((c) => {
      const i = document.createElement('i');
      i.style.setProperty('--w', String(c.duration));
      $('chapters').append(i);
      return i;
    });
    const seek = $<HTMLInputElement>('seek');
    seek.max = String(DURATION);
    seek.addEventListener('input', () => app.seek(+seek.value));
    $('start').addEventListener('click', () => this.begin());
    $('startsound').addEventListener('click', () => {
      this.toggleSound();
      this.begin();
    });
    $('again').addEventListener('click', () => {
      app.seek(0);
      this.setPlaying(true);
    });
    $('pick').addEventListener('click', () => this.openScenes());
    // 共有の画面がある端末だけに出す。閉じただけのときは、何も伝えない
    $('share').hidden = !('share' in navigator);
    $('share').addEventListener('click', () => {
      navigator.share({ title: document.title, url: location.origin + location.pathname }).catch(() => {});
    });
    $('play').addEventListener('click', () => this.toggle());
    $('prev').addEventListener('click', () => this.jump(-1));
    $('next').addEventListener('click', () => this.jump(1));
    $('recenter').addEventListener('click', () => app.view.reset());
    $('speed').addEventListener('click', () => {
      app.speed = app.speed === 1 ? 2 : app.speed === 2 ? 0.5 : 1;
      $('speed').textContent = `${app.speed}×`;
    });
    $('sound').addEventListener('click', () => this.toggleSound());
    const about = $<HTMLDialogElement>('about');
    $('menu').addEventListener('click', () => {
      this.tech();
      about.showModal();
    });
    about.addEventListener('click', (e) => e.target === about && about.close());

    $('now').addEventListener('click', () => this.openScenes());
    $('walk').addEventListener('click', () => void this.goWalking());
    $('walkend').addEventListener('click', () => void this.goWalking());
    $('shipend').addEventListener('click', () => void this.goWalking('cruise'));
    const scenes = $<HTMLDialogElement>('scenes');
    scenes.addEventListener('click', (e) => e.target === scenes && scenes.close());

    const touch = () => void (this.lastInput = performance.now());
    for (const e of ['pointermove', 'pointerdown', 'keydown']) addEventListener(e, touch, { passive: true });
    this.bindTap();
    addEventListener('keydown', (e) => this.key(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && app.playing) this.setPlaying(false);
    });
    this.refreshButtons();
  }

  /** 画面をさわっただけ（ドラッグではない）なら、操作部を出し入れする */
  private bindTap(): void {
    const el = $('view');
    let x = 0, y = 0, t = 0, wasQuiet = false;
    el.addEventListener('pointerdown', (e) => {
      [x, y, t] = [e.clientX, e.clientY, performance.now()];
      wasQuiet = document.body.classList.contains('quiet');
    });
    el.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - x, e.clientY - y) > 8 || performance.now() - t > 350 || !this.started || this.app.walk) return;
      if (e.pointerType === 'mouse') this.toggle();
      else if (!wasQuiet && this.app.playing) this.lastInput = -1e9;
    });
  }

  private key(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || !this.started || this.app.walk || document.querySelector('dialog[open]')) return;
    const onSeek = document.activeElement === $('seek');
    const turn = 0.06;
    const actions: Record<string, () => void> = {
      ' ': () => this.toggle(),
      ArrowLeft: () => (e.shiftKey ? this.jump(-1) : this.app.seek(this.app.time - 5)),
      ArrowRight: () => (e.shiftKey ? this.jump(1) : this.app.seek(this.app.time + 5)),
      a: () => this.app.view.rotate(-turn, 0),
      d: () => this.app.view.rotate(turn, 0),
      w: () => this.app.view.rotate(0, turn),
      s: () => this.app.view.rotate(0, -turn),
      m: () => this.toggleSound(),
      h: () => void (this.hideAll = !this.hideAll),
    };
    const fn = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!fn) return;
    // ボタンの上でのスペースは、そのボタンを押す操作として扱う
    if (e.key === ' ' && document.activeElement instanceof HTMLButtonElement) return;
    if (onSeek && e.key.startsWith('Arrow') && !e.shiftKey) return;
    e.preventDefault();
    fn();
  }

  progress(done: number, total: number): void {
    if (!this.started && $<HTMLButtonElement>('start').disabled) $('startlabel').textContent = `読み込み中 ${Math.round((done / Math.max(1, total)) * 100)}%`;
  }

  ready(): void {
    $<HTMLButtonElement>('start').disabled = false;
    $('startlabel').textContent = '出発する';
    $('startsound').hidden = false;
    this.tech();
    for (const r of document.querySelectorAll<HTMLInputElement>('#quality input')) r.checked = r.value === this.app.engine.quality.level;
  }

  /** 前に見ていた場所から始めるボタンを出す */
  offerResume(at: number, sound: boolean): void {
    const b = $('resume');
    b.querySelector('small')!.textContent = `${locate(at).chapter.title}  ${formatClock(at)}`;
    b.hidden = false;
    b.addEventListener('click', () => {
      if (sound !== this.sound.enabled) this.toggleSound();
      this.begin(at);
    }, { once: true });
  }

  /** 旅が始まっているか */
  get running(): boolean {
    return this.started;
  }

  /** 端末でどう動いているかを、設定画面の下に書く */
  private tech(): void {
    const { engine, frameMs } = this.app;
    $('tech').textContent = `描画方式: ${engine.backend}、細かさ: ${engine.detail.toFixed(2)}倍${frameMs ? `、再生中の速さ: 毎秒${Math.round(1000 / frameMs)}コマ` : ''}`;
  }

  onQuality(fn: (level: string) => void): void {
    $('quality').addEventListener('change', (e) => fn((e.target as HTMLInputElement).value));
  }

  begin(at?: number): void {
    this.started = true;
    this.app.view.aside = false;
    $('intro').classList.add('gone');
    $('intro').setAttribute('inert', '');
    $('hud').hidden = $('bar').hidden = false;
    this.app.seek(at ?? 0);
    this.lastInput = performance.now();
    this.setPlaying(true);
  }

  private toggle(): void {
    if (this.app.time >= DURATION) this.app.seek(0);
    this.setPlaying(!this.app.playing);
  }

  /** 景色を画像にして、共有の画面（スマートフォン）か、ファイルの保存へ渡す */
  private async photo(): Promise<void> {
    const button = $<HTMLButtonElement>('photo');
    if (button.disabled || this.app.waiting) return;
    button.disabled = true;
    try {
      const blob = await this.app.photo();
      if (!blob) throw new Error('画像を作れませんでした');
      const p = locate(this.app.time);
      const file = new File([blob], `mars-${p.index + 1}-${formatClock(this.app.time).replace(':', '-')}.jpg`, { type: blob.type });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
        this.toast('画像を保存しました');
      }
    } catch (e) {
      // 共有の画面を閉じただけのときは、何も伝えない
      if ((e as Error).name !== 'AbortError') this.toast('画像を保存できませんでした');
    } finally {
      button.disabled = false;
    }
  }

  /** 端末の傾きで見回すかどうかを切り替える */
  private async tilt(): Promise<void> {
    const { tilt } = this.app.view, button = $<HTMLButtonElement>('tilt');
    if (button.disabled) return;
    button.disabled = true;
    if (tilt.on) tilt.stop();
    else if (await tilt.start()) this.toast('端末を動かすと、視点が動きます');
    else this.toast('この端末では、傾きを使えませんでした');
    button.disabled = false;
    button.setAttribute('aria-pressed', String(tilt.on));
  }

  /** 旅を止めて、火星の基地を自分で歩く */
  private async goWalking(site: Walk['site'] = 'stay'): Promise<void> {
    if (this.app.walk || document.body.classList.contains('readying')) return;
    this.setPlaying(false);
    $<HTMLDialogElement>('scenes').close();
    this.stroll ??= new Stroll(this.app, () => this.endWalk(), () => void this.photo());
    $('readying').textContent = site === 'stay' ? '基地を準備しています' : '船内を準備しています';
    document.body.classList.add('readying');
    try {
      await this.stroll.start(site);
      document.body.classList.remove('quiet');
      $('tilt').hidden = !Tilt.available;
      this.awake(true);
      this.sound.wake();
    } catch (e) {
      console.error(e);
      this.toast('歩く場所を用意できませんでした');
    } finally {
      document.body.classList.remove('readying');
    }
  }

  strolling(w: Walk): void {
    this.stroll?.tell(w);
  }

  /** いまの場面から歩ける所 */
  private near: Walk['site'] = 'stay';

  private endWalk(): void {
    this.stroll?.stop();
    this.awake(false);
  }

  private toast(text: string): void {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 2600);
  }

  private toggleSound(): void {
    this.sound.toggle();
    this.refreshButtons();
  }

  setPlaying(on: boolean): void {
    this.app.playing = on;
    this.awake(on);
    if (on) this.sound.wake();
    this.refreshButtons();
  }

  /** 絵つきの場面一覧。絵は初めて開いたときに読み込む */
  private openScenes(): void {
    const list = $('scenelist'), dialog = $<HTMLDialogElement>('scenes');
    if (!list.children.length) list.append(...CHAPTERS.map((c, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), img = document.createElement('img'), name = document.createElement('span'), at = document.createElement('small');
      img.src = `./stills/${i + 1}.jpg`;
      img.alt = '';
      img.width = 960;
      img.height = 540;
      name.textContent = c.title;
      at.textContent = formatClock(c.start);
      b.type = 'button';
      b.append(img, name, at);
      b.addEventListener('click', () => {
        const ended = this.app.time >= DURATION;
        this.app.seek(c.start + 0.01);
        if (ended) this.setPlaying(true);
        dialog.close();
      });
      li.append(b);
      return li;
    }));
    const now = locate(this.app.time).index;
    $('story').querySelector('div')!.replaceChildren(...STORIES[CHAPTERS[now]!.id].map((text) => {
      const el = document.createElement('p');
      el.textContent = text;
      return el;
    }));
    [...list.children].forEach((li, i) => {
      if (i === now) li.firstElementChild!.setAttribute('aria-current', 'true');
      else li.firstElementChild!.removeAttribute('aria-current');
    });
    dialog.showModal();
    list.children[now]?.querySelector('button')?.focus({ preventScroll: true });
  }

  private jump(dir: number): void {
    const p = locate(this.app.time);
    const back = dir < 0 && p.local > 3;
    const i = Math.min(CHAPTERS.length - 1, Math.max(0, p.index + (back ? 0 : dir)));
    this.app.seek(CHAPTERS[i]!.start + 0.01);
  }

  private refreshButtons(): void {
    const { playing } = this.app;
    $('play').innerHTML = playing ? ICON.pause : ICON.play;
    $('play').setAttribute('aria-label', playing ? '一時停止' : '再生');
    $('sound').innerHTML = this.sound.enabled ? ICON.on : ICON.off;
    $('sound').setAttribute('aria-pressed', String(this.sound.enabled));
    $('sound').setAttribute('aria-label', this.sound.enabled ? '音を消す' : '音を出す');
  }

  update(p: TourPoint, day: number, shot: Shot | null, scene: TourScene | null): void {
    if (!this.started) return;
    const { app } = this;
    const ended = app.time >= DURATION;
    if ($('outro').hidden === ended) {
      $('outro').hidden = !ended;
      this.refreshButtons();
      if (ended) this.awake(false);
    }
    const quiet = this.hideAll || ended || (app.playing && performance.now() - this.lastInput > 4200);
    document.body.classList.toggle('quiet', quiet);
    $('recenter').hidden = !app.view.moved;
    $('tilt').hidden = !Tilt.available || app.playing || app.waiting || ended;
    $('photo').hidden = app.playing || app.waiting || ended;
    if (p.chapter.id === 'stay' || p.chapter.id === 'cruise' || p.chapter.id === 'departure') {
      this.near = p.chapter.id;
      const name = { stay: '基地を歩く', cruise: '船内を歩く', departure: '船内を漂う' }[this.near], label = $('visit').querySelector('span')!;
      if (label.textContent !== name) label.textContent = name;
    }
    $('visit').hidden = p.chapter.id !== this.near || app.playing || app.waiting || ended;

    // 場面の始まりに、題と日付を出す
    const show = !app.waiting && !ended && !this.hideAll && p.local > 0.7 && p.local < 4.6 ? p.index : -1;
    if (show !== this.titled) {
      this.titled = show;
      const el = $('title');
      el.classList.toggle('on', show >= 0);
      if (show >= 0) {
        const at = telemetry(day).date;
        el.querySelector('b')!.textContent = p.chapter.title;
        el.querySelector('span')!.textContent = `${at.getUTCFullYear()}年${at.getUTCMonth() + 1}月${at.getUTCDate()}日`;
      }
    }
    // 通信が遅いときは、待っていることを伝える
    if (!app.waiting) this.waitFrom = 0;
    else this.waitFrom ||= performance.now();
    const wait = $('wait');
    const waitText = app.stalled ? '通信が戻るのを待っています' : '場面を準備しています';
    if (wait.textContent !== waitText) wait.textContent = waitText;
    const brief = !this.waitFrom || performance.now() - this.waitFrom < 500;
    if (!brief) {
      // これから始まる場面の絵を、ぼかして敷いておく
      const still = `url("${new URL(`stills/${p.index + 1}.jpg`, document.baseURI).href}")`;
      if (wait.dataset.still !== still) wait.style.setProperty('--still', (wait.dataset.still = still));
    }
    wait.hidden = brief;

    const cap = captionAt(p)?.text ?? '';
    if (cap !== this.caption) {
      this.caption = cap;
      const el = $('caption');
      el.classList.toggle('on', cap !== '');
      if (cap) el.textContent = phrases(cap);
    }
    const note = shot?.note ?? '';
    $('note').hidden = !note || quiet;
    if ($('note').textContent !== note) $('note').textContent = note;
    if (quiet) return;

    const seek = $<HTMLInputElement>('seek');
    if (document.activeElement !== seek || app.playing) seek.value = String(app.time);
    this.segments.forEach((el, i) => {
      const c = CHAPTERS[i]!;
      const f = Math.min(1, Math.max(0, (app.time - c.start) / c.duration));
      el.style.setProperty('--p', `${(f * 100).toFixed(1)}%`);
    });

    const tel = telemetry(day);
    const d = tel.date;
    const n = Math.max(0, Math.floor(day + 1e-6));
    const r = scene?.readout ?? {};
    const rows: [string, string][] = [];
    if (r.altitudeKm !== undefined) rows.push([`${r.altitudeOf}からの高度`, formatKm(r.altitudeKm)]);
    if (r.speedKmS !== undefined) rows.push(['速さ', `秒速 ${r.speedKmS.toFixed(1)} km`]);
    const nearEarth = tel.earthKm < 1e5;
    const nearMars = tel.marsKm < 1e5;
    if (!nearEarth) rows.push(['地球まで', formatKm(tel.earthKm)]);
    if (!nearMars) rows.push(['火星まで', formatKm(tel.marsKm)]);
    rows.push(['地球との通信', nearEarth ? '遅れなし' : `片道 ${formatDelay(tel.lightSeconds)}`]);
    const key = `${n}|${p.chapter.id}|${rows.join()}|${Math.floor(app.time)}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    $('date').textContent = `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
    $('daycount').innerHTML = `${n}<small>日目</small>`;
    $('readout').replaceChildren(...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = v;
      return [dt, dd];
    }));
    $('now').innerHTML = `<b>${p.chapter.title}</b><span>${formatClock(app.time)} / ${formatClock(DURATION)}</span>`;
    seek.setAttribute('aria-valuetext', `${p.chapter.title} ${formatClock(app.time)}`);
  }

  fail(message: string): void {
    showFallback(message);
  }
}

const STILLS = [
  '2035年6月、日本列島の夜明けの上空', '地球出発', '往路の航行。命綱をつけて漂う乗員と天の川', '火星到着。窓の外はマリネリス峡谷',
  'アルカディア平原に着陸', '最後の夕暮れ。火星の夕日は青い', '火星出発', '2038年2月、地球の海へ',
];

/** 3Dを表示できないときは、静止画で旅をたどれるようにする */
export function showFallback(message: string): void {
  const box = $('fallback');
  if (!box.hidden) return;
  box.hidden = false;
  if (message) $('reason').textContent = message;
  $('retry').onclick = () => location.reload();
  $('stills').replaceChildren(...STILLS.map((text, i) => {
    const f = document.createElement('figure'), img = document.createElement('img'), c = document.createElement('figcaption');
    img.src = `./stills/${i + 1}.jpg`;
    img.alt = '';
    img.width = 960;
    img.height = 540;
    c.textContent = text;
    f.append(img, c);
    return f;
  }));
}
