import * as THREE from 'three/webgpu';
import { Plume } from './effects';
import { createShip, type Ship } from './ship';
import { createLander, LANDER_NOZZLES, LANDER_NOZZLE_Z, LANDER_TOP, type Lander } from './vehicles';

export interface FullShip extends Ship {
  lander: Lander;
}

/** 着陸船を機首につけた往還船 */
export function createFullShip(): FullShip {
  const ship = createShip();
  const lander = createLander();
  lander.group.rotation.x = Math.PI;
  lander.group.position.z = LANDER_TOP - 0.2;
  ship.dock.add(lander.group);
  return { ...ship, lander };
}

/** 往還船の主エンジン3基の噴射 */
export function shipPlumes(length = 130): { group: THREE.Group; list: Plume[] } {
  const group = new THREE.Group();
  const list: Plume[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const p = new Plume({ r0: 2.7, r1: 11, length, core: [0.85, 1.05, 1.6], edge: [0.13, 0.17, 0.66], gain: 1.4, bell: { depth: 7.2, throat: 0.62 } });
    p.group.position.set(Math.cos(a) * 3.9, Math.sin(a) * 3.9, -58.2);
    group.add(p.group);
    list.push(p);
  }
  return { group, list };
}

/** 着陸船の噴射。メタンと酸素の淡い橙と青 */
export function landerPlumes(length = 26, r1 = 3.4): { group: THREE.Group; list: Plume[] } {
  const group = new THREE.Group();
  const list = LANDER_NOZZLES.map(([x, y]) => {
    const p = new Plume({ r0: 0.85, r1, length, core: [1.7, 1.25, 0.85], edge: [1, 0.46, 0.18], gain: 2.4 });
    p.group.position.set(x, y, LANDER_NOZZLE_Z);
    group.add(p.group);
    return p;
  });
  return { group, list };
}
