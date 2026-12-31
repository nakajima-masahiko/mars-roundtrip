import * as THREE from 'three/webgpu';
import type { Shot } from '../scenes/types';
import { clamp, lerp } from './math';
import { Tilt } from './tilt';

/** 自動カメラに、利用者の視点操作を重ねる */
export class ViewControl {
  private yaw = 0;
  private pitch = 0;
  private zoom = 1;
  private idle = 1e9;
  private cut = -1;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  /** 開始前の画面で、題字の場所を空けるために絵をずらす */
  aside = false;
  private shift = 0;
  /** 端末の傾き */
  readonly tilt = new Tilt();
  onGrab: () => void = () => {};
  /** 自分で歩くあいだ、視点の操作を代わりに受け取る */
  steer: ((yaw: number, pitch: number) => void) | null = null;

  constructor(el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { el.setPointerCapture(e.pointerId); } catch { /* 合成イベントでは捕捉できない */ }
      this.pinch = 0;
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 1) {
        this.rotate(-dx * 0.005, dy * 0.005);
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch > 0) this.scale(this.pinch / d);
        this.pinch = d;
      }
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.scale(Math.exp(clamp(e.deltaY, -120, 120) * 0.0012));
    }, { passive: false });
  }

  rotate(yaw: number, pitch: number): void {
    if (this.steer) return this.steer(-yaw, pitch);
    this.yaw += yaw;
    this.pitch += pitch;
    this.touch();
  }

  scale(k: number): void {
    this.zoom = clamp(this.zoom * k, 0.35, 3);
    this.touch();
  }

  private touch(): void {
    this.idle = 0;
    this.onGrab();
  }

  reset(): void {
    this.yaw = this.pitch = 0;
    this.zoom = 1;
  }

  /** 視点が変わったかどうかを見分けるための文字列 */
  get stamp(): string {
    return `${this.shift.toFixed(4)},${this.yaw.toFixed(4)},${this.pitch.toFixed(4)},${this.zoom.toFixed(4)},${this.tilt.yaw.toFixed(3)},${this.tilt.pitch.toFixed(3)}`;
  }

  get moved(): boolean {
    return Math.abs(this.yaw) + Math.abs(this.pitch) + Math.abs(this.zoom - 1) > 0.02;
  }

  apply(shot: Shot, camera: THREE.PerspectiveCamera, dt: number, playing: boolean, aspect: number): void {
    if (shot.cut !== this.cut) {
      this.cut = shot.cut;
      if (this.pointers.size === 0) this.reset();
    }
    this.idle += dt;
    // 再生中は、手を離して数秒たつと元の構図へ戻る
    if (playing && this.pointers.size === 0 && this.idle > 5) {
      const k = Math.exp(-dt * 1.2);
      this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)) * k;
      this.pitch *= k;
      this.zoom = lerp(1, this.zoom, k);
    }

    // 縦長の画面では、左右が切れないように画角を広げる
    const wide = 1.5;
    let fov = shot.fov;
    let back = 1;
    if (aspect < wide && shot.dolly) back = Math.max(1, (wide / aspect) * shot.dolly);
    else if (aspect < wide) {
      const h = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * lerp(aspect, wide, shot.breadth ?? (shot.floor ? 0.4 : 0.55));
      fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / aspect));
    }

    const aim = shot.target.clone();
    if (shot.narrow) aim.lerp(shot.narrow, clamp((wide - aspect) / (wide - 0.5), 0, 1));
    const offset = camera.position.copy(shot.position).sub(aim);
    const up = shot.up;
    const basisY = up.clone().normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(basisY, new THREE.Vector3(0, 1, 0));
    const s = new THREE.Spherical().setFromVector3(offset.applyQuaternion(q));
    const base = Math.PI / 2 - s.phi;
    // 見回す場面では、指でつかんだ景色が指についてくるように、向きを逆にする
    const hand = shot.control === 'look' ? -1 : 1;
    const [lo, hi] = [shot.pitch[0] - base, shot.pitch[1] - base];
    this.pitch = hand * clamp(hand * this.pitch, lo, hi);
    this.tilt.update(dt);
    const lean = shot.control === 'look' ? 1 : 0.7;
    const turn = hand * this.yaw + lean * this.tilt.yaw;
    const rise = clamp(hand * this.pitch - lean * this.tilt.pitch, lo, hi);
    const target = aim;
    if (shot.control === 'orbit') {
      s.theta += turn;
      s.phi = clamp(s.phi - rise, 0.02, Math.PI - 0.02);
      s.radius *= this.zoom * back;
      camera.position.setFromSpherical(s).applyQuaternion(q.invert()).add(target);
      if (shot.floor) {
        const f = shot.floor(camera.position.x, camera.position.z);
        if (camera.position.y < f) camera.position.y = f;
      }
    } else {
      s.theta += turn;
      s.phi = clamp(s.phi - rise, 0.02, Math.PI - 0.02);
      const dir = new THREE.Vector3().setFromSpherical(s).applyQuaternion(q.invert());
      camera.position.copy(shot.position);
      target.copy(shot.position).sub(dir);
      fov *= clamp(this.zoom, 0.4, 1.5);
    }
    camera.up.copy(up);
    camera.lookAt(target);
    camera.fov = Math.min(110, fov);
    camera.aspect = aspect;
    this.shift += ((this.aside ? 1 : 0) - this.shift) * (dt > 0 && !this.aside ? 1 - Math.exp(-dt * 1.6) : 1);
    if (this.shift > 0.002) {
      const [x, y] = aspect > 1.1 ? [-0.17, 0] : [0, 0.215];
      const w = aspect * 1000;
      camera.setViewOffset(w, 1000, x * w * this.shift, y * 1000 * this.shift, w, 1000);
    } else if (camera.view) camera.clearViewOffset();
    camera.near = shot.near;
    camera.far = shot.far;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}
