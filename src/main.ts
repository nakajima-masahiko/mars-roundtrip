import { App } from './app';
import { Assets } from './core/assets';
import { Engine } from './core/engine';
import { pickQuality } from './core/quality';
import { retry } from './core/retry';
import { Sound } from './core/sound';
import { DURATION, type SceneId } from './core/tour';
import { ViewControl } from './core/view';
import type { SceneContext, TourScene } from './scenes/types';
import { showFallback, UI } from './ui/ui';

type SceneClass = new (c: SceneContext) => TourScene;

/** 場面のコードは必要になったときに読み込む */
const lazy = (get: () => Promise<SceneClass>) => (ctx: SceneContext) => async () => {
  const S = await retry(get).catch((e: unknown) => { throw new CodeMissing(String(e)); });
  const s = new S(ctx);
  await s.load();
  return s;
};
/** 場面のコードが手に入らない。新しい版が公開されて、古いファイルが消えたときに起きる */
class CodeMissing extends Error {}

/** 歩くあいだの音に使う、もとの場面の時刻と長さ */
const CALM = { stay: [285, 44], cruise: [131, 13], departure: [83, 6], eva: [158, 11] } as const;
/** 開始前の画面の背景に使う時刻 */
const INTRO_TIME = 50;

const CODE: Record<SceneId, () => Promise<SceneClass>> = {
  orbit: () => import('./scenes/orbit').then((m) => m.OrbitScene),
  departure: () => import('./scenes/departure').then((m) => m.DepartureScene),
  cruise: () => import('./scenes/cruise').then((m) => m.CruiseScene),
  arrival: () => import('./scenes/arrival').then((m) => m.ArrivalScene),
  landing: () => import('./scenes/landing').then((m) => m.LandingScene),
  stay: () => import('./scenes/stay').then((m) => m.StayScene),
  ascent: () => import('./scenes/ascent').then((m) => m.AscentScene),
  return: () => import('./scenes/return').then((m) => m.ReturnScene),
};
const FACTORIES = Object.fromEntries(Object.entries(CODE).map(([id, get]) => [id, lazy(get)])) as Record<SceneId, ReturnType<typeof lazy>>;

/**
 * 旅の残りを先に手元へ届ける。コードは全部で約0.3 MBと小さいので、最初にまとめて読む。
 * こうしておくと、見ている途中で新しい版が公開されても、電波が途切れても、最後まで見られる
 */
async function stock(assets: Assets): Promise<void> {
  await Promise.all(Object.values(CODE).map((get) => retry(get)));
  await assets.stock();
}

const memory = {
  get(k: string): string | null {
    try { return localStorage.getItem(`mars-${k}`); } catch { return null; }
  },
  set(k: string, v: string | null): void {
    try {
      if (v === null) localStorage.removeItem(`mars-${k}`);
      else localStorage.setItem(`mars-${k}`, v);
    } catch { /* 保存できない環境では何もしない */ }
  },
};

