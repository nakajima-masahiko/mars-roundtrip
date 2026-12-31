import * as THREE from 'three/webgpu';

const W = 1024, H = 160;
const DIRS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];

/** 探査車の運転席の計器。速さ、向き、基地までの道のりを映す */
export class Dash {
  readonly mesh: THREE.Mesh;
  private readonly g: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private shown = '';

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.g = c.getContext('2d')!;
    this.map = new THREE.CanvasTexture(c);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.36 * (H / W)), new THREE.MeshBasicNodeMaterial({ map: this.map }));
    this.mesh.position.set(0, 1.93, 2.42);
    this.mesh.lookAt(0.12, 2.55, 1.5);
    this.mesh.visible = false;
  }

  /** speed は m/s、yaw は 0 で北、正で左、away は基地の中心までの距離（m） */
  show(speed: number, yaw: number, away: number): void {
    const turn = Math.round((-yaw / (Math.PI * 2)) * 8), dir = DIRS[((turn % 8) + 8) % 8]!;
    const cells = [[String(Math.round(Math.abs(speed) * 3.6)), 'km/h'], [dir, '向き'], [String(Math.round(away / 5) * 5), 'm 基地まで']] as const;
    const key = cells.join();
    if (key === this.shown) return;
    this.shown = key;
    const { g } = this;
    g.fillStyle = '#0a0d10';
    g.fillRect(0, 0, W, H);
    cells.forEach(([value, unit], i) => {
      const x = (i + 0.5) * (W / 3);
      g.fillStyle = '#141a1f';
      g.fillRect(x - W / 6 + 10, 10, W / 3 - 20, H - 20);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#e9b48a';
      g.font = '600 78px system-ui, sans-serif';
      g.fillText(value, x, 62);
      g.fillStyle = '#93a0a8';
      g.font = '500 32px system-ui, sans-serif';
      g.fillText(unit, x, 124);
    });
    this.map.needsUpdate = true;
  }
}
