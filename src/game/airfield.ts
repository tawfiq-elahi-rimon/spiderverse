import * as THREE from 'three';
import { TEJGAON_RUNWAY } from './courses';

/** Apron, taxiway links, parking stands and helipads east of the runway (runway-local space). */

export const HELIPADS = [-230, -150, -70, 10].map((z) => ({ x: 215, z }));
export const PAD_Y = 0.14;
export const PARKING_STANDS = [
  { x: 118, z: -205 },
  { x: 118, z: -110 },
  { x: 118, z: -30 },
];

export function runwayToWorld(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.cos(TEJGAON_RUNWAY.rotationY);
  const s = Math.sin(TEJGAON_RUNWAY.rotationY);
  return out.set(TEJGAON_RUNWAY.centerX + x * c + z * s, y, TEJGAON_RUNWAY.centerZ - x * s + z * c);
}

export function createAirfield(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.position.set(TEJGAON_RUNWAY.centerX, 0, TEJGAON_RUNWAY.centerZ);
  group.rotation.y = TEJGAON_RUNWAY.rotationY;
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(r: T) => {
    disposables.push(r);
    return r;
  };

  const concrete = track(new THREE.MeshStandardMaterial({ color: 0x8b909a, roughness: 0.85 }));
  const padMat = track(new THREE.MeshStandardMaterial({ color: 0x6b7079, roughness: 0.8 }));
  const yellow = track(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  const white = track(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const unit = track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

  const slab = (mat: THREE.Material, x: number, y: number, z: number, w: number, d: number) => {
    const mesh = new THREE.Mesh(unit, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, 1, d);
    group.add(mesh);
  };

  slab(concrete, 118, 0.085, -110, 110, 280);
  // Taxiway links from the runway edge (x = 29) to the apron
  for (const z of [-225, 0]) {
    slab(concrete, 46, 0.088, z, 36, 18);
    slab(yellow, 62, 0.11, z, 70, 0.6);
  }
  slab(yellow, 76, 0.11, -112, 0.6, 226);
  for (const stand of PARKING_STANDS) {
    slab(yellow, stand.x - 20, 0.11, stand.z, 44, 0.6);
    slab(yellow, stand.x + 14, 0.11, stand.z, 1, 14);
  }

  const disc = track(new THREE.CircleGeometry(15, 32).rotateX(-Math.PI / 2));
  const outer = track(new THREE.RingGeometry(12.6, 13.8, 40).rotateX(-Math.PI / 2));
  const inner = track(new THREE.RingGeometry(11.4, 11.9, 40).rotateX(-Math.PI / 2));
  for (const pad of HELIPADS) {
    for (const [geo, mat, y] of [
      [disc, padMat, PAD_Y - 0.04],
      [outer, yellow, PAD_Y],
      [inner, white, PAD_Y],
    ] as const) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pad.x, y, pad.z);
      group.add(mesh);
    }
    slab(white, pad.x - 3.4, PAD_Y, pad.z, 1.6, 11);
    slab(white, pad.x + 3.4, PAD_Y, pad.z, 1.6, 11);
    slab(white, pad.x, PAD_Y + 0.002, pad.z, 5.4, 1.6);
  }

  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}
