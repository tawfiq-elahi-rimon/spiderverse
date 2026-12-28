import * as THREE from 'three';
import type { AAAParticleSystem } from './aaaParticles';

/** Pooled explosion flash/shockwave rings wired to the unified AAA soft-sprite particle system. No extra lights. */

interface Blast {
  root: THREE.Group;
  core: THREE.Mesh;
  glow: THREE.Mesh;
  ring: THREE.Mesh;
  age: number;
}

const BLAST_SEC = 1.3;

export interface AviationFx {
  group: THREE.Group;
  smoke: (x: number, y: number, z: number) => void;
  spark: (x: number, y: number, z: number) => void;
  downwash: (x: number, groundY: number, z: number, height: number, dt: number) => void;
  explode: (x: number, y: number, z: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export function createAviationFx(particles?: AAAParticleSystem): AviationFx {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(r: T) => {
    disposables.push(r);
    return r;
  };

  const sphere = track(new THREE.IcosahedronGeometry(1, 2));
  const ringGeo = track(new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2));
  const blasts: Blast[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = (color: number) =>
      track(
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
    const root = new THREE.Group();
    const core = new THREE.Mesh(sphere, mat(0xfff4b8));
    const glow = new THREE.Mesh(sphere, mat(0xff6a00));
    const ring = new THREE.Mesh(ringGeo, mat(0xf8fafc));
    root.add(core, glow, ring);
    root.visible = false;
    group.add(root);
    blasts.push({ root, core, glow, ring, age: BLAST_SEC });
  }
  let blastCursor = 0;

  return {
    group,
    smoke: (x, y, z) => {
      particles?.emitHeliSmoke(x, y, z);
    },
    spark: (x, y, z) => {
      particles?.emitHeliSpark(x, y, z);
    },
    downwash: (x, groundY, z, height, dt) => {
      particles?.emitRotorDownwash(x, groundY, z, height, dt);
    },
    explode: (x, y, z) => {
      const blast = blasts[blastCursor];
      blastCursor = (blastCursor + 1) % blasts.length;
      blast.age = 0;
      blast.root.position.set(x, y + 1, z);
      blast.root.visible = true;
      particles?.emitExplosion(x, y + 1.5, z);
    },
    update: (dt) => {
      for (const blast of blasts) {
        if (!blast.root.visible) continue;
        blast.age += dt;
        const t = Math.min(1, blast.age / BLAST_SEC);
        const burst = 1 - (1 - t) * (1 - t) * (1 - t);
        blast.core.scale.setScalar(2 + burst * 7.5);
        blast.glow.scale.setScalar(3 + burst * 12.5);
        blast.ring.scale.setScalar(4 + burst * 36);
        (blast.core.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 1.5);
        (blast.glow.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t);
        (blast.ring.material as THREE.MeshBasicMaterial).opacity = 0.92 * (1 - t);
        if (t >= 1) blast.root.visible = false;
      }
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

