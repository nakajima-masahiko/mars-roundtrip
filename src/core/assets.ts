import * as THREE from 'three/webgpu';
import type { Quality } from './quality';

/** 相対パスで読むので、GitHub Pages のサブフォルダーでもそのまま動く */
const url = (file: string) => new URL(`assets/${file}`, document.baseURI).href;

export type TextureName =
  | 'earth_day' | 'earth_mask' | 'mars_color' | 'mars_relief'
  | 'valles_color' | 'valles_relief' | 'moon' | 'milkyway';

/** 色として扱う（sRGB）素材。それ以外は数値データ */
const COLOR = new Set<TextureName>(['earth_day', 'mars_color', 'valles_color', 'moon', 'milkyway']);
/** 経度方向につながる全球図 */
const GLOBAL = new Set<TextureName>(['earth_day', 'earth_mask', 'mars_color', 'mars_relief', 'moon', 'milkyway']);

export class Assets {
  private textures = new Map<TextureName, Promise<THREE.Texture>>();
  private buffers = new Map<string, Promise<ArrayBuffer>>();
  private loader = new THREE.TextureLoader();
  private started = 0;
  private finished = 0;
  onProgress: (done: number, total: number) => void = () => {};

  constructor(private quality: Quality) {}

  private track<T>(p: Promise<T>): Promise<T> {
    this.started++;
    this.onProgress(this.finished, this.started);
    return p.finally(() => {
      this.finished++;
      this.onProgress(this.finished, this.started);
    });
  }

  texture(name: TextureName): Promise<THREE.Texture> {
    let p = this.textures.get(name);
    if (!p) {
      const file = `${name}${this.quality.smallTextures ? '_s' : ''}.jpg`;
      p = this.track(this.loader.loadAsync(url(file))).then((t) => {
        t.colorSpace = COLOR.has(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = GLOBAL.has(name) ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        t.anisotropy = this.quality.anisotropy;
        t.needsUpdate = true;
        return t;
      });
      // 失敗した読み込みは、次の要求でやり直せるように捨てる
      p.catch(() => this.textures.delete(name));
      this.textures.set(name, p);
    }
    return p;
  }

  buffer(file: string): Promise<ArrayBuffer> {
    let p = this.buffers.get(file);
    if (!p) {
      p = this.track(
        fetch(url(file)).then((r) => {
          if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
          return r.arrayBuffer();
        }),
      );
      p.catch(() => this.buffers.delete(file));
      this.buffers.set(file, p);
    }
    return p;
  }
}
