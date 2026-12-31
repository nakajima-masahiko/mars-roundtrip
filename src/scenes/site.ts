import * as THREE from 'three/webgpu';
import { createCrew, footShade, type Crew } from '../objects/crew';
import { breathe } from '../core/math';
import { uniform, vec3, vec4 } from 'three/tsl';
import { createAstronaut, createBase, createHarvest, createIceCore, createRover, type Astronaut, type Base, type Rover } from '../objects/base';
import { DustDevil } from '../objects/devil';
import { Drone } from '../objects/drone';
import { Particles, type Plume } from '../objects/effects';
import { environment } from '../objects/env';
import { landerPlumes } from '../objects/fleet';
import { MarsAir } from '../objects/marsair';
import { StarSky } from '../objects/stars';
import { HeightField, PAD, createGround, createRocks } from '../objects/terrain';
import { LANDER_FOOT, createLadder, createLander, type Lander } from '../objects/vehicles';
import { weather } from '../objects/weather';
import { STAR_TILT } from './space';
import type { SceneContext } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * アルカディア平原。着陸、滞在、離陸の3場面で同じものを使う。
 * 各場面は update のたびに、すべての状態（光、乗り物、粒子）を設定し直すこと。
 */
export interface MarsSite {
  scene: THREE.Scene;
  field: HeightField;
  air: MarsAir;
  base: Base;
  rocks: THREE.Group;
  rover: Rover;
  crew: Astronaut[];
  /** 温室の中の、船内服の二人。1人目はトマトとかごを持つ */
  gardeners: Crew[];
  harvest: ReturnType<typeof createHarvest>;
  /** 掘り出した氷。1人目の乗員が持つ場面だけ visible にする */
  core: THREE.Mesh;
  sky: StarSky;
  /** 夕方の空の地球。滞在の最後だけ見せる */
  evening: THREE.Group;
  lander: Lander & { body: THREE.Group; plumes: { group: THREE.Group; list: Plume[] }; ladder: THREE.Group };
  /** 噴射で舞い上がる砂 */
  blast: Particles;
  /** 砂嵐で流れる砂 */
  storm: Particles;
  /** 探査車が巻き上げる砂 */
  trail: Particles;
  /** 遠くの塵旋風。見せる場面だけ visible にする */
  devils: DustDevil[];
  drone: Drone;
  /** 着陸場の地面の高さ */
  padY: number;
  prepare(camera: THREE.Camera): void;
}

/** 探査車の位置と向き。砂ぼこりの粒子が使う */
const trailMatrix: any = uniform(new THREE.Matrix4());

let shared: Promise<MarsSite> | undefined;

export function marsSite(ctx: SceneContext): Promise<MarsSite> {
  shared ??= build(ctx);
  shared.catch(() => (shared = undefined));
  return shared;
}

