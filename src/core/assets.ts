import * as THREE from 'three/webgpu';
import type { Quality } from './quality';
import { retry } from './retry';

/** 相対パスで読むので、GitHub Pages のサブフォルダーでもそのまま動く */
const url = (file: string) => new URL(`assets/${file}`, document.baseURI).href;

export type TextureName =
  | 'earth_day' | 'earth_mask' | 'mars_color' | 'mars_relief'
  | 'valles_color' | 'valles_relief' | 'moon' | 'milkyway';

/** 色として扱う（sRGB）素材。それ以外は数値データ */
const COLOR = new Set<TextureName>(['earth_day', 'mars_color', 'valles_color', 'moon', 'milkyway']);
/** 経度方向につながる全球図 */
const GLOBAL = new Set<TextureName>(['earth_day', 'earth_mask', 'mars_color', 'mars_relief', 'moon', 'milkyway']);

/** 旅で使う順に並べた素材 */
const TEXTURES: readonly TextureName[] = ['earth_day', 'earth_mask', 'milkyway', 'moon', 'mars_color', 'mars_relief', 'valles_color', 'valles_relief'];
const BUFFERS = ['stars.bin', 'valles_height.bin', 'base_height.bin'] as const;

export class Assets {
  /** 届いたが、まだ使っていない中身 */
  private files = new Map<string, Promise<Blob>>();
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

  private file(name: string): Promise<Blob> {
    let p = this.files.get(name);
    if (!p) {
      p = retry(async () => {
        const r = await fetch(url(name));
        if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
        return r.blob();
      });
      // 失敗した読み込みは、次の要求でやり直せるように捨てる
      p.catch(() => this.files.delete(name));
      this.files.set(name, p);
    }
    return p;
  }

  private image(name: TextureName): string {
    return `${name}${this.quality.smallTextures ? '_s' : ''}.jpg`;
  }

  private async decode(file: string): Promise<THREE.Texture> {
    const src = URL.createObjectURL(await this.file(file));
    try {
      return await this.loader.loadAsync(src);
    } finally {
      URL.revokeObjectURL(src);
      this.files.delete(file);
    }
  }

  /** この先の場面の素材を手元へ届けておく。あとで電波が途切れても、旅を続けられる */
  async stock(): Promise<void> {
    for (const n of TEXTURES) if (!this.textures.has(n)) await this.file(this.image(n));
    for (const n of BUFFERS) if (!this.buffers.has(n)) await this.file(n);
  }

  texture(name: TextureName): Promise<THREE.Texture> {
    let p = this.textures.get(name);
    if (!p) {
      p = this.track(this.decode(this.image(name))).then((t) => {
        t.colorSpace = COLOR.has(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = GLOBAL.has(name) ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        t.anisotropy = this.quality.anisotropy;
        t.needsUpdate = true;
        return t;
      });
      p.catch(() => this.textures.delete(name));
      this.textures.set(name, p);
    }
    return p;
  }

  buffer(file: string): Promise<ArrayBuffer> {
    let p = this.buffers.get(file);
    if (!p) {
      p = this.track(this.file(file).then((b) => b.arrayBuffer()).finally(() => this.files.delete(file)));
      p.catch(() => this.buffers.delete(file));
      this.buffers.set(file, p);
    }
    return p;
  }
}
