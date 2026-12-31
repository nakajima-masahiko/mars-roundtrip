import * as THREE from 'three/webgpu';
import { Fn, mix, positionLocal, smoothstep, uniform, vec3, vec4 } from 'three/tsl';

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

/** 金属に映り込む周囲の明るさを、簡単な球の絵から作る */
export function environment(renderer: THREE.WebGPURenderer, s: EnvSpec): THREE.Texture {
  const scene = new THREE.Scene();
  const mat = new THREE.NodeMaterial();
  mat.side = THREE.BackSide;
  const sun: any = uniform(s.sun.clone().normalize());
  const planet: any = uniform((s.planet ?? new THREE.Vector3(0, -1, 0)).clone().normalize());
  mat.colorNode = Fn(() => {
    const d: any = (positionLocal as any).normalize();
    const c = vec3(...(s.space ?? [0.006, 0.007, 0.01])).toVar();
    if (s.planet) {
      const e = s.planetEdge ?? 0.2;
      const m = smoothstep(e - 0.05, e + 0.1, d.dot(planet));
      c.assign(mix(c, vec3(...(s.planetColor ?? [0.2, 0.3, 0.5])), m));
    }
    const k = d.dot(sun);
    c.addAssign(vec3(...(s.sunColor ?? [1, 0.96, 0.9])).mul(smoothstep(0.985, 0.995, k).mul(s.sunPower ?? 60).add(smoothstep(0.7, 1, k).mul(0.25))));
    return vec4(c, 1);
  })();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(5, 48, 24), mat);
  scene.add(ball);
  const pmrem = new THREE.PMREMGenerator(renderer as any);
  const rt = pmrem.fromScene(scene, 0.01, 0.1, 20);
  pmrem.dispose();
  ball.geometry.dispose();
  mat.dispose();
  return rt.texture;
}