async function build({ assets, quality, renderer }: SceneContext): Promise<MarsSite> {
  const [heights, sky] = await Promise.all([assets.buffer('base_height.bin'), StarSky.load(assets)]);
  const scene = new THREE.Scene();
  const field = new HeightField(heights);
  const air = new MarsAir(scene);
  air.shadows(quality.shadowSize, 78);
  sky.setOrientation(STAR_TILT);
  sky.brightness.value = 0;
  // 空の球より手前に描き、昼は見えなくする
  sky.group.traverse((o) => { o.renderOrder = o.renderOrder === -30 ? -4 : -3; });
  (sky.group.children[0] as THREE.Mesh).visible = false;
  const ground = await createGround(field, quality, air);
  const rocks = await createRocks(field, quality.density);
  await breathe();
  const base = await createBase(field);
  await breathe();
  const rover = createRover();
  await breathe();
  const crew = [createAstronaut(true), createAstronaut(false), createAstronaut(true)];

  weather(base.group, (x, z) => field.at(x, z));
  await breathe();
  weather(rover.group);
  for (const c of crew) {
    weather(c.group);
    c.group.add(footShade(0.55));
  }
  const core = createIceCore();
  core.visible = false;
  crew[0]!.group.add(core);
  await breathe();
  const gardeners = [
    createCrew({ suit: 0x9aa58e, trim: 0x2f5a63, skin: 0xe0b290, hair: 0x2a1a12, long: true }),
    createCrew({ suit: 0x24405c, trim: 0xe0b45a, skin: 0x7c4f36, hair: 0x0d0b0a }),
  ];
  for (const g of gardeners) {
    g.group.visible = false;
    scene.add(g.group);
  }
  const harvest = createHarvest();
  gardeners[0]!.hand.add(harvest.tomato);
  gardeners[0]!.group.add(harvest.basket);
  await breathe();
  const lander = createLander();
  const body = new THREE.Group();
  lander.group.rotation.x = -Math.PI / 2;
  const plumes = landerPlumes();
  lander.group.add(plumes.group);
  const ladder = createLadder();
  body.add(lander.group, ladder);

  const padY = field.at(PAD.x, PAD.z) + 0.23;
  const n = (x: number) => Math.round(x * quality.density);
  const blast = new Particles({
    count: n(420), seed: 5, color: [0.52, 0.3, 0.17], opacity: 0.5, ground: padY - 0.3,
    motion: (r: any, time: any) => {
      const life = time.mul(0.34).add(r.x).fract();
      const a = r.y.mul(Math.PI * 2);
      const dist = life.pow(0.55).mul(r.z.mul(70).add(26)).add(3);
      const h = life.mul(life).mul(r.w.mul(15).add(2.5)).add(0.8);
      return {
        position: vec3(a.cos().mul(dist).add(PAD.x), h.add(padY), a.sin().mul(dist).add(PAD.z)),
        size: life.mul(13).add(2.4),
        alpha: life.smoothstep(0, 0.07).mul(life.oneMinus().pow(1.5)),
      };
    },
  });
  // 噴射に押されて、地面を這うように広がる砂の波
  const roll = new Particles({
    count: n(300), seed: 9, color: [0.72, 0.45, 0.265], opacity: 0.8, ground: padY - 0.2, clock: blast.time, strength: blast.gain, relief: 2.4,
    motion: (r: any, time: any) => {
      const life = time.mul(0.5).add(r.x).fract();
      const a = r.y.mul(Math.PI * 2);
      const dist = life.pow(0.65).mul(r.z.mul(26).add(44)).add(5);
      const size = life.mul(r.w.mul(4.2).add(2.4)).add(1);
      return {
        position: vec3(a.cos().mul(dist).add(PAD.x), size.mul(0.42).add(life.mul(r.w).mul(2.2)).add(padY), a.sin().mul(dist).add(PAD.z)),
        size,
        alpha: life.smoothstep(0, 0.06).mul(life.oneMinus().pow(0.9)),
      };
    },
  });
  blast.mesh.add(roll.mesh);
  const storm = new Particles({
    count: n(420), seed: 6, color: [0.24, 0.125, 0.06], opacity: 0.4, ground: 0,
    motion: (r: any, time: any) => {
      const x = r.x.mul(260).add(time.mul(r.w.mul(16).add(24))).mod(260).sub(130);
      const z = r.y.mul(150).sub(75);
      const lift = time.mul(1.7).add(r.w.mul(30)).sin().mul(1.4);
      return {
        position: vec3(x.sub(14), r.z.mul(r.z).mul(24).add(lift).add(0.5), z.add(4)),
        size: r.w.mul(9).add(6),
        alpha: x.abs().smoothstep(130, 90),
      };
    },
  });
  // 目の前を横切る細い砂の筋
  const streaks = new Particles({
    count: n(260), seed: 8, color: [0.36, 0.21, 0.115], opacity: 0.4, stretch: 16, clock: storm.time,
    motion: (r: any, time: any) => {
      const x = r.x.mul(90).add(time.mul(r.w.mul(14).add(26))).mod(90).sub(45);
      return {
        position: vec3(x.sub(24), r.z.mul(r.z).mul(6).add(time.mul(3).add(r.w.mul(40)).sin().mul(0.12)).add(0.9), r.y.mul(42).sub(8)),
        size: r.w.mul(0.05).add(0.03),
        alpha: x.abs().smoothstep(45, 32),
      };
    },
  });
  storm.mesh.add(streaks.mesh);
  const trail = new Particles({
    count: n(120), seed: 7, color: [0.5, 0.29, 0.165], opacity: 0.34,
    // 探査車の座標系。後ろ（-z）へ流れる
    motion: (r: any, time: any) => {
      const life = time.mul(0.42).add(r.x).fract();
      return {
        position: trailMatrix.mul(vec4(
          r.y.sub(0.5).mul(3.4).add(life.mul(r.z.sub(0.5)).mul(5)),
          life.mul(r.w.mul(1.7).add(0.3)).add(0.25),
          life.mul(-15).sub(2.6),
          1,
        )).xyz,
        size: life.mul(2.6).add(0.45),
        alpha: life.smoothstep(0, 0.1).mul(life.oneMinus().pow(1.7)),
      };
    },
  });

  const drone = new Drone();
  weather(drone.group, () => -3);
  const devils = [new DustDevil(340, 165, 3), new DustDevil(300, 120, 11)];
  const evening = new THREE.Group();
  evening.visible = false;
  scene.add(evening, sky.group, ground, rocks, base.group, rover.group, drone.group, body, blast.mesh, storm.mesh, trail.mesh, ...devils.map((d) => d.mesh), ...crew.map((c) => c.group));
  scene.environment = environment(renderer, {
    sun: new THREE.Vector3(0, 1, 0), sunPower: 0, space: [0.5, 0.35, 0.23], planet: new THREE.Vector3(0, -1, 0), planetEdge: 0.02, planetColor: [0.24, 0.13, 0.07],
  });
  return {
    scene, field, air, base, rocks, rover, crew, core, gardeners, harvest, sky, evening, blast, storm, trail, devils, drone, padY,
    lander: { ...lander, body, plumes, ladder },
    prepare(camera) {
      air.follow(camera);
      rover.group.updateMatrixWorld();
      trailMatrix.value.copy(rover.group.matrixWorld);
    },
  };
}

/** 着陸脚が地面についた状態での、機体の原点の高さ */
export const restHeight = (site: MarsSite): number => site.padY - LANDER_FOOT + 0.15;
