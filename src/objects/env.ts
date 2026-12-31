import * as THREE from 'three/webgpu';
import { Fn, mix, positionLocal, smoothstep, uniform, vec4 } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface EnvSpec {
  /** 太陽の方向と強さ */
  sun: THREE.Vector3;
  sunColor?: [number, number, number];
  sunPower?: number;
  /** 惑星の中心がある方向と、照り返しの色 */
  planet?: THREE.Vector3;
  planetColor?: [number, number, number];
  /** 惑星が占める範囲（方向との内積のしきい値） */
  planetEdge?: number;
  space?: [number, number, number];
}

interface Studio {
  scene: THREE.Scene;
  pmrem: THREE.PMREMGenerator;
  set(s: EnvSpec): void;
}

const studios = new WeakMap<THREE.WebGPURenderer, Studio>();

/** 撮影用の球とぼかしの計算は1度だけ作り、場面が変わるたびにシェーダーを作り直さない */
function studio(renderer: THREE.WebGPURenderer): Studio {
  const hit = studios.get(renderer);
  if (hit) return hit;
  const u: Record<'sun' | 'sunColor' | 'planet' | 'planetColor' | 'space' | 'edge' | 'power' | 'shown', any> = {
    sun: uniform(new THREE.Vector3()), sunColor: uniform(new THREE.Vector3()), planet: uniform(new THREE.Vector3()), planetColor: uniform(new THREE.Vector3()),
    space: uniform(new THREE.Vector3()), edge: uniform(0.2), power: uniform(60), shown: uniform(0),
  };
  const mat = new THREE.NodeMaterial();
  mat.side = THREE.BackSide;
  mat.colorNode = Fn(() => {
    const d: any = (positionLocal as any).normalize();
    const m: any = smoothstep(u.edge.sub(0.05), u.edge.add(0.1), d.dot(u.planet)).mul(u.shown);
    const k: any = d.dot(u.sun);
    return vec4((mix(u.space, u.planetColor, m) as any).add(u.sunColor.mul(smoothstep(0.985, 0.995, k).mul(u.power).add(smoothstep(0.7, 1, k).mul(0.25)))), 1);
  })();
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(5, 48, 24), mat));
  const made: Studio = {
    scene,
    pmrem: new THREE.PMREMGenerator(renderer as any),
    set(s) {
      u.sun.value.copy(s.sun).normalize();
      u.sunColor.value.set(...(s.sunColor ?? [1, 0.96, 0.9]));
      u.power.value = s.sunPower ?? 60;
      u.space.value.set(...(s.space ?? [0.006, 0.007, 0.01]));
      u.shown.value = s.planet ? 1 : 0;
      if (s.planet) u.planet.value.copy(s.planet).normalize();
      u.planetColor.value.set(...(s.planetColor ?? [0.2, 0.3, 0.5]));
      u.edge.value = s.planetEdge ?? 0.2;
    },
  };
  studios.set(renderer, made);
  return made;
}

/** 金属に映り込む周囲の明るさを、簡単な球の絵から作る */
export function environment(renderer: THREE.WebGPURenderer, s: EnvSpec): THREE.Texture {
  const { scene, pmrem, set } = studio(renderer);
  set(s);
  return pmrem.fromScene(scene, 0.01, 0.1, 20).texture;
}
