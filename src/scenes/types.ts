import * as THREE from 'three/webgpu';
import type { Assets } from '../core/assets';
import type { Quality } from '../core/quality';

/** 1フレームのカメラと画づくり */
export interface Shot {
  position: THREE.Vector3;
  target: THREE.Vector3;
  up: THREE.Vector3;
  fov: number;
  near: number;
  far: number;
  exposure: number;
  bloom: number;
  /** 0で通常、1で黒 */
  fade: number;
  /** カットの番号。変わったら利用者の視点操作を戻す */
  cut: number;
  /** orbit: 注視点のまわりを回る / look: その場で見回す */
  control: 'orbit' | 'look';
  /** 縦長の画面で、画角を広げる代わりに後ろへ下がって全体を入れる */
  dolly?: number;
  /** 縦長の画面で、狙いをこの点のほうへ寄せる */
  narrow?: THREE.Vector3;
  /** 縦長の画面で、横の範囲をどれだけ残すか（0〜1）。省くと場所に応じた標準の値 */
  breadth?: number;
  /** 見回せる上下の範囲（ラジアン） */
  pitch: [number, number];
  /** カメラの揺れの大きさ（m、場面の単位） */
  shake: number;
  /** 画面に出す補足（例: 大きさは強調表示） */
  note?: string;
  /** 地表や海面より下へ行かないための高さ */
  floor?: (x: number, z: number) => number;
}

export interface SceneContext {
  renderer: THREE.WebGPURenderer;
  assets: Assets;
  quality: Quality;
  reducedMotion: boolean;
}

export interface Readout {
  /** 惑星上空での高度（km） */
  altitudeKm?: number;
  altitudeOf?: '地球' | '火星';
  speedKmS?: number;
}

export abstract class TourScene {
  readonly scene = new THREE.Scene();
  readout: Readout = {};
  protected readonly shot: Shot = {
    position: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0),
    fov: 45, near: 0.5, far: 1e6, exposure: 1, bloom: 0.5, fade: 0, cut: 0,
    control: 'orbit', pitch: [-1.2, 1.2], shake: 0,
  };

  constructor(protected readonly ctx: SceneContext) {}

  /** この場面が使うすべての 3D シーン。先に用意しておくために使う */
  get views(): THREE.Scene[] {
    return [this.scene];
  }

  /** いま描く 3D シーン */
  get active(): THREE.Scene {
    return this.scene;
  }

  abstract load(): Promise<void>;
  /** t は場面内の秒、day は経過日数。前のフレームの状態を使わないこと */
  abstract update(t: number, day: number): Shot;
  /** カメラが決まった後、描画の直前に呼ばれる */
  beforeRender(_camera: THREE.PerspectiveCamera): void {}
}
