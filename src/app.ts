import type { Assets } from './core/assets';
import type { Engine } from './core/engine';
import { backoff } from './core/retry';
import { DURATION, locate, missionDay, type SceneId, type TourPoint } from './core/tour';
import type { ViewControl } from './core/view';
import type { Walk } from './core/walk';
import type { StayScene } from './scenes/stay';
import type { CruiseScene } from './scenes/cruise';
import type { DepartureScene } from './scenes/departure';
import type { SceneContext, Shot, TourScene } from './scenes/types';

type Factory = () => Promise<TourScene>;

/** 再生位置から場面を選び、描画する。状態は time だけ */
export class App {
  time = 0;
  playing = false;
  speed = 1;
  /** 場面の読み込みを待っている間は true */
  waiting = false;
  /** 火星の基地を自分で歩いているとき。旅の時刻は止まる */
  walk: Walk | null = null;
  onFrame: (p: TourPoint, day: number, shot: Shot | null, scene: TourScene | null) => void = () => {};
  onWalk: (w: Walk) => void = () => {};
  /** 場面を用意できなかったとき。needed は、いま見ている場面かどうか */
  onError: (e: unknown, failures: number, needed: boolean) => void = () => {};
  /** 用意できなかった場面の、続けて失敗した回数と、次に試す時刻 */
  private troubles = new Map<SceneId, { count: number; until: number }>();
  private scenes = new Map<SceneId, { promise: Promise<TourScene>; ready?: TourScene }>();
  /** 再生中のフレーム時間の平均（ミリ秒） */
  frameMs = 0;
  private last = 0;
  private clock = 0;
  private manual = false;
  private drawn = '';
  private still = 0;
  private lastShot: Shot | null = null;

  constructor(
    readonly engine: Engine,
    readonly assets: Assets,
    readonly view: ViewControl,
    private readonly ctx: SceneContext,
    private readonly factories: Record<SceneId, (ctx: SceneContext) => Factory>,
  ) {}

  prepare(id: SceneId): Promise<TourScene> {
    let e = this.scenes.get(id);
    if (!e) {
      const entry: { promise: Promise<TourScene>; ready?: TourScene } = {
        promise: this.factories[id](this.ctx)().then(async (s) => {
          s.update(0, 0);
          s.beforeRender(this.engine.camera);
          for (const v of s.views) await this.engine.compile(v);
          entry.ready = s;
          this.troubles.delete(id);
          return s;
        }),
      };
      entry.promise.catch((err) => {
        this.scenes.delete(id);
        const count = (this.troubles.get(id)?.count ?? 0) + 1;
        this.troubles.set(id, { count, until: performance.now() + backoff(count) });
        this.onError(err, count, id === this.sceneId);
      });
      e = entry;
      this.scenes.set(id, e);
    }
    return e.promise;
  }

  /** いま見ている場面が読み込めず、やり直しを待っているか */
  get stalled(): boolean {
    return this.waiting && this.troubles.has(this.sceneId);
  }

  /** 通信が戻ったら、待たずにすぐ試す */
  hurry(): void {
    for (const t of this.troubles.values()) t.until = 0;
  }

  private canTry(id: SceneId): boolean {
    return performance.now() >= (this.troubles.get(id)?.until ?? 0);
  }

  get sceneId(): SceneId {
    return locate(this.time).chapter.id;
  }

  seek(t: number): void {
    this.time = Math.min(DURATION, Math.max(0, t));
  }

  resize(): void {
    this.engine.resize(innerWidth, innerHeight);
  }

  /** manual にすると自動では描かず、renderAt と capture のときだけ描く */
  start(manual = false): void {
    this.resize();
    this.manual = manual;
    if (manual) return;
    addEventListener('resize', () => this.resize());
    this.last = performance.now();
    this.engine.renderer.setAnimationLoop((now: number) => this.tick(now));
  }

