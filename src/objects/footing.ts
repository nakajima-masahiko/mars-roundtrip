import * as THREE from 'three/webgpu';
import { breathe } from '../core/math';

/** 建物や機械にぶつかる場所を、上から見たます目に写し取ったもの */
export class Footing {
  private readonly cells: Uint8Array;
  private readonly w: number;
  private readonly h: number;

  /** cell はます目の大きさ、girth は体の半幅（m） */
  constructor(private readonly box: { x0: number; z0: number; x1: number; z1: number }, private readonly cell = 0.4, private readonly girth = 0.42) {
    this.w = Math.ceil((box.x1 - box.x0) / this.cell);
    this.h = Math.ceil((box.z1 - box.z0) / this.cell);
    this.cells = new Uint8Array(this.w * this.h);
  }

  /** 建物や機械は 2、岩は 1 */
  private mark(x: number, z: number, kind = 2): void {
    const i = Math.floor((x - this.box.x0) / this.cell), j = Math.floor((z - this.box.z0) / this.cell);
    if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.cells[j * this.w + i] = kind;
  }

  /** 体の幅を考えて、通れないかどうかを返す。範囲の外も通れない */
  solid(x: number, z: number, r = this.girth): boolean {
    const { x0, z0, x1, z1 } = this.box;
    if (x < x0 + r || z < z0 + r || x > x1 - r || z > z1 - r) return true;
    const lo = (v: number, o: number) => Math.floor((v - r - o) / this.cell), hi = (v: number, o: number) => Math.floor((v + r - o) / this.cell);
    for (let j = lo(z, z0); j <= hi(z, z0); j++) for (let i = lo(x, x0); i <= hi(x, x0); i++) if (this.cells[j * this.w + i]) return true;
    return false;
  }

  /** 建物や機械だけを見る。範囲の外には何もない */
  tall(x: number, z: number, r: number): boolean {
    const { x0, z0 } = this.box, at = (v: number, o: number) => Math.floor((v - o) / this.cell);
    for (let j = Math.max(0, at(z - r, z0)); j <= Math.min(this.h - 1, at(z + r, z0)); j++) {
      for (let i = Math.max(0, at(x - r, x0)); i <= Math.min(this.w - 1, at(x + r, x0)); i++) if (this.cells[j * this.w + i] === 2) return true;
    }
    return false;
  }

  /** 腰より大きな岩をよけて通るようにする */
  rocks(root: THREE.Object3D): void {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh) return;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        m.premultiply(mesh.matrixWorld).decompose(p, q, s);
        const r = Math.max(s.x, s.z);
        if (r < 0.55) continue;
        for (let x = -r; x <= r; x += this.cell / 2) for (let z = -r; z <= r; z += this.cell / 2) if (Math.hypot(x, z) < r * 0.85) this.mark(p.x + x, p.z + z, 1);
      }
    });
  }

  /** 膝から頭までの高さにある面を写し取る。warp は、曲がった床を平らな地図に直す */
  async trace(root: THREE.Object3D, ground: (x: number, z: number) => number, warp?: (p: THREE.Vector3) => void): Promise<void> {
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const, m = new THREE.Matrix4();
    for (const mesh of meshes) {
      const g = mesh.geometry, pos = g.getAttribute('position'), idx = g.getIndex();
      const many = mesh as THREE.InstancedMesh, copies = many.isInstancedMesh ? many.count : 1;
      // 葉や小石のように細かく数の多いものは、下の台だけで足りる
      if (!pos || copies > 400) continue;
      const count = idx ? idx.count : pos.count;
      for (let c = 0; c < copies; c++) {
        if (many.isInstancedMesh) {
          many.getMatrixAt(c, m);
          m.premultiply(mesh.matrixWorld);
        } else m.copy(mesh.matrixWorld);
        for (let i = 0; i + 2 < count; i += 3) {
          if ((i & 1023) === 0) await breathe();
          for (let v = 0; v < 3; v++) {
            p[v]!.fromBufferAttribute(pos as THREE.BufferAttribute, idx ? idx.getX(i + v) : i + v).applyMatrix4(m);
            warp?.(p[v]!);
          }
          this.face(p[0], p[1], p[2], ground);
        }
      }
    }
  }

  private face(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ground: (x: number, z: number) => number): void {
    const base = ground(a.x, a.z);
    // 明らかに高すぎる面と低すぎる面は、細かく調べない
    if (Math.min(a.y, b.y, c.y) > base + 6 || Math.max(a.y, b.y, c.y) < base - 4) return;
    const n = Math.min(80, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (this.cell * 0.9)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, w = 1 - u - v;
      const x = a.x * w + b.x * u + c.x * v, z = a.z * w + b.z * u + c.z * v, h = a.y * w + b.y * u + c.y * v - ground(x, z);
      if (h > 0.45 && h < 1.9) this.mark(x, z);
    }
  }
}