async function boot(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const shot = q.has('shot');
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const quality = pickQuality(q.get('quality') ?? memory.get('quality'));
  const useWebGL = q.get('renderer') === 'webgl' || memory.get('renderer') === 'webgl';
  let engine: Engine;
  try {
    engine = await Engine.create(canvas, quality, useWebGL);
  } catch (e) {
    console.error(e);
    showFallback('この端末では3Dを表示できませんでした。');
    return;
  }
  if (shot && engine.backend === 'WebGPU') engine.useOffscreen();

  const assets = new Assets(quality);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const app = new App(engine, assets, new ViewControl(canvas), { renderer: engine.renderer, assets, quality, reducedMotion }, FACTORIES);
  const sound = new Sound();
  // 再生中は、端末の画面が暗くならないようにする
  let lock: { released: boolean; release(): Promise<void> } | null = null;
  const awake = (on: boolean) => {
    const api = (navigator as { wakeLock?: { request(t: 'screen'): Promise<NonNullable<typeof lock>> } }).wakeLock;
    if (!on) {
      void lock?.release().catch(() => {});
      lock = null;
    } else if (api && (!lock || lock.released)) api.request('screen').then((l) => {
      if (app.playing) lock = l;
      else void l.release();
    }, () => {});
  };
  const ui = new UI(app, sound, awake);
  app.onError = (e, failures, needed) => {
    console.warn('場面を用意できませんでした', e);
    // 先読みの失敗は、いまの場面に影響しない。間をあけて、やり直す
    if (!needed) return;
    // 古い版を開いていたときは、新しい版で同じ所から続ける。くり返さないよう、間をあける
    const last = Number(memory.get('renewed') ?? 0);
    if (e instanceof CodeMissing && navigator.onLine && !shot && Date.now() - last > 60_000) {
      memory.set('renewed', String(Date.now()));
      if (ui.running) memory.set('resume', String(app.time));
      if (memory.get('renewed')) return location.reload();
    }
    if (failures >= 6) ui.fail('データを読み込めませんでした。通信の状態を確かめて、もう一度お試しください。');
  };
  addEventListener('online', () => app.hurry());
  assets.onProgress = (d, t) => ui.progress(d, t);
  app.onFrame = (p, day, s, scene) => {
    ui.update(p, day, s, scene);
    sound.update(app.time, app.playing && !app.waiting);
    if (ui.running && Math.abs(app.time - kept) > 5) keep();
  };
  // 歩くあいだは、その場面の音をくり返す
  app.onWalk = (w) => {
    w.onStep = (force) => sound.foot(force);
    const [from, span] = CALM[w.site];
    sound.update(from + (w.clock % span), true);
    sound.motor(w.seat ? Math.abs(w[w.craft].speed) / (w.craft === 'drone' ? 17 : 9) : null, w.craft === 'drone' ? 128 : 52);
    ui.strolling(w);
  };
  // 見ていた場所を覚えておき、次に開いたときに続きから見られるようにする
  let kept = 0;
  const keep = () => {
    if (!ui.running) return;
    kept = app.time;
    const worth = kept > 20 && kept < DURATION - 15;
    memory.set('at', worth ? kept.toFixed(1) : null);
    memory.set('sound', sound.enabled ? '1' : null);
  };
  addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', () => document.hidden && keep());
  ui.onQuality((level) => {
    memory.set('quality', level);
    memory.set('resume', String(app.time));
    location.reload();
  });
  // WebGPU の装置が失われたら、WebGL 2 で同じ場所から描き直す
  engine.renderer.onDeviceLost = (info) => {
    console.error('描画装置が停止しました', info);
    memory.set('resume', String(app.time));
    if (engine.backend === 'WebGPU') {
      memory.set('renderer', 'webgl');
      location.reload();
    } else {
      ui.fail('描画が止まりました。もう一度試すか、画質を下げてください。');
    }
  };
  Object.assign(window, { __app: app, __sound: sound });

  const resume = Number(memory.get('resume') ?? q.get('t') ?? NaN);
  memory.set('resume', null);
  if (Number.isFinite(resume)) app.seek(resume);
  else {
    app.time = shot ? 0 : INTRO_TIME;
    app.view.aside = !shot;
  }
  app.start(shot);
  if (shot) return;
  // 最初の場面が届かないときは、描画の繰り返しの中でやり直しているので、届くまで待つ
  for (;;) {
    try {
      await app.prepare(app.sceneId);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  ui.ready();
  retry(() => stock(assets), [10_000, 30_000, 60_000]).then(() => { document.documentElement.dataset.stocked = ''; }, (e) => console.warn('先読みを中断しました', e));
  const at = Number(memory.get('at') ?? NaN);
  if (at > 20 && at < DURATION - 15) ui.offerResume(at, memory.get('sound') === '1');
  if (Number.isFinite(resume)) ui.begin(resume);
}

void boot();