  private tick(now: number): void {
    const ms = now - this.last;
    this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    this.clock += dt;
    if (this.walk) {
      this.drawn = '';
      if (!document.hidden && this.engine.adapt(ms)) this.resize();
      this.walk.step(dt);
      return this.draw(dt);
    }
    // 止めている間は同じ絵なので、描き直さずに電池を節約する
    const key = `${this.time}|${this.view.stamp}|${innerWidth}x${innerHeight}|${this.waiting}`;
    this.still = this.playing || this.waiting || key !== this.drawn ? 0 : this.still + 1;
    this.drawn = key;
    if (this.still > 6) return this.idleFrame();
    if (!document.hidden && this.engine.adapt(ms)) this.resize();
    if (this.playing && !this.waiting && ms < 400) this.frameMs += (ms - this.frameMs) * (this.frameMs ? 0.03 : 1);
    if (this.playing && !this.waiting) this.seek(this.time + dt * this.speed);
    if (this.time >= DURATION) this.playing = false;
    this.draw(dt);
  }

  /** 絵は変えずに、操作部の表示だけを更新する */
  private idleFrame(): void {
    const p = locate(this.time);
    const id = p.chapter.id;
    this.onFrame(p, missionDay(p), this.lastShot, this.scenes.get(id)?.ready ?? null);
    if (this.scenes.get(id)?.ready) this.prepareNext(p);
  }

  private prepareNext(p: TourPoint): void {
    const next = locate(p.chapter.start + p.chapter.duration + 0.01).chapter.id;
    if (!this.scenes.has(next) && this.canTry(next) && (p.local > 2 || !this.playing)) void this.prepare(next).catch(() => {});
  }

  /** 歩く人の目から見た基地を描く */
  private stroll(w: Walk, dt: number): void {
    const scene = this.scenes.get(w.site === 'eva' ? 'cruise' : w.site)?.ready as StayScene | CruiseScene | DepartureScene | undefined;
    if (!scene) return;
    const { camera } = this.engine;
    w.lean = this.view.tilt.yaw;
    const shot = scene.roam(w);
    this.view.apply(shot, camera, dt, false, innerWidth / innerHeight);
    scene.beforeRender(camera);
    this.engine.render(scene.active, shot, this.clock);
    this.onWalk(w);
  }

  draw(dt: number): void {
    if (this.walk) this.stroll(this.walk, dt);
    else this.play(dt);
  }

  private play(dt: number): void {
    const p = locate(this.time);
    const day = missionDay(p);
    const entry = this.scenes.get(p.chapter.id);
    const scene = entry?.ready ?? null;
    if (!entry && this.canTry(p.chapter.id)) void this.prepare(p.chapter.id).catch(() => {});
    this.waiting = !scene;
    let shot: Shot | null = null;
    if (scene) {
      shot = scene.update(p.local, day);
      this.view.apply(shot, this.engine.camera, dt, this.playing, innerWidth / innerHeight);
      if (shot.shake > 0 && !this.ctx.reducedMotion && this.playing) {
        const c = this.clock * 34;
        this.engine.camera.position.x += Math.sin(c * 1.3) * Math.sin(c * 0.71) * shot.shake;
        this.engine.camera.position.y += Math.sin(c * 1.7 + 2) * Math.sin(c * 0.53) * shot.shake;
        this.engine.camera.updateMatrixWorld();
      }
      scene.beforeRender(this.engine.camera);
      this.engine.render(scene.active, shot, this.clock);
      // 次の場面を先に用意する
      if (this.manual) return this.onFrame(p, day, shot, scene);
      this.prepareNext(p);
    }
    this.lastShot = shot;
    this.onFrame(p, day, shot, scene);
  }

  /** 自動テストと撮影用: 指定時刻の画面を確実に描く */
  async renderAt(t: number): Promise<void> {
    this.playing = false;
    this.seek(t);
    await this.prepare(locate(this.time).chapter.id);
    this.view.reset();
    // 光の値は、画面の更新が1回進むごとに1度だけ反映される。待たずに続けて撮ると、前の時刻の光が残る
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
  }

  /** いまの景色を、操作部や字幕の入らない写真にする */
  photo(): Promise<Blob | null> {
    this.engine.sharpen(innerWidth, innerHeight);
    this.draw(0);
    // 画素は、描いたのと同じ処理の中で受け取る必要がある
    const blob = new Promise<Blob | null>((done) => this.engine.renderer.domElement.toBlob(done, 'image/jpeg', 0.93));
    this.resize();
    this.draw(0);
    return blob;
  }

  /** いまの画面を画像にする（描画と同じ処理の中で読み出す） */
  capture(): Promise<string> {
    this.draw(0);
    return this.engine.capture();
  }
}
