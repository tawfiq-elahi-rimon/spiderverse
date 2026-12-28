import * as THREE from 'three';

/** Pooled smoke, sparks, debris and fireballs. Everything is built once; no lights. */

interface Bit {
  age: number;
  life: number;
  size: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

interface Pool {
  mesh: THREE.InstancedMesh;
  bits: Bit[];
  cursor: number;
  gravity: number;
  grow: number;
}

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
  explode: (x: number, y: number, z: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export function createAviationFx(): AviationFx {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(r: T) => {
    disposables.push(r);
    return r;
  };

  const makePool = (count: number, color: number, opacity: number, gravity: number, grow: number): Pool => {
    const mesh = new THREE.InstancedMesh(
      track(new THREE.IcosahedronGeometry(1, 1)),
      track(new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 })),
      count,
    );
    mesh.frustumCulled = false;
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    const bits: Bit[] = [];
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, dummy.matrix);
      bits.push({ age: 1, life: 1, size: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
    }
    group.add(mesh);
    disposables.push(mesh);
    return { mesh, bits, cursor: 0, gravity, grow };
  };

  const smokePool = makePool(160, 0x2b2f36, 0.6, -5, 2.6);
  const sparkPool = makePool(90, 0xffc24a, 1, 24, 0);
  const debrisPool = makePool(80, 0xff7a1a, 1, 30, 0);

  const emit = (pool: Pool, x: number, y: number, z: number, speed: number, up: number, size: number, life: number) => {
    const b = pool.bits[pool.cursor];
    pool.cursor = (pool.cursor + 1) % pool.bits.length;
    b.age = 0;
    b.life = life * (0.7 + Math.random() * 0.6);
    b.size = size * (0.7 + Math.random() * 0.6);
    b.pos.set(x, y, z);
    b.vel.set((Math.random() - 0.5) * speed, up + (Math.random() - 0.5) * speed, (Math.random() - 0.5) * speed);
  };

  const sphere = track(new THREE.IcosahedronGeometry(1, 2));
  const ringGeo = track(new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2));
  const blasts: Blast[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = (color: number) =>
      track(
        new THREE.MeshBasicMaterial({
          color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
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

  const updatePool = (pool: Pool, dt: number) => {
    let changed = false;
    for (let i = 0; i < pool.bits.length; i++) {
      const b = pool.bits[i];
      if (b.age >= b.life) continue;
      changed = true;
      b.age += dt;
      b.vel.y -= pool.gravity * dt;
      b.pos.addScaledVector(b.vel, dt);
      const t = Math.min(1, b.age / b.life);
      dummy.position.copy(b.pos);
      dummy.rotation.set(b.age * 4, b.age * 3, 0);
      dummy.scale.setScalar(t >= 1 ? 0 : b.size * (1 + t * pool.grow) * (1 - t * t));
      dummy.updateMatrix();
      pool.mesh.setMatrixAt(i, dummy.matrix);
    }
    if (changed) pool.mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    smoke: (x, y, z) => emit(smokePool, x, y, z, 3, 3, 1.2, 1.5),
    spark: (x, y, z) => emit(sparkPool, x, y, z, 16, 3, 0.22, 0.5),
    explode: (x, y, z) => {
      const blast = blasts[blastCursor];
      blastCursor = (blastCursor + 1) % blasts.length;
      blast.age = 0;
      blast.root.position.set(x, y + 1, z);
      blast.root.visible = true;
      for (let i = 0; i < 40; i++) emit(debrisPool, x, y + 2, z, 42, 16, 0.55, 1.6);
      for (let i = 0; i < 40; i++) emit(smokePool, x, y + 2, z, 12, 9, 2.6, 2.8);
    },
    update: (dt) => {
      updatePool(smokePool, dt);
      updatePool(sparkPool, dt);
      updatePool(debrisPool, dt);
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
