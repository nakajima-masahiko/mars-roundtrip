import * as THREE from 'three/webgpu';
import { Fn, float, hash, mix, pass, renderOutput, screenCoordinate, screenUV, uniform, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { Shot } from '../scenes/types';
import { Pacer } from './pacer';
import type { Quality } from './quality';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 描画装置と仕上げ（光のにじみ、色調、周辺減光） */
export class Engine {
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.5, 1e6);
  private pipeline!: THREE.RenderPipeline;
  private scenePass: any;
  private bloomNode: any;
  private readonly exposure = uniform(1);
  private readonly fade = uniform(0);
  private readonly grain = uniform(0);
  private ratio = 1;
  private readonly pacer = new Pacer();
  private settle = 0;
  /** 撮影用。画面の代わりにここへ描く（画面への WebGPU 表示ができない検証環境のため） */
  private offscreen: THREE.RenderTarget | null = null;

  private constructor(readonly renderer: THREE.WebGPURenderer, readonly quality: Quality) {}

  static async create(canvas: HTMLCanvasElement, quality: Quality, forceWebGL: boolean): Promise<Engine> {
    const renderer = new THREE.WebGPURenderer({
      canvas, antialias: false, alpha: false, forceWebGL, powerPreference: 'high-performance',
    });
    await renderer.init();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.setClearColor(0x000000, 1);
    const e = new Engine(renderer, quality);
    e.build();
    return e;
  }

  get backend(): 'WebGPU' | 'WebGL 2' {
    return (this.renderer.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  private build(): void {
    const p = pass(new THREE.Scene(), this.camera, { samples: this.quality.samples, type: THREE.HalfFloatType } as any);
    this.scenePass = p;
    const src: any = p.getTextureNode();
    this.bloomNode = bloom(src, 0.5, 0.65, 1.0);
    const out = Fn(() => {
      const uv = screenUV;
      const c = src.rgb.add(this.quality.bloom ? this.bloomNode.rgb : vec3(0)).toVar();
      const d = uv.sub(0.5);
      const vig = float(1).sub(d.dot(d).mul(0.75));
      c.mulAssign(this.exposure.mul(vig));
      const mapped: any = (renderOutput(vec4(c, 1), THREE.AgXToneMapping, THREE.SRGBColorSpace) as any).rgb.toVar();
      // AgX は眠い調子になりやすいので、わずかに締めて彩度を足す
      const l = mapped.dot(vec3(0.3, 0.59, 0.11));
      mapped.assign(mix(vec3(l), mapped, 1.14));
      mapped.assign(mix(mapped, mapped.mul(mapped).mul(vec3(3).sub(mapped.mul(2))), 0.38));
      const n = (hash(screenCoordinate.x.add(screenCoordinate.y.mul(4096)).add(this.grain)) as any).sub(0.5);
      mapped.addAssign(n.mul(0.014));
      return vec4(mapped.mul(float(1).sub(this.fade)), 1);
    });
    this.pipeline = new THREE.RenderPipeline(this.renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = out();
  }

  resize(width: number, height: number): void {
    const max = Math.min(devicePixelRatio || 1, this.quality.maxPixelRatio);
    if (this.settle === 0) this.ratio = this.quality.startPixelRatio;
    this.ratio = Math.min(this.ratio, max);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
  }

  /** 写真用に、端末の画素どおりの細かさにする。描き終えたら resize で戻す */
  sharpen(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.max(this.ratio, Math.min(3, devicePixelRatio || 1)));
    this.renderer.setSize(width, height, false);
  }

  /** いまの画素の倍率 */
  get detail(): number {
    return this.ratio;
  }

  /** 実測のフレーム時間に合わせて解像度を調整する。変えたら true */
  adapt(ms: number): boolean {
    this.settle++;
    if (this.settle < 40 || ms > 400) return false;
    const max = Math.min(devicePixelRatio || 1, this.quality.maxPixelRatio);
    const next = this.pacer.push(ms, this.ratio, max);
    if (Math.abs(next - this.ratio) < 0.01) return false;
    this.ratio = next;
    return true;
  }

  /**
   * 場面のシェーダーと素材を先に用意する。本番と同じ描画先を使い、いまは隠れている物も含めるので、
   * カットが変わった瞬間に引っかからない。
   */
  async compile(scene: THREE.Scene): Promise<void> {
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible && !(o as THREE.Light).isLight) hidden.push(o);
      if (o.frustumCulled) culled.push(o);
    });
    hidden.forEach((o) => (o.visible = true));
    culled.forEach((o) => (o.frustumCulled = false));
    const before = this.scenePass.scene;
    this.scenePass.scene = scene;
    // 対象の一覧はこの呼び出しの中で作られるので、待つ前に元へ戻してよい
    const done: Promise<void> = this.scenePass.compileAsync(this.renderer);
    this.scenePass.scene = before;
    hidden.forEach((o) => (o.visible = false));
    culled.forEach((o) => (o.frustumCulled = true));
    await done;
  }

  render(scene: THREE.Scene, shot: Shot, time: number): void {
    this.scenePass.scene = scene;
    this.exposure.value = shot.exposure;
    this.fade.value = shot.fade;
    this.bloomNode.strength.value = shot.bloom;
    this.grain.value = Math.floor(time * 24) % 997;
    if (this.offscreen) this.renderer.setRenderTarget(this.offscreen);
    this.pipeline.render();
  }

  useOffscreen(): void {
    this.offscreen = new THREE.RenderTarget(innerWidth, innerHeight, { type: THREE.UnsignedByteType });
  }

  async capture(): Promise<string> {
    const canvas = document.createElement('canvas');
    if (!this.offscreen) return this.renderer.domElement.toDataURL('image/png');
    const { width, height } = this.offscreen;
    const px = await this.renderer.readRenderTargetPixelsAsync(this.offscreen, 0, 0, width, height) as Uint8Array;
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d')!;
    const img = g.createImageData(width, height);
    const flip = this.backend === 'WebGL 2';
    // WebGPU の読み出しは1行が256バイトの倍数にそろえられる
    const stride = px.length > width * height * 4 ? Math.ceil((width * 4) / 256) * 256 : width * 4;
    for (let y = 0; y < height; y++) img.data.set(px.subarray(y * stride, y * stride + width * 4), (flip ? height - 1 - y : y) * width * 4);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    g.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  }
}
