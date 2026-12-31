import * as THREE from 'three/webgpu';
import { label } from './surfaces';

/** 常にカメラを向き、画面上で同じ大きさに見える文字 */
export class Tag {
  readonly sprite: THREE.Sprite;
  private readonly aspect: number;

  constructor(text: string, private height = 0.03, color = '#f4efe9', place: 'above' | 'below' | 'left' | 'right' = 'above') {
    const w = Math.max(256, text.length * 74 + 40);
    this.aspect = w / 96;
    const mat = new THREE.SpriteNodeMaterial({ map: label(text, { w, h: 96, color, font: '500 60px "Hiragino Sans","Noto Sans JP","Noto Sans CJK JP",sans-serif' }), transparent: true, depthTest: false, depthWrite: false });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.renderOrder = 20;
    // 文字の板には左右に余白があるので、その分を詰める
    const side = ((w - text.length * 60) / 2 - 20) / w;
    const [x, y] = { above: [0.5, -0.35], below: [0.5, 1.4], left: [1 - side, 0.42], right: [side, 0.42] }[place] as [number, number];
    this.sprite.center.set(x, y);
  }

  set opacity(v: number) {
    this.sprite.material.opacity = v;
    this.sprite.visible = v > 0.01;
  }

  update(camera: THREE.PerspectiveCamera): void {
    const d = this.sprite.position.distanceTo(camera.position);
    // 縦長の画面でも読める大きさを保つ
    const k = this.height * Math.max(1, 0.42 / Math.min(1, camera.aspect));
    const h = 2 * d * Math.tan((camera.fov * Math.PI) / 360) * k;
    this.sprite.scale.set(h * this.aspect, h, 1);
  }
}
